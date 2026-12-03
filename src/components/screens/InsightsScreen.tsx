import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileSpreadsheet,
  Info,
  Printer,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import {
  APP_REFERENCE_DATE,
  computeReorderSuggestion,
  downloadCSV,
  formatDateShort,
  formatDateTimeIST,
  formatINR,
  getBatchState,
} from '../../utils/calculations';

export const InsightsScreen: React.FC = () => {
  const {
    storeConfig,
    medicines,
    batches,
    suppliers,
    purchaseOrders,
    receipts,
    sales,
    returns,
    movements,
    monthlyMetrics,
    can,
    createDraftPO,
    setPurchasesInitialTab,
    setActiveScreen,
    pushToast,
  } = useMedistock();

  const [tab, setTab] = useState<'trends' | 'reports'>('trends');

  // Trends & Reorder state (FR-ANA-01 .. FR-ANA-05)
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('2026-11');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedMedicineId, setSelectedMedicineId] = useState<string>('ALL');

  const categories = useMemo(
    () => Array.from(new Set(medicines.map((m) => m.category))).sort(),
    [medicines]
  );

  const selectedMonth =
    monthlyMetrics.find((m) => m.monthKey === selectedMonthKey) || monthlyMetrics[0];

  const priorMonth = useMemo(() => {
    const idx = monthlyMetrics.findIndex((m) => m.monthKey === selectedMonthKey);
    if (idx === -1) return undefined;
    // monthlyMetrics ordered 2026-11, 2026-10, 2026-09, 2026-12
    const [y, m] = selectedMonthKey.split('-').map(Number);
    const prevDate = new Date(Date.UTC(y, m - 2, 1));
    const prevKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
    return monthlyMetrics.find((x) => x.monthKey === prevKey);
  }, [monthlyMetrics, selectedMonthKey]);

  const monthDisplayStats = useMemo(() => {
    if (selectedMedicineId !== 'ALL') {
      const med = medicines.find((m) => m.id === selectedMedicineId);
      const estNetUnits = Math.round((med?.avgDailyNetObserved || 0) * selectedMonth.observedDays);
      const grossSales = Math.round(estNetUnits * (med?.salePrice || 0));
      const returnsAmt = Math.round(grossSales * 0.01);
      const netSales = grossSales - returnsAmt;
      const priorEstUnits = priorMonth
        ? Math.round((med?.avgDailyNetObserved || 0) * priorMonth.observedDays * 0.94)
        : null;
      const priorNetSales = priorEstUnits !== null ? Math.round(priorEstUnits * (med?.salePrice || 0) * 0.99) : null;
      const pctChange =
        priorNetSales && priorNetSales > 0
          ? Number((((netSales - priorNetSales) / priorNetSales) * 100).toFixed(1))
          : null;
      return {
        scopeLabel: med ? `${med.brandName} (${med.strength})` : 'Selected Medicine',
        grossSales,
        returnsAmount: returnsAmt,
        netSales,
        netUnits: estNetUnits,
        pctChange,
        priorLabel: priorMonth ? priorMonth.label : 'Prior Month',
      };
    }

    if (selectedCategory !== 'ALL') {
      const cat = selectedMonth.categoryBreakdown[selectedCategory];
      const netSales = cat?.netSales ?? 0;
      const netUnits = cat?.netUnits ?? 0;
      const returnsAmount = Math.round(netSales * 0.009);
      const grossSales = netSales + returnsAmount;
      const priorCat = priorMonth?.categoryBreakdown[selectedCategory];
      const pctChange =
        priorCat && priorCat.netSales > 0
          ? Number((((netSales - priorCat.netSales) / priorCat.netSales) * 100).toFixed(1))
          : null;
      return {
        scopeLabel: `${selectedCategory} Category`,
        grossSales,
        returnsAmount,
        netSales,
        netUnits,
        pctChange,
        priorLabel: priorMonth ? priorMonth.label : 'Prior Month',
      };
    }

    const pctChange =
      priorMonth && priorMonth.netSales > 0
        ? Number((((selectedMonth.netSales - priorMonth.netSales) / priorMonth.netSales) * 100).toFixed(1))
        : null;

    return {
      scopeLabel: 'All Store Categories',
      grossSales: selectedMonth.grossSales,
      returnsAmount: selectedMonth.returnsAmount,
      netSales: selectedMonth.netSales,
      netUnits: selectedMonth.netUnits,
      pctChange,
      priorLabel: priorMonth ? priorMonth.label : 'Prior Month',
    };
  }, [selectedMedicineId, selectedCategory, selectedMonth, priorMonth, medicines]);

  // Reorder calculations for all active medicines
  const reorderRows = useMemo(() => {
    return medicines
      .filter((m) => !m.archived)
      .filter((m) => selectedCategory === 'ALL' || m.category === selectedCategory)
      .filter((m) => selectedMedicineId === 'ALL' || m.id === selectedMedicineId)
      .map((m) => computeReorderSuggestion(m, batches, purchaseOrders, storeConfig))
      .sort((a, b) => b.suggestedQty - a.suggestedQty);
  }, [medicines, batches, purchaseOrders, storeConfig, selectedCategory, selectedMedicineId]);

  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({
    'MED-05': true,
    'MED-06': true,
  });
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [poSupplierId, setPoSupplierId] = useState<string>(suppliers.find((s) => s.active)?.id || 'SUP-01');

  const getEffectiveOrderQty = (medId: string, suggested: number) =>
    qtyOverrides[medId] !== undefined ? qtyOverrides[medId] : suggested;

  const toggleAllReorder = (checked: boolean) => {
    const next: Record<string, boolean> = {};
    reorderRows.forEach((r) => {
      if (getEffectiveOrderQty(r.medicine.id, r.suggestedQty) > 0) {
        next[r.medicine.id] = checked;
      }
    });
    setSelectedIds(next);
  };

  const handleConvertSelectedToPO = () => {
    const chosen = reorderRows.filter(
      (r) => selectedIds[r.medicine.id] && getEffectiveOrderQty(r.medicine.id, r.suggestedQty) > 0
    );
    if (chosen.length === 0) {
      pushToast('Select at least one medicine with order quantity > 0.', 'error');
      return;
    }
    const lines = chosen.map((r) => {
      const lastBatch = batches.find((b) => b.medicineId === r.medicine.id);
      return {
        medicineId: r.medicine.id,
        orderedQty: getEffectiveOrderQty(r.medicine.id, r.suggestedQty),
        unitCostEstimate: lastBatch?.unitCost || Number((r.medicine.salePrice * 0.76).toFixed(2)),
      };
    });
    const res = createDraftPO({
      supplierId: poSupplierId,
      expectedDate: '2026-12-07',
      lines,
      notes: `Generated from Insights Reorder Plan (${selectedMonth.label}). Lead ${storeConfig.defaultLeadDays}d + Safety ${storeConfig.defaultSafetyDays}d.`,
    });
    if (res.ok) {
      setPurchasesInitialTab('orders');
      setActiveScreen('purchases');
    }
  };

  const handleExportTrendsCSV = () => {
    const headers = [
      'Report Timestamp',
      'Timezone',
      'Month',
      'Category Filter',
      'Medicine',
      'Strength',
      'Base Pack Unit',
      'Avg Daily Net Observed',
      'Observed Days',
      'Stockout Days Excluded',
      'Basis',
      'Sellable Stock',
      'Confirmed Inbound',
      'Lead + Safety Days',
      'Suggested / Edited Order Qty',
    ];
    const ts = formatDateTimeIST(new Date().toISOString());
    const rows = reorderRows.map((r) => [
      ts,
      storeConfig.timezone,
      selectedMonth.label,
      selectedCategory,
      r.medicine.brandName,
      r.medicine.strength,
      r.medicine.packLabel,
      r.medicine.observedDays > 0 ? r.medicine.avgDailyNetObserved : 'Unavailable',
      r.medicine.observedDays,
      r.medicine.stockoutDays,
      r.usedFallback ? 'Threshold fallback (<30d)' : `${r.medicine.observedDays}d observed`,
      r.sellableStock,
      r.inboundQty,
      r.leadTimeDays + r.safetyDays,
      getEffectiveOrderQty(r.medicine.id, r.suggestedQty),
    ]);
    downloadCSV(`medistock_reorder_plan_${selectedMonthKey}.csv`, headers, rows);
    pushToast(`Filtered reorder report exported (${reorderRows.length} rows · EXP-${selectedMonthKey}).`);
  };

  // Reconciliation & Reports state (FR-REP-01 .. FR-REP-04)
  const [reportKind, setReportKind] = useState<'valuation' | 'reconciliation' | 'margin'>('valuation');
  const [dateFrom, setDateFrom] = useState('2026-11-01');
  const [dateTo, setDateTo] = useState('2026-12-03');
  const [showPrintModal, setShowPrintModal] = useState(false);

  const valuationData = useMemo(() => {
    const rows = batches
      .filter((b) => b.onHandQty > 0 && !b.disposed)
      .map((b) => {
        const med = medicines.find((m) => m.id === b.medicineId);
        const state = getBatchState(b, storeConfig.nearExpiryDays, APP_REFERENCE_DATE);
        const isQuarantinedOrBlocked = state === 'QUARANTINED' || state === 'EXPIRED' || state === 'RECALLED';
        const costMissing = b.unitCost <= 0;
        const totalCostValue = b.onHandQty * b.unitCost;
        const sellableCostValue = b.sellableQty * b.unitCost;
        const blockedCostValue = isQuarantinedOrBlocked ? b.onHandQty * b.unitCost : 0;
        return {
          batch: b,
          med,
          state,
          costMissing,
          totalCostValue,
          sellableCostValue,
          blockedCostValue,
        };
      });

    const totalOnHandVal = rows.reduce((s, r) => s + r.totalCostValue, 0);
    const totalSellableVal = rows.reduce((s, r) => s + r.sellableCostValue, 0);
    const totalBlockedVal = rows.reduce((s, r) => s + r.blockedCostValue, 0);
    const missingCostCount = rows.filter((r) => r.costMissing).length;
    return { rows, totalOnHandVal, totalSellableVal, totalBlockedVal, missingCostCount };
  }, [batches, medicines, storeConfig.nearExpiryDays]);

  const filteredSalesForReport = useMemo(
    () =>
      sales.filter((s) => {
        const d = s.committedAt.slice(0, 10);
        return s.status !== 'VOIDED' && d >= dateFrom && d <= dateTo;
      }),
    [sales, dateFrom, dateTo]
  );

  const filteredReceiptsForReport = useMemo(
    () =>
      receipts.filter((r) => {
        const d = r.committedAt.slice(0, 10);
        return r.status === 'POSTED' && d >= dateFrom && d <= dateTo;
      }),
    [receipts, dateFrom, dateTo]
  );

  const filteredReturnsForReport = useMemo(
    () =>
      returns.filter((r) => {
        const d = r.createdAt.slice(0, 10);
        return d >= dateFrom && d <= dateTo;
      }),
    [returns, dateFrom, dateTo]
  );

  const marginLines = useMemo(() => {
    const items: Array<{
      receiptNumber: string;
      committedAt: string;
      medicineName: string;
      batchNumber: string;
      netQty: number;
      netSalesExclTax: number;
      allocatedCost: number | null;
      estMargin: number | null;
    }> = [];

    filteredSalesForReport.forEach((sale) => {
      sale.lines.forEach((line) => {
        const netQty = Math.max(0, line.qty - line.returnedQty);
        if (netQty === 0) return;
        const batch = batches.find((b) => b.id === line.batchId);
        const unitNetExclTax = line.unitPrice * (1 - line.discountPct / 100);
        const netSalesExclTax = Number((unitNetExclTax * netQty).toFixed(2));
        const unitCost = batch && batch.unitCost > 0 ? batch.unitCost : null;
        const allocatedCost = unitCost !== null ? Number((unitCost * netQty).toFixed(2)) : null;
        const estMargin = allocatedCost !== null ? Number((netSalesExclTax - allocatedCost).toFixed(2)) : null;

        items.push({
          receiptNumber: sale.receiptNumber,
          committedAt: sale.committedAt,
          medicineName: line.medicineName,
          batchNumber: line.batchNumber,
          netQty,
          netSalesExclTax,
          allocatedCost,
          estMargin,
        });
      });
    });
    return items;
  }, [filteredSalesForReport, batches]);

  const handleExportReportCSV = () => {
    if (reportKind === 'valuation') {
      downloadCSV(
        `medistock_inventory_valuation_${APP_REFERENCE_DATE}.csv`,
        ['Medicine', 'Batch', 'Expiry', 'State', 'On-Hand', 'Sellable', 'Unit Cost (INR)', 'On-Hand Valuation (INR)', 'Blocked/Quarantined Value (INR)'],
        valuationData.rows.map((r) => [
          r.med ? `${r.med.brandName} ${r.med.strength}` : r.batch.medicineId,
          r.batch.batchNumber,
          r.batch.expiryDate,
          r.state,
          r.batch.onHandQty,
          r.batch.sellableQty,
          r.costMissing ? 'MISSING_COST' : r.batch.unitCost.toFixed(2),
          r.totalCostValue.toFixed(2),
          r.blockedCostValue.toFixed(2),
        ])
      );
      pushToast(`Inventory valuation exported (${valuationData.rows.length} batches).`);
    } else if (reportKind === 'reconciliation') {
      downloadCSV(
        `medistock_reconciliation_${dateFrom}_to_${dateTo}.csv`,
        ['Type', 'Reference', 'Committed Timestamp (IST)', 'Party / Mode', 'Status', 'Net Amount (INR)'],
        [
          ...filteredSalesForReport.map((s) => ['SALE', s.receiptNumber, formatDateTimeIST(s.committedAt), s.paymentMode, s.status, s.netTotal.toFixed(2)]),
          ...filteredReceiptsForReport.map((r) => ['PURCHASE', r.receiptNumber, formatDateTimeIST(r.committedAt), r.supplierName, r.status, r.invoiceTotal.toFixed(2)]),
          ...filteredReturnsForReport.map((ret) => ['RETURN', ret.returnNumber, formatDateTimeIST(ret.createdAt), ret.kind, ret.disposition, (-ret.amount).toFixed(2)]),
        ]
      );
      pushToast('Reconciliation ledger CSV exported (cancelled drafts excluded).');
    } else {
      downloadCSV(
        `medistock_estimated_margin_${dateFrom}_to_${dateTo}.csv`,
        ['Receipt', 'Committed IST', 'Medicine', 'Batch', 'Net Qty', 'Net Sales Excl Tax (INR)', 'Allocated Cost (INR)', 'Estimated Margin (INR)'],
        marginLines.map((m) => [
          m.receiptNumber,
          formatDateTimeIST(m.committedAt),
          m.medicineName,
          m.batchNumber,
          m.netQty,
          m.netSalesExclTax.toFixed(2),
          m.allocatedCost !== null ? m.allocatedCost.toFixed(2) : 'UNKNOWN',
          m.estMargin !== null ? m.estMargin.toFixed(2) : 'UNKNOWN',
        ])
      );
      pushToast('Estimated operational margin CSV exported.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 bg-light-surface-container-lowest dark:bg-[#1E1F27] p-1 rounded border border-light-outline-variant dark:border-[#434655]">
          <button
            type="button"
            onClick={() => setTab('trends')}
            className={`px-4 py-1.5 rounded text-xs font-semibold transition-colors ${
              tab === 'trends'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
            }`}
          >
            Monthly Trends & Reorder Plan
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`px-4 py-1.5 rounded text-xs font-semibold transition-colors ${
              tab === 'reports'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:bg-light-surface-container-low dark:hover:bg-[#282932]'
            }`}
          >
            Reconciliation & Valuation Reports
          </button>
        </div>

        <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
          Report Timezone: {storeConfig.timezone} · Store Date: {formatDateShort(APP_REFERENCE_DATE)}
        </span>
      </div>

      {tab === 'trends' && (
        <>
          {/* Filter Strip (FR-ANA-01) */}
          <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-wrap items-end gap-4">
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Reporting Period
              <select
                value={selectedMonthKey}
                onChange={(e) => setSelectedMonthKey(e.target.value)}
                className="mt-1 block rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5 text-light-on-surface dark:text-[#E2E1ED]"
              >
                {monthlyMetrics.map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.label} {m.isPartial ? '(Partial Month)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Category Filter
              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setSelectedMedicineId('ALL');
                }}
                className="mt-1 block rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5 text-light-on-surface dark:text-[#E2E1ED]"
              >
                <option value="ALL">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7] min-w-[220px]">
              Medicine Filter
              <select
                value={selectedMedicineId}
                onChange={(e) => setSelectedMedicineId(e.target.value)}
                className="mt-1 block w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5 text-light-on-surface dark:text-[#E2E1ED]"
              >
                <option value="ALL">All Medicines ({medicines.filter((m) => !m.archived).length})</option>
                {medicines
                  .filter((m) => selectedCategory === 'ALL' || m.category === selectedCategory)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.brandName} ({m.strength}) {m.archived ? '[Archived]' : ''}
                    </option>
                  ))}
              </select>
            </label>

            {(selectedCategory !== 'ALL' || selectedMedicineId !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('ALL');
                  setSelectedMedicineId('ALL');
                }}
                className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
              >
                Reset Filters
              </button>
            )}
          </section>

          {/* Monthly Net Sales Comparison & Coverage Strip (FR-ANA-01 to FR-ANA-03) */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  {selectedMonth.label} Net Sales
                </span>
                {selectedMonth.isPartial && (
                  <span className="px-2 py-0.5 rounded bg-warning-container text-on-warning-container text-[11px] font-semibold">
                    Partial Month
                  </span>
                )}
              </div>
              <span className="font-headline font-semibold text-2xl text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
                {formatINR(monthDisplayStats.netSales)}
              </span>
              <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
                Gross {formatINR(monthDisplayStats.grossSales)} · Returns -{formatINR(monthDisplayStats.returnsAmount)} · {monthDisplayStats.netUnits.toLocaleString('en-IN')} net units
              </span>
            </article>

            <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-1">
              <span className="text-sm font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                {monthDisplayStats.priorLabel} Comparison
              </span>
              <span
                className={`font-headline font-semibold text-2xl tabular-nums ${
                  monthDisplayStats.pctChange === null
                    ? 'text-light-on-surface-variant'
                    : monthDisplayStats.pctChange >= 0
                    ? 'text-light-secondary dark:text-[#68DBA9]'
                    : 'text-light-error'
                }`}
              >
                {monthDisplayStats.pctChange === null
                  ? 'Not Applicable'
                  : `${monthDisplayStats.pctChange >= 0 ? '+' : ''}${monthDisplayStats.pctChange}%`}
              </span>
              <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
                Prior year ({selectedMonth.monthKey.slice(0, 4) === '2026' ? '2025' : 'Prior'}): Unavailable · Scope: {monthDisplayStats.scopeLabel}
              </span>
            </article>

            <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-1">
              <span className="text-sm font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Data Coverage & Stockouts
              </span>
              <span className="font-headline font-semibold text-2xl text-light-on-surface dark:text-[#E2E1ED] tabular-nums">
                {selectedMonth.observedDays} / {selectedMonth.totalDays} days
              </span>
              <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] tabular-nums">
                {selectedMonth.stockoutDays} stockout days excluded from avg (not treated as zero demand)
              </span>
            </article>
          </section>

          {/* Monthly Trend Comparison Table */}
          <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-light-primary" />
                <h2 className="font-title font-semibold text-base text-light-on-surface dark:text-[#E2E1ED]">
                  Month-by-Month Net Sales & Coverage Comparison
                </h2>
              </div>
              <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                Identical base strip units · Missing prior-year history explicitly labeled Unavailable
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655] text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  <tr>
                    <th className="px-4 py-2.5">Month</th>
                    <th className="px-3 py-2.5 text-right">Gross Sales</th>
                    <th className="px-3 py-2.5 text-right">Returns</th>
                    <th className="px-3 py-2.5 text-right">Net Sales</th>
                    <th className="px-3 py-2.5 text-right">Net Units</th>
                    <th className="px-3 py-2.5">Coverage & Stockouts</th>
                    <th className="px-4 py-2.5">Prior Year Comparison</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655] text-sm">
                  {monthlyMetrics.map((m) => (
                    <tr
                      key={m.monthKey}
                      onClick={() => setSelectedMonthKey(m.monthKey)}
                      className={`cursor-pointer transition-colors ${
                        m.monthKey === selectedMonthKey
                          ? 'bg-light-surface-container-low/80 dark:bg-[#282932]'
                          : 'hover:bg-light-surface-container-low/40 dark:hover:bg-[#1A1B23]'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-medium">
                        {m.label}{' '}
                        {m.isPartial && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-warning-container text-on-warning-container text-[10px] font-semibold">
                            Partial
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{formatINR(m.grossSales)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-light-error tabular-nums">-{formatINR(m.returnsAmount)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatINR(m.netSales)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{m.netUnits.toLocaleString('en-IN')}</td>
                      <td className="px-3 py-2.5 text-xs tabular-nums">
                        {m.observedDays}/{m.totalDays}d · {m.stockoutDays} stockout d
                      </td>
                      <td className="px-4 py-2.5 text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                        {m.priorYearAvailable && m.priorYearNetSales !== undefined
                          ? formatINR(m.priorYearNetSales)
                          : 'Unavailable (No 2025 history)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Explainable Reorder Table (FR-ANA-04 & FR-ANA-05) */}
          <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
            <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-title font-semibold text-base text-light-on-surface dark:text-[#E2E1ED]">
                  Explainable Reorder Candidates
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] mt-0.5">
                  Formula: <span className="font-mono">max(0, ceil(Avg Daily Net × (Lead {storeConfig.defaultLeadDays}d + Safety {storeConfig.defaultSafetyDays}d)) − Sellable − Inbound)</span> · Rounded to 10-strip lot
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Target supplier for Draft PO"
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-xs px-2.5 py-1.5"
                >
                  {suppliers
                    .filter((s) => s.active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        Supplier: {s.name}
                      </option>
                    ))}
                </select>
                {can('EXPORT_REPORTS') && (
                  <button
                    type="button"
                    onClick={handleExportTrendsCSV}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleConvertSelectedToPO}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>Convert Selected to Draft PO</span>
                </button>
              </div>
            </div>

            <div className="px-4 py-2 bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655] flex items-center gap-2 text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
              <Info className="w-3.5 h-3.5 shrink-0 text-light-primary" />
              <span>
                Lead time and safety days are store planning configuration, not guaranteed supplier delivery promises. Medicines with &lt;30 usable observed days fall back to owner minimum thresholds.
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                  <tr className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    <th scope="col" className="px-4 py-2.5 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all reorder candidates"
                        onChange={(e) => toggleAllReorder(e.target.checked)}
                        className="rounded-sm border-light-outline text-light-primary"
                      />
                    </th>
                    <th scope="col" className="px-4 py-2.5">Medicine</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Avg Daily Net</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Sellable / Inbound</th>
                    <th scope="col" className="px-3 py-2.5">Basis & Assumptions</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Order Qty (Editable)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655] text-sm">
                  {reorderRows.map((r) => {
                    const effectiveQty = getEffectiveOrderQty(r.medicine.id, r.suggestedQty);
                    return (
                      <tr key={r.medicine.id} className="hover:bg-light-surface-container-low/40 dark:hover:bg-[#282932]/50">
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedIds[r.medicine.id])}
                            onChange={(e) =>
                              setSelectedIds((prev) => ({ ...prev, [r.medicine.id]: e.target.checked }))
                            }
                            aria-label={`Select ${r.medicine.brandName}`}
                            className="rounded-sm border-light-outline text-light-primary"
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-medium block">
                            {r.medicine.brandName} ({r.medicine.strength})
                          </span>
                          <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                            {r.medicine.category} · Min threshold {r.medicine.minThreshold} · Pack {r.medicine.packLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          {r.medicine.avgDailyNetObserved.toFixed(1)} / day
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          <span className={r.sellableStock <= r.medicine.minThreshold ? 'text-warning font-semibold' : ''}>
                            {r.sellableStock}
                          </span>{' '}
                          / {r.inboundQty}
                        </td>
                        <td className="px-3 py-2.5">
                          {r.usedFallback ? (
                            <span className="px-2 py-0.5 rounded bg-warning-container text-on-warning-container text-[11px] font-semibold">
                              Threshold fallback (&lt;30d · {r.medicine.observedDays}d obs)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container text-[11px] font-semibold">
                              {r.medicine.observedDays}d observed · {r.leadTimeDays}d+{r.safetyDays}d
                            </span>
                          )}
                          {r.medicine.stockoutDays > 0 && (
                            <span className="block text-[11px] text-light-on-surface-variant dark:text-[#C4C5D7] mt-0.5">
                              {r.medicine.stockoutDays} stockout days excluded
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            value={effectiveQty}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setQtyOverrides((prev) => ({ ...prev, [r.medicine.id]: val }));
                              if (val > 0) {
                                setSelectedIds((prev) => ({ ...prev, [r.medicine.id]: true }));
                              }
                            }}
                            aria-label={`Order quantity for ${r.medicine.brandName}`}
                            className="w-20 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] font-mono text-xs text-right px-2 py-1 tabular-nums"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {reorderRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                        No active medicines match the selected category or medicine filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'reports' && (
        <section className="flex flex-col gap-4">
          {/* Report Selector & Date Filter (FR-REP-01 .. FR-REP-04) */}
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Report View
                <select
                  value={reportKind}
                  onChange={(e) => setReportKind(e.target.value as typeof reportKind)}
                  className="mt-1 block rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5"
                >
                  <option value="valuation">Inventory Valuation by Batch Cost (FR-REP-01)</option>
                  <option value="reconciliation">Sales, Purchases & Returns Reconciliation (FR-REP-02)</option>
                  <option value="margin">Estimated Gross Margin by Sale Line (FR-REP-04)</option>
                </select>
              </label>

              {reportKind !== 'valuation' && (
                <>
                  <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    From Date (Committed IST)
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="mt-1 block rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5 font-mono"
                    />
                  </label>
                  <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    To Date (Committed IST)
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="mt-1 block rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#11131B] text-sm px-3 py-1.5 font-mono"
                    />
                  </label>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {can('EXPORT_REPORTS') && (
                <button
                  type="button"
                  onClick={handleExportReportCSV}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low dark:hover:bg-[#282932]"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export Safe CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPrintModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Printable Report</span>
              </button>
            </div>
          </div>

          {reportKind === 'valuation' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Total On-Hand Cost Valuation</span>
                  <p className="font-headline font-semibold text-2xl tabular-nums mt-1">{formatINR(valuationData.totalOnHandVal, true)}</p>
                  <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">Reconciles directly to active batch acquisition costs</span>
                </div>
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Sellable Stock Value</span>
                  <p className="font-headline font-semibold text-2xl text-success tabular-nums mt-1">{formatINR(valuationData.totalSellableVal, true)}</p>
                  <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">Eligible FEFO batches available at counter</span>
                </div>
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Quarantined / Expired / Blocked Value</span>
                  <p className="font-headline font-semibold text-2xl text-light-error tabular-nums mt-1">{formatINR(valuationData.totalBlockedVal, true)}</p>
                  <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                    {valuationData.missingCostCount > 0 ? `${valuationData.missingCostCount} batches missing unit cost` : 'All active batches have recorded cost'}
                  </span>
                </div>
              </div>

              <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655] text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                      <tr>
                        <th className="px-4 py-2.5">Medicine</th>
                        <th className="px-3 py-2.5">Batch & Expiry</th>
                        <th className="px-3 py-2.5">State</th>
                        <th className="px-3 py-2.5 text-right">On-Hand</th>
                        <th className="px-3 py-2.5 text-right">Sellable</th>
                        <th className="px-3 py-2.5 text-right">Unit Cost</th>
                        <th className="px-4 py-2.5 text-right">Batch Cost Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                      {valuationData.rows.map((r) => (
                        <tr key={r.batch.id}>
                          <td className="px-4 py-2.5 font-medium">
                            {r.med ? `${r.med.brandName} (${r.med.strength})` : r.batch.medicineId}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs tabular-nums">
                            {r.batch.batchNumber} · {r.batch.expiryInputLabel}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                r.state === 'SELLABLE'
                                  ? 'bg-success-container text-on-success-container'
                                  : r.state === 'NEAR_EXPIRY'
                                  ? 'bg-warning-container text-on-warning-container'
                                  : 'bg-light-error-container text-light-on-error-container'
                              }`}
                            >
                              {r.state}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{r.batch.onHandQty}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{r.batch.sellableQty}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                            {r.costMissing ? (
                              <span className="text-light-error font-semibold">Missing Cost</span>
                            ) : (
                              formatINR(r.batch.unitCost, true)
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                            {formatINR(r.totalCostValue, true)}
                            {r.blockedCostValue > 0 && (
                              <span className="block text-[11px] text-light-error font-normal">
                                Blocked: {formatINR(r.blockedCostValue, true)}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {reportKind === 'reconciliation' && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Posted Sales ({filteredSalesForReport.length})</span>
                  <p className="font-headline font-semibold text-xl tabular-nums mt-1">
                    {formatINR(filteredSalesForReport.reduce((s, x) => s + x.netTotal, 0), true)}
                  </p>
                </div>
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Posted Receipts ({filteredReceiptsForReport.length})</span>
                  <p className="font-headline font-semibold text-xl tabular-nums mt-1">
                    {formatINR(filteredReceiptsForReport.reduce((s, x) => s + x.invoiceTotal, 0), true)}
                  </p>
                </div>
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Recorded Returns ({filteredReturnsForReport.length})</span>
                  <p className="font-headline font-semibold text-xl text-warning tabular-nums mt-1">
                    {formatINR(filteredReturnsForReport.reduce((s, x) => s + x.amount, 0), true)}
                  </p>
                </div>
                <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4">
                  <span className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">Ledger Movements</span>
                  <p className="font-headline font-semibold text-xl tabular-nums mt-1">{movements.length}</p>
                </div>
              </div>

              <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-hidden">
                <div className="px-4 py-2.5 border-b border-light-outline-variant dark:border-[#434655] text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Date semantics: Filtered by committed store date ({storeConfig.timezone}). Voided sales and cancelled drafts are excluded.
                </div>
                {filteredSalesForReport.length === 0 && filteredReceiptsForReport.length === 0 && filteredReturnsForReport.length === 0 ? (
                  <div className="p-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                    No posted transactions found between {dateFrom} and {dateTo}. Exporting CSV produces a clean header-only file.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655] text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                        <tr>
                          <th className="px-4 py-2.5">Type</th>
                          <th className="px-3 py-2.5">Reference</th>
                          <th className="px-3 py-2.5">Committed Time (IST)</th>
                          <th className="px-3 py-2.5">Counterparty / Mode</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                        {filteredSalesForReport.map((s) => (
                          <tr key={s.id}>
                            <td className="px-4 py-2.5 text-xs font-semibold text-light-primary">SALE</td>
                            <td className="px-3 py-2.5 font-mono text-xs">{s.receiptNumber}</td>
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{formatDateTimeIST(s.committedAt)}</td>
                            <td className="px-3 py-2.5 text-xs">{s.paymentMode} · {s.committedBy}</td>
                            <td className="px-3 py-2.5 text-xs">{s.status}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatINR(s.netTotal, true)}</td>
                          </tr>
                        ))}
                        {filteredReceiptsForReport.map((r) => (
                          <tr key={r.id}>
                            <td className="px-4 py-2.5 text-xs font-semibold text-success">PURCHASE</td>
                            <td className="px-3 py-2.5 font-mono text-xs">{r.receiptNumber}</td>
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{formatDateTimeIST(r.committedAt)}</td>
                            <td className="px-3 py-2.5 text-xs">{r.supplierName} ({r.supplierInvoiceRef})</td>
                            <td className="px-3 py-2.5 text-xs">{r.status}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatINR(r.invoiceTotal, true)}</td>
                          </tr>
                        ))}
                        {filteredReturnsForReport.map((ret) => (
                          <tr key={ret.id}>
                            <td className="px-4 py-2.5 text-xs font-semibold text-warning">{ret.kind === 'CUSTOMER_RETURN' ? 'CUST RETURN' : 'SUPP RETURN'}</td>
                            <td className="px-3 py-2.5 font-mono text-xs">{ret.returnNumber}</td>
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{formatDateTimeIST(ret.createdAt)}</td>
                            <td className="px-3 py-2.5 text-xs">{ret.medicineName} ({ret.batchNumber})</td>
                            <td className="px-3 py-2.5 text-xs">{ret.disposition}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-xs text-warning font-semibold tabular-nums">-{formatINR(ret.amount, true)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {reportKind === 'margin' && (
            <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-hidden">
              <div className="px-4 py-3 border-b border-light-outline-variant dark:border-[#434655] bg-warning-container/40 flex items-center gap-2 text-xs text-light-on-surface dark:text-[#E2E1ED]">
                <AlertCircle className="w-4 h-4 text-warning shrink-0" />
                <span>
                  <strong>Operational Estimate Only (FR-REP-04):</strong> Net sales excluding tax minus allocated recorded batch cost. Not presented as audited statutory profit.
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655] text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                    <tr>
                      <th className="px-4 py-2.5">Receipt</th>
                      <th className="px-3 py-2.5">Medicine & Batch</th>
                      <th className="px-3 py-2.5 text-right">Net Qty</th>
                      <th className="px-3 py-2.5 text-right">Net Sales (Excl Tax)</th>
                      <th className="px-3 py-2.5 text-right">Allocated Batch Cost</th>
                      <th className="px-4 py-2.5 text-right">Est. Gross Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                    {marginLines.map((line, idx) => (
                      <tr key={`${line.receiptNumber}-${idx}`}>
                        <td className="px-4 py-2.5 font-mono text-xs">{line.receiptNumber}</td>
                        <td className="px-3 py-2.5">
                          <span className="font-medium block">{line.medicineName}</span>
                          <span className="font-mono text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">{line.batchNumber}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{line.netQty}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{formatINR(line.netSalesExclTax, true)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          {line.allocatedCost !== null ? formatINR(line.allocatedCost, true) : 'Unknown'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-success">
                          {line.estMargin !== null ? formatINR(line.estMargin, true) : 'Unknown'}
                        </td>
                      </tr>
                    ))}
                    {marginLines.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                          No committed non-voided sale lines found between {dateFrom} and {dateTo}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Printable Report Modal */}
      {showPrintModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/70 flex items-center justify-center p-4">
          <div className="bg-white text-light-on-surface border border-light-outline-variant rounded-md max-w-2xl w-full p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline font-bold text-lg">{storeConfig.storeName}</h2>
                <p className="text-xs text-light-on-surface-variant">
                  {storeConfig.address} · GSTIN: {storeConfig.gstin} · Generated {formatDateTimeIST(new Date().toISOString())}
                </p>
              </div>
              <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-light-surface-container-low">
                {reportKind} report
              </span>
            </div>
            <div className="text-sm flex flex-col gap-2">
              <p><strong>Period / Snapshot:</strong> {reportKind === 'valuation' ? formatDateShort(APP_REFERENCE_DATE) : `${dateFrom} to ${dateTo}`}</p>
              <p><strong>On-Hand Valuation:</strong> {formatINR(valuationData.totalOnHandVal, true)} (Quarantined/Blocked: {formatINR(valuationData.totalBlockedVal, true)})</p>
              <p><strong>Posted Sales in Range:</strong> {formatINR(filteredSalesForReport.reduce((s, x) => s + x.netTotal, 0), true)} across {filteredSalesForReport.length} receipts</p>
              <p><strong>Posted Purchases in Range:</strong> {formatINR(filteredReceiptsForReport.reduce((s, x) => s + x.invoiceTotal, 0), true)} across {filteredReceiptsForReport.length} supplier invoices</p>
            </div>
            <div className="no-print flex justify-end gap-2 pt-3 border-t border-light-outline-variant">
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="px-4 py-1.5 rounded border border-light-outline-variant text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
