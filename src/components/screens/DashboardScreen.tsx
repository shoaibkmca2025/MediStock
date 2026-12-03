import React, { useState } from 'react';
import {
  Ban,
  CheckSquare,
  Clock,
  IndianRupee,
  Package,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import {
  APP_REFERENCE_DATE,
  computeReorderSuggestion,
  daysUntilDate,
  formatDateShort,
  formatINR,
  formatTimeIST,
  getBatchState,
  isBatchEligibleForSale,
} from '../../utils/calculations';

export const DashboardScreen: React.FC = () => {
  const {
    storeConfig,
    medicines,
    batches,
    purchaseOrders,
    sales,
    receipts,
    returns,
    counts,
    monthlyMetrics,
    can,
    setActiveScreen,
    setInventoryInitialTab,
    setSelectedBatchDetailId,
    setPurchasesInitialTab,
    setSalesInitialTab,
    reviewPhysicalCount,
    reviewCustomerReturn,
    createDraftPO,
    suppliers,
  } = useMedistock();

  const [queueTab, setQueueTab] = useState<'expiring' | 'lowstock' | 'blocked'>('expiring');

  // KPI 1: Today's Net Sales
  const postedSales = sales.filter((s) => s.status !== 'VOIDED');
  const todayNetSales = postedSales.reduce((sum, s) => sum + s.netTotal, 0) - returns.filter((r) => r.kind === 'CUSTOMER_RETURN').reduce((s, r) => s + r.amount, 0);

  // KPI 2: Sellable Stock Value & Quarantined Value
  const sellableStockValue = batches.reduce((sum, b) => sum + b.sellableQty * b.unitCost, 0);
  const quarantinedValue = batches
    .filter((b) => !b.disposed && (b.quarantined || b.recalled || daysUntilDate(b.expiryDate, APP_REFERENCE_DATE) < 0))
    .reduce((sum, b) => sum + b.onHandQty * b.unitCost, 0);
  const activeBatchesCount = batches.filter((b) => !b.disposed && b.onHandQty > 0).length;

  // Watchlist lists
  const expiringBatches = batches
    .filter((b) => getBatchState(b, storeConfig.nearExpiryDays, APP_REFERENCE_DATE) === 'NEAR_EXPIRY')
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  const blockedBatches = batches.filter((b) => {
    const st = getBatchState(b, storeConfig.nearExpiryDays, APP_REFERENCE_DATE);
    return st === 'EXPIRED' || st === 'QUARANTINED' || st === 'RECALLED';
  });

  const expiredBatches = batches.filter(
    (b) => getBatchState(b, storeConfig.nearExpiryDays, APP_REFERENCE_DATE) === 'EXPIRED'
  );
  const expiredValue = expiredBatches.reduce((sum, b) => sum + b.onHandQty * b.unitCost, 0);

  const lowStockMeds = medicines
    .filter((m) => !m.archived)
    .map((m) => {
      const sellable = batches
        .filter((b) => b.medicineId === m.id && isBatchEligibleForSale(b, APP_REFERENCE_DATE))
        .reduce((s, b) => s + b.sellableQty, 0);
      const inboundPO = purchaseOrders.find(
        (po) => (po.status === 'SENT' || po.status === 'PARTIAL') && po.lines.some((l) => l.medicineId === m.id)
      );
      const inboundQty = inboundPO
        ? inboundPO.lines.find((l) => l.medicineId === m.id)!.orderedQty -
          inboundPO.lines.find((l) => l.medicineId === m.id)!.receivedQty
        : 0;
      return { medicine: m, sellable, inboundPO, inboundQty };
    })
    .filter((item) => item.sellable <= item.medicine.minThreshold);

  const stockoutCount = lowStockMeds.filter((i) => i.sellable === 0).length;
  const belowMinCount = lowStockMeds.length - stockoutCount;

  // Pending Approvals
  const pendingCounts = counts.filter((c) => c.status === 'PENDING');
  const pendingReturns = returns.filter((r) => r.disposition === 'PENDING_REVIEW');
  const totalPendingApprovals = pendingCounts.length + pendingReturns.length;

  // Top Reorder Candidates
  const reorderCandidates = medicines
    .filter((m) => !m.archived)
    .map((m) => computeReorderSuggestion(m, batches, purchaseOrders, storeConfig))
    .filter((r) => r.suggestedQty > 0)
    .sort((a, b) => b.suggestedQty - a.suggestedQty)
    .slice(0, 3);

  const latestCompletedMonth = monthlyMetrics.find((m) => !m.isPartial) || monthlyMetrics[0];

  // Recent Committed Ledger (combine sales, receipts, returns)
  const recentLedger = [
    ...sales.map((s) => ({
      id: s.receiptNumber,
      event: `${s.status === 'VOIDED' ? 'Voided Sale' : 'Counter Sale'} (${s.lines.length} lines)`,
      actor: s.committedBy,
      amount: s.status === 'VOIDED' ? 0 : s.netTotal,
      isPositive: true,
      time: s.committedAt,
    })),
    ...receipts.map((r) => ({
      id: r.receiptNumber,
      event: `Receipt · ${r.supplierName.split(' ')[0]} Pharma`,
      actor: r.committedBy,
      amount: r.invoiceTotal,
      isPositive: false,
      time: r.committedAt,
    })),
    ...returns.map((ret) => ({
      id: ret.returnNumber,
      event: `${ret.kind === 'CUSTOMER_RETURN' ? 'Customer Return' : 'Supplier Return'} · ${ret.disposition.replace('_', ' ')}`,
      actor: ret.createdBy,
      amount: -ret.amount,
      isPositive: false,
      time: ret.createdAt,
    })),
  ]
    .sort((a, b) => b.time.localeCompare(a.time))
    .slice(0, 4);

  const primaryPendingCount = pendingCounts[0];
  const primaryPendingReturn = pendingReturns[0];

  const handleQuickCreatePO = () => {
    if (reorderCandidates.length === 0) return;
    const sup = suppliers.find((s) => s.active);
    if (!sup) return;
    const res = createDraftPO({
      supplierId: sup.id,
      expectedDate: '2026-12-06',
      lines: reorderCandidates.map((r) => ({
        medicineId: r.medicine.id,
        orderedQty: r.suggestedQty,
        unitCostEstimate: Number((r.medicine.salePrice * 0.76).toFixed(2)),
      })),
      notes: 'Created from Dashboard Reorder Signal',
    });
    if (res.ok) {
      setPurchasesInitialTab('orders');
      setActiveScreen('purchases');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Safety Alert Banner */}
      {(expiredBatches.length > 0 || expiringBatches.length > 0) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 rounded-md bg-light-error-container text-light-on-error-container"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-light-error shrink-0" />
            <span className="text-sm">
              <strong>{expiredBatches.length} expired batches</strong> ({formatINR(expiredValue)}) are automatically blocked from counter sale until disposed, and{' '}
              <strong>{expiringBatches.length} batches</strong> expire within {storeConfig.nearExpiryDays} days.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveScreen('alerts')}
            className="text-xs font-semibold underline shrink-0"
          >
            Inspect Batches
          </button>
        </div>
      )}

      {/* Top 4 KPI Strip */}
      <section aria-label="Daily store metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <article
          role="button"
          tabIndex={0}
          onClick={() => {
            setSalesInitialTab('history');
            setActiveScreen('sales');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setSalesInitialTab('history');
              setActiveScreen('sales');
            }
          }}
          className="h-full bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] hover:border-light-primary rounded-md p-4 flex flex-col justify-between gap-2 cursor-pointer transition-colors"
        >
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Today's Net Sales
            </h2>
            <IndianRupee className="w-4 h-4 text-light-secondary dark:text-[#68DBA9]" />
          </header>
          <div>
            <p className="font-headline font-semibold text-2xl text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
              {formatINR(todayNetSales)}
            </p>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums mt-0.5">
              {postedSales.length} bills · {returns.length} return ({formatINR(-returns.reduce((s, r) => s + r.amount, 0))})
            </p>
          </div>
        </article>

        <article
          role="button"
          tabIndex={0}
          onClick={() => {
            setInventoryInitialTab('batches');
            setActiveScreen('inventory');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setInventoryInitialTab('batches');
              setActiveScreen('inventory');
            }
          }}
          className="h-full bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] hover:border-light-primary rounded-md p-4 flex flex-col justify-between gap-2 cursor-pointer transition-colors"
        >
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Sellable Stock Value
            </h2>
            <Package className="w-4 h-4 text-light-primary dark:text-[#B7C4FF]" />
          </header>
          <div>
            <p className="font-headline font-semibold text-2xl text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
              {formatINR(sellableStockValue)}
            </p>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums mt-0.5">
              {activeBatchesCount} active batches · {formatINR(quarantinedValue)} non-sellable
            </p>
          </div>
        </article>

        <article
          role="button"
          tabIndex={0}
          onClick={() => setQueueTab('lowstock')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setQueueTab('lowstock');
            }
          }}
          className="h-full bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] hover:border-light-primary rounded-md p-4 flex flex-col justify-between gap-2 cursor-pointer transition-colors"
        >
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Low-Stock SKUs
            </h2>
            <ShoppingCart className="w-4 h-4 text-warning" />
          </header>
          <div>
            <p className="font-headline font-semibold text-2xl text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
              {lowStockMeds.length} items
            </p>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums mt-0.5">
              {stockoutCount} stockouts · {belowMinCount} below min
            </p>
          </div>
        </article>

        <article
          role="button"
          tabIndex={0}
          onClick={() => {
            if (pendingCounts.length > 0) {
              setInventoryInitialTab('counts');
              setActiveScreen('inventory');
            } else {
              setSalesInitialTab('history');
              setActiveScreen('sales');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (pendingCounts.length > 0) {
                setInventoryInitialTab('counts');
                setActiveScreen('inventory');
              } else {
                setSalesInitialTab('history');
                setActiveScreen('sales');
              }
            }
          }}
          className="h-full bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] hover:border-light-primary rounded-md p-4 flex flex-col justify-between gap-2 cursor-pointer transition-colors"
        >
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Pending Approvals
            </h2>
            <CheckSquare className="w-4 h-4 text-light-primary dark:text-[#B7C4FF]" />
          </header>
          <div>
            <p className="font-headline font-semibold text-2xl text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
              {totalPendingApprovals} {totalPendingApprovals === 1 ? 'item' : 'items'}
            </p>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums mt-0.5">
              {pendingCounts.length} count variance · {pendingReturns.length} return
            </p>
          </div>
        </article>
      </section>

      {/* Morning Briefing Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Left 2/3: Expiry & Low-Stock Watchlist */}
        <div className="lg:col-span-2 bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
          <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                Batch Expiry & Stock Watchlist
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                FEFO priority · Expired and quarantined batches are blocked at counter
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Watchlist filter"
              className="inline-flex items-center gap-1 bg-light-surface-container-low dark:bg-[#1A1B23] p-1 rounded border border-light-outline-variant dark:border-[#434655]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={queueTab === 'expiring'}
                onClick={() => setQueueTab('expiring')}
                className={`px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                  queueTab === 'expiring'
                    ? 'bg-light-surface-container-lowest dark:bg-[#282932] text-light-primary dark:text-[#B7C4FF] border border-light-outline-variant dark:border-[#434655]'
                    : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
                }`}
              >
                Expiring Soon ({expiringBatches.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={queueTab === 'lowstock'}
                onClick={() => setQueueTab('lowstock')}
                className={`px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                  queueTab === 'lowstock'
                    ? 'bg-light-surface-container-lowest dark:bg-[#282932] text-light-primary dark:text-[#B7C4FF] border border-light-outline-variant dark:border-[#434655]'
                    : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
                }`}
              >
                Low Stock ({lowStockMeds.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={queueTab === 'blocked'}
                onClick={() => setQueueTab('blocked')}
                className={`px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                  queueTab === 'blocked'
                    ? 'bg-light-surface-container-lowest dark:bg-[#282932] text-light-primary dark:text-[#B7C4FF] border border-light-outline-variant dark:border-[#434655]'
                    : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
                }`}
              >
                Blocked ({blockedBatches.length})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            {queueTab === 'expiring' && (
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                  <tr>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Medicine & Strength
                    </th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Batch
                    </th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Expiry
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Sellable
                    </th>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                  {expiringBatches.map((batch) => {
                    const med = medicines.find((m) => m.id === batch.medicineId);
                    const daysLeft = daysUntilDate(batch.expiryDate, APP_REFERENCE_DATE);
                    return (
                      <tr
                        key={batch.id}
                        onClick={() => {
                          setSelectedBatchDetailId(batch.id);
                          setInventoryInitialTab('batches');
                          setActiveScreen('inventory');
                        }}
                        className="hover:bg-light-surface-container-low dark:hover:bg-[#282932] cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-2.5">
                          <span className="text-sm font-medium text-light-on-surface dark:text-[#E2E1ED] block">
                            {med?.brandName}
                          </span>
                          <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                            {med?.genericName} · {med?.packLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
                          {batch.batchNumber}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-warning tabular-nums">
                          {formatDateShort(batch.expiryDate)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-medium tabular-nums">
                          {batch.sellableQty} strips
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container text-[11px] font-semibold whitespace-nowrap">
                            <Clock className="w-3 h-3" />
                            <span>{daysLeft}d left</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {expiringBatches.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-sm text-light-on-surface-variant">
                        No batches expiring within {storeConfig.nearExpiryDays} days.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}

            {queueTab === 'lowstock' && (
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                  <tr>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Medicine & Strength
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Sellable
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Min Threshold
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Inbound PO
                    </th>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                  {lowStockMeds.map(({ medicine, sellable, inboundPO, inboundQty }) => (
                    <tr
                      key={medicine.id}
                      onClick={() => setActiveScreen(can('VIEW_INSIGHTS') ? 'insights' : 'inventory')}
                      className="hover:bg-light-surface-container-low dark:hover:bg-[#282932] cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5 text-sm font-medium text-light-on-surface dark:text-[#E2E1ED]">
                        {medicine.brandName}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono text-xs font-medium tabular-nums ${
                          sellable === 0 ? 'text-light-error' : 'text-warning'
                        }`}
                      >
                        {sellable} strips
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-light-on-surface-variant tabular-nums">
                        {medicine.minThreshold} strips
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-light-on-surface-variant tabular-nums">
                        {inboundPO ? `${inboundPO.poNumber.replace('PO-2026-', 'PO-')} (${inboundQty})` : 'None'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                            sellable === 0
                              ? 'bg-light-error-container text-light-on-error-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {sellable === 0 ? 'Stockout' : 'Below Min'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {lowStockMeds.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                        All active medicines are above their configured minimum stock thresholds.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}

            {queueTab === 'blocked' && (
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                  <tr>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Medicine & Batch
                    </th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Expiry
                    </th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Non-Sellable Qty
                    </th>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      State
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                  {blockedBatches.map((batch) => {
                    const med = medicines.find((m) => m.id === batch.medicineId);
                    const state = getBatchState(batch, storeConfig.nearExpiryDays, APP_REFERENCE_DATE);
                    return (
                      <tr
                        key={batch.id}
                        onClick={() => {
                          setSelectedBatchDetailId(batch.id);
                          setInventoryInitialTab('quarantine');
                          setActiveScreen('inventory');
                        }}
                        className="hover:bg-light-surface-container-low dark:hover:bg-[#282932] cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-2.5 text-sm font-medium text-light-on-surface dark:text-[#E2E1ED]">
                          {med?.brandName} · <span className="font-mono text-xs">{batch.batchNumber}</span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-light-error tabular-nums">
                          {formatDateShort(batch.expiryDate)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-medium tabular-nums">
                          {batch.onHandQty} strips
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container text-[11px] font-semibold">
                            <Ban className="w-3 h-3" />
                            <span>{state === 'RECALLED' ? 'Recalled' : state === 'QUARANTINED' ? 'Quarantined' : 'Expired · Blocked'}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {blockedBatches.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                        No expired, quarantined, or recalled batches currently blocked.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right 1/3: Monthly Net Sales & Reorder Intelligence */}
        <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col justify-between gap-4">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                Reorder & Monthly Signal
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
                {latestCompletedMonth.label}: {formatINR(latestCompletedMonth.netSales)} net · {latestCompletedMonth.observedDays}/{latestCompletedMonth.totalDays} days observed
              </p>
            </div>
            <TrendingUp className="w-4 h-4 text-light-primary dark:text-[#B7C4FF] shrink-0" />
          </header>

          <div className="flex flex-col gap-2">
            {reorderCandidates.map((cand) => (
              <button
                key={cand.medicine.id}
                type="button"
                onClick={() => can('VIEW_INSIGHTS') && setActiveScreen('insights')}
                className="w-full text-left p-2.5 rounded bg-light-surface-container-low dark:bg-[#1A1B23] border border-light-outline-variant dark:border-[#434655] hover:border-light-primary flex items-center justify-between gap-2 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-light-on-surface dark:text-[#E2E1ED] truncate">
                    {cand.medicine.brandName}
                  </p>
                  <p className="text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
                    Avg {cand.medicine.avgDailyNetObserved}/day · {cand.sellableStock} sellable · {cand.leadTimeDays}d lead
                  </p>
                </div>
                <span className="font-mono text-sm font-semibold text-light-primary dark:text-[#B7C4FF] tabular-nums shrink-0">
                  +{cand.suggestedQty}
                </span>
              </button>
            ))}
            {reorderCandidates.length === 0 && (
              <p className="py-4 text-center text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                All tracked SKUs currently have sufficient sellable and inbound stock.
              </p>
            )}
          </div>

          <footer className="flex items-center justify-between gap-2 pt-3 border-t border-light-outline-variant dark:border-[#434655]">
            {can('VIEW_INSIGHTS') ? (
              <button
                type="button"
                onClick={() => setActiveScreen('insights')}
                className="text-xs font-semibold text-light-primary dark:text-[#B7C4FF] hover:underline"
              >
                Open Reorder Plan
              </button>
            ) : (
              <span className="text-xs text-light-on-surface-variant">Owner Insights</span>
            )}
            {can('EDIT_PO') && (
              <button
                type="button"
                disabled={reorderCandidates.length === 0}
                onClick={handleQuickCreatePO}
                className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container disabled:opacity-50 transition-colors"
              >
                Create Draft PO
              </button>
            )}
          </footer>
        </article>
      </section>

      {/* Bottom Section: Recent Committed Ledger & Pending Approval Card */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
          <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                Recent Committed Ledger
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                Append-only movements · Drafts have no stock effect
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setInventoryInitialTab('ledger');
                setActiveScreen('inventory');
              }}
              className="text-xs font-semibold text-light-primary dark:text-[#B7C4FF] hover:underline"
            >
              View Full Ledger
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                <tr>
                  <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    Transaction ID
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    Event
                  </th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    Actor
                  </th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    Amount
                  </th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    Time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                {recentLedger.map((item) => {
                  const navigateToLedgerSource = () => {
                    if (item.id.startsWith('SAL-') || item.id.startsWith('RET-')) {
                      setSalesInitialTab('history');
                      setActiveScreen('sales');
                    } else if (item.id.startsWith('PUR-')) {
                      setPurchasesInitialTab('orders');
                      setActiveScreen('purchases');
                    } else {
                      setInventoryInitialTab('ledger');
                      setActiveScreen('inventory');
                    }
                  };
                  return (
                    <tr
                      key={item.id}
                      onClick={navigateToLedgerSource}
                      className="hover:bg-light-surface-container-low dark:hover:bg-[#282932] cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{item.id}</td>
                      <td className="px-3 py-2.5 text-sm">{item.event}</td>
                      <td className="px-3 py-2.5 text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                        {item.actor}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums ${
                          item.amount < 0
                            ? 'text-light-error'
                            : item.isPositive
                            ? 'text-light-secondary dark:text-[#68DBA9]'
                            : 'text-light-on-surface dark:text-[#E2E1ED]'
                        }`}
                      >
                        {item.isPositive && item.amount > 0 ? `+${formatINR(item.amount)}` : formatINR(item.amount)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-light-on-surface-variant tabular-nums">
                        {formatTimeIST(item.time)}
                      </td>
                    </tr>
                  );
                })}
                {recentLedger.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                      No committed transactions recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right 1/3: Pending Approval Card */}
        {primaryPendingCount ? (
          <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col justify-between gap-4">
            <header className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                  Count Variance ({primaryPendingCount.id})
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  {primaryPendingCount.submittedBy} · Batch {primaryPendingCount.batchNumber}
                </p>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-warning-container text-on-warning-container text-[11px] font-semibold">
                Needs Review
              </span>
            </header>

            <p className="text-sm text-light-on-surface dark:text-[#E2E1ED]">
              Expected {primaryPendingCount.expectedSnapshotQty} vs Physical{' '}
              <strong className="font-mono">{primaryPendingCount.actualCountQty}</strong> ({primaryPendingCount.varianceQty} delta).{' '}
              {primaryPendingCount.reason}
            </p>

            <footer className="flex items-center justify-end gap-2 pt-3 border-t border-light-outline-variant dark:border-[#434655]">
              {can('APPROVE_COUNT') ? (
                <>
                  <button
                    type="button"
                    onClick={() => reviewPhysicalCount(primaryPendingCount.id, 'RECOUNT')}
                    className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low"
                  >
                    Recount
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewPhysicalCount(primaryPendingCount.id, 'APPROVE')}
                    className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
                  >
                    Approve Delta
                  </button>
                </>
              ) : (
                <span className="text-xs text-light-on-surface-variant">Owner approval required</span>
              )}
            </footer>
          </article>
        ) : primaryPendingReturn ? (
          <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col justify-between gap-4">
            <header className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-light-on-surface dark:text-[#E2E1ED]">
                  Return Disposition ({primaryPendingReturn.returnNumber})
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  {primaryPendingReturn.medicineName} · {primaryPendingReturn.batchNumber}
                </p>
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-warning-container text-on-warning-container text-[11px] font-semibold">
                Quarantined
              </span>
            </header>
            <p className="text-sm text-light-on-surface dark:text-[#E2E1ED]">
              {primaryPendingReturn.qty} unit(s) returned ({primaryPendingReturn.condition.replace('_', ' ')}). {primaryPendingReturn.reason}
            </p>
            <footer className="flex items-center justify-end gap-2 pt-3 border-t border-light-outline-variant dark:border-[#434655]">
              {can('APPROVE_RETURN') ? (
                <>
                  <button
                    type="button"
                    onClick={() => reviewCustomerReturn(primaryPendingReturn.id, 'DISPOSED')}
                    className="px-3 py-1.5 rounded border border-light-error text-light-error text-xs font-semibold"
                  >
                    Dispose
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewCustomerReturn(primaryPendingReturn.id, 'QUARANTINED')}
                    className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
                  >
                    Keep Quarantined
                  </button>
                </>
              ) : (
                <span className="text-xs text-light-on-surface-variant">Owner disposition required</span>
              )}
            </footer>
          </article>
        ) : (
          <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-2">
            <h2 className="text-base font-semibold text-light-on-surface dark:text-[#E2E1ED]">
              Approvals Queue Clear
            </h2>
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
              All physical count variances and customer return dispositions have been reviewed and reconciled.
            </p>
          </article>
        )}
      </section>
    </div>
  );
};
