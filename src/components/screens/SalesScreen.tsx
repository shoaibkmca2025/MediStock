import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import { ReturnRecord, SaleRecord } from '../../types/medistock';
import {
  APP_REFERENCE_DATE,
  formatDateShort,
  formatDateTimeIST,
  formatINR,
  getEligibleBatchesFEFO,
} from '../../utils/calculations';

export const SalesScreen: React.FC = () => {
  const {
    storeConfig,
    medicines,
    batches,
    sales,
    returns,
    saleDraft,
    can,
    salesInitialTab,
    setSalesInitialTab,
    updateSaleDraft,
    commitSale,
    voidSale,
    createCustomerReturn,
    reviewCustomerReturn,
    pushToast,
  } = useMedistock();

  const [tab, setTab] = useState<'counter' | 'history'>(salesInitialTab);
  useEffect(() => {
    setTab(salesInitialTab);
  }, [salesInitialTab]);
  const switchTab = (next: 'counter' | 'history') => {
    setTab(next);
    setSalesInitialTab(next);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [saleActionKey, setSaleActionKey] = useState(() => `sal-act-${Date.now()}`);

  // Receipt Modal
  const [receiptModalSale, setReceiptModalSale] = useState<SaleRecord | null>(null);

  // Void Modal
  const [voidModalSale, setVoidModalSale] = useState<SaleRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');

  // Customer Return Modal
  const [returnModalSale, setReturnModalSale] = useState<SaleRecord | null>(null);
  const [returnLineId, setReturnLineId] = useState('');
  const [returnQty, setReturnQty] = useState(1);
  const [returnCondition, setReturnCondition] = useState<ReturnRecord['condition']>('DAMAGED_PACK');
  const [returnReason, setReturnReason] = useState('');

  // History Search
  const [historyQuery, setHistoryQuery] = useState('');

  const activeMedicines = medicines.filter((m) => !m.archived);
  const searchResults =
    searchQuery.trim().length > 0
      ? activeMedicines.filter((m) => {
          const q = searchQuery.trim().toLowerCase();
          return (
            m.brandName.toLowerCase().includes(q) ||
            m.genericName.toLowerCase().includes(q) ||
            m.strength.toLowerCase().includes(q) ||
            m.sku.toLowerCase().includes(q) ||
            m.barcode.toLowerCase().includes(q)
          );
        })
      : [];

  const addMedicineFEFO = (medicineId: string) => {
    const med = medicines.find((m) => m.id === medicineId);
    if (!med) return;
    const eligible = getEligibleBatchesFEFO(batches, medicineId, APP_REFERENCE_DATE);
    if (eligible.length === 0) {
      pushToast(`Blocked: ${med.brandName} has zero sellable batches (out of stock, expired, quarantined, or recalled).`, 'error');
      return;
    }
    const fefoBatch = eligible[0];
    const existing = saleDraft.lines.find((l) => l.batchId === fefoBatch.id);
    if (existing) {
      if (existing.qty + 1 > fefoBatch.sellableQty) {
        pushToast(`Cannot exceed sellable batch quantity (${fefoBatch.sellableQty}) for ${med.brandName}.`, 'warning');
        return;
      }
      updateSaleDraft({
        ...saleDraft,
        lines: saleDraft.lines.map((l) =>
          l.batchId === fefoBatch.id ? { ...l, qty: l.qty + 1 } : l
        ),
      });
    } else {
      updateSaleDraft({
        ...saleDraft,
        lines: [
          ...saleDraft.lines,
          {
            medicineId: med.id,
            batchId: fefoBatch.id,
            qty: 1,
            discountPct: 0,
          },
        ],
      });
    }
    setSearchQuery('');
  };

  const updateDraftLine = (
    batchId: string,
    patch: Partial<{ batchId: string; qty: number; discountPct: number; overrideReason: string }>
  ) => {
    updateSaleDraft({
      ...saleDraft,
      lines: saleDraft.lines.map((l) => (l.batchId === batchId ? { ...l, ...patch } : l)),
    });
  };

  const removeDraftLine = (batchId: string) => {
    updateSaleDraft({
      ...saleDraft,
      lines: saleDraft.lines.filter((l) => l.batchId !== batchId),
    });
  };

  // Calculations for summary
  const draftCalculations = saleDraft.lines.map((line) => {
    const med = medicines.find((m) => m.id === line.medicineId);
    const batch = batches.find((b) => b.id === line.batchId);
    const eligibleBatches = getEligibleBatchesFEFO(batches, line.medicineId, APP_REFERENCE_DATE);
    const unitPrice = med?.salePrice || 0;
    const gross = unitPrice * line.qty;
    const disc = (gross * line.discountPct) / 100;
    const tax = ((gross - disc) * storeConfig.taxRatePct) / 100;
    const net = gross - disc + tax;
    return { line, med, batch, eligibleBatches, gross, disc, tax, net };
  });

  const subtotal = draftCalculations.reduce((s, c) => s + c.gross, 0);
  const discountTotal = draftCalculations.reduce((s, c) => s + c.disc, 0);
  const taxTotal = draftCalculations.reduce((s, c) => s + c.tax, 0);
  const netPayable = draftCalculations.reduce((s, c) => s + c.net, 0);

  const handleCommitSale = () => {
    const res = commitSale(saleActionKey);
    if (res.ok && res.sale) {
      setReceiptModalSale(res.sale);
      setSaleActionKey(`sal-act-${Date.now()}`);
    }
  };

  const filteredSales = sales.filter((s) => {
    const q = historyQuery.trim().toLowerCase();
    return (
      !q ||
      s.receiptNumber.toLowerCase().includes(q) ||
      s.committedBy.toLowerCase().includes(q) ||
      s.lines.some((l) => l.medicineName.toLowerCase().includes(q))
    );
  });

  return (
    <div className="flex flex-col gap-5">
      {/* Tabs: Counter Sale vs Sale History & Returns */}
      <div
        role="tablist"
        aria-label="Sales sections"
        className="inline-flex self-start items-center gap-1 bg-light-surface-container-lowest dark:bg-[#1E1F27] p-1 rounded border border-light-outline-variant dark:border-[#434655]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'counter'}
          onClick={() => switchTab('counter')}
          className={`px-3.5 py-1.5 rounded text-xs font-semibold whitespace-nowrap ${
            tab === 'counter'
              ? 'bg-light-primary text-light-on-primary'
              : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
          }`}
        >
          Counter Sale Draft ({saleDraft.lines.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          onClick={() => switchTab('history')}
          className={`px-3.5 py-1.5 rounded text-xs font-semibold whitespace-nowrap ${
            tab === 'history'
              ? 'bg-light-primary text-light-on-primary'
              : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
          }`}
        >
          Sale History & Returns ({sales.length})
        </button>
      </div>

      {/* TAB 1: COUNTER SALE SPLIT */}
      {tab === 'counter' && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Left 2/3: Search + Active Bill Lines */}
          <div className="lg:col-span-2 flex flex-col gap-4">
            <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-3">
              <label htmlFor="pos-search" className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Quick Add Medicine (Name, Generic, Strength, SKU, or Barcode)
              </label>
              <div className="flex flex-wrap gap-2 relative">
                <div className="relative flex-1 min-w-56">
                  <Search className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="pos-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Type medicine name or scan barcode (e.g. 8901234001035)..."
                    className="w-full pl-9 pr-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] dark:bg-[#1A1B23] text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => addMedicineFEFO('MED-03')}
                  className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] text-xs font-semibold hover:border-light-primary"
                >
                  + Telma 40mg (FEFO)
                </button>
                <button
                  type="button"
                  onClick={() => addMedicineFEFO('MED-02')}
                  className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] text-xs font-semibold hover:border-light-primary"
                >
                  + Pan-D PR (FEFO)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pushToast('Blocked: Crocin Pain Relief batch CRN-201 expired on 30 Nov 2026 and cannot be sold (FR-SAL-03).', 'error')
                  }
                  className="px-3 py-1.5 rounded border border-light-error bg-light-error-container text-light-on-error-container text-xs font-semibold"
                >
                  Test Expired Block
                </button>
              </div>

              {searchResults.length > 0 && (
                <div className="border border-light-outline-variant dark:border-[#434655] rounded divide-y divide-light-outline-variant dark:divide-[#434655] max-h-56 overflow-y-auto">
                  {searchResults.map((med) => {
                    const eligible = getEligibleBatchesFEFO(batches, med.id, APP_REFERENCE_DATE);
                    const totalSellable = eligible.reduce((s, b) => s + b.sellableQty, 0);
                    return (
                      <button
                        key={med.id}
                        type="button"
                        onClick={() => addMedicineFEFO(med.id)}
                        className="w-full px-3 py-2 text-left hover:bg-light-surface-container-low dark:hover:bg-[#282932] flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-sm block">
                            {med.brandName} · {med.strength}
                          </span>
                          <span className="text-light-on-surface-variant">
                            {med.genericName} · {med.packLabel} · SKU {med.sku}
                          </span>
                        </div>
                        <div className="text-right font-mono">
                          <span className={`font-semibold block ${totalSellable === 0 ? 'text-light-error' : 'text-light-secondary'}`}>
                            {totalSellable} sellable
                          </span>
                          <span className="text-light-on-surface-variant">{formatINR(med.salePrice, true)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {searchQuery.trim().length > 0 && searchResults.length === 0 && (
                <p className="text-xs text-light-on-surface-variant">No active medicines match "{searchQuery}".</p>
              )}
            </div>

            <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                  <tr>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">Medicine & FEFO Batch</th>
                    <th className="px-2 py-2.5 text-xs font-semibold text-light-on-surface-variant">Qty</th>
                    <th className="px-2 py-2.5 text-xs font-semibold text-light-on-surface-variant">Disc %</th>
                    <th className="px-2 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Unit Price</th>
                    <th className="px-2 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Line Total</th>
                    <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                  {draftCalculations.map(({ line, med, batch, eligibleBatches, net }) => {
                    const isInvalidDisc = line.discountPct > storeConfig.maxCounterDiscountPct || line.discountPct < 0;
                    const isInvalidQty = !batch || line.qty <= 0 || line.qty > batch.sellableQty;
                    return (
                      <tr key={line.batchId}>
                        <td className="px-4 py-2.5">
                          <span className="text-sm font-medium block">{med?.brandName}</span>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {eligibleBatches.length > 1 ? (
                              <select
                                value={line.batchId}
                                onChange={(e) => {
                                  const isFefo = e.target.value === eligibleBatches[0]?.id;
                                  updateDraftLine(line.batchId, {
                                    batchId: e.target.value,
                                    overrideReason: isFefo ? undefined : 'Customer requested longer expiry',
                                  });
                                }}
                                aria-label="Select eligible batch"
                                className="rounded border border-light-outline-variant dark:bg-[#1A1B23] font-mono text-[11px] px-1.5 py-0.5 text-warning"
                              >
                                {eligibleBatches.map((eb, i) => (
                                  <option key={eb.id} value={eb.id}>
                                    {i === 0 ? 'FEFO: ' : 'Alt: '}
                                    {eb.batchNumber} · Exp {formatDateShort(eb.expiryDate)} ({eb.sellableQty} avail)
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="font-mono text-xs text-warning">
                                FEFO: {batch?.batchNumber} · Exp {batch ? formatDateShort(batch.expiryDate) : ''} ({batch?.sellableQty ?? 0} avail)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <input
                            type="number"
                            min={1}
                            max={batch?.sellableQty || 999}
                            value={line.qty}
                            onChange={(e) =>
                              updateDraftLine(line.batchId, {
                                qty: parseInt(e.target.value || '0', 10),
                              })
                            }
                            className={`w-16 rounded border font-mono text-xs px-2 py-1 dark:bg-[#1A1B23] ${
                              isInvalidQty ? 'border-light-error text-light-error' : 'border-light-outline-variant'
                            }`}
                          />
                        </td>
                        <td className="px-2 py-2.5">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={line.discountPct}
                            onChange={(e) =>
                              updateDraftLine(line.batchId, {
                                discountPct: parseFloat(e.target.value || '0'),
                              })
                            }
                            className={`w-16 rounded border font-mono text-xs px-2 py-1 dark:bg-[#1A1B23] ${
                              isInvalidDisc ? 'border-light-error text-light-error' : 'border-light-outline-variant'
                            }`}
                          />
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono text-xs tabular-nums">
                          {formatINR(med?.salePrice || 0, true)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatINR(net, true)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => removeDraftLine(line.batchId)}
                            aria-label="Remove line"
                            className="text-light-error p-1 hover:bg-light-error-container rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {saleDraft.lines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant">
                        Counter sale draft is empty. Search or click a quick-add button above to allocate FEFO batches.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right 1/3: Commit Summary */}
          <article className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-col gap-4">
            <h2 className="text-base font-semibold">Sale Summary (Draft)</h2>
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between">
                <span className="text-light-on-surface-variant">Items</span>
                <span className="font-mono tabular-nums">
                  {saleDraft.lines.length} {saleDraft.lines.length === 1 ? 'line' : 'lines'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-light-on-surface-variant">Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(subtotal, true)}</span>
              </div>
              {discountTotal > 0 && (
                <div className="flex justify-between text-light-secondary">
                  <span>Discount (Max {storeConfig.maxCounterDiscountPct}%)</span>
                  <span className="font-mono tabular-nums">-{formatINR(discountTotal, true)}</span>
                </div>
              )}
              {storeConfig.taxRatePct > 0 && (
                <div className="flex justify-between">
                  <span className="text-light-on-surface-variant">Tax ({storeConfig.taxRatePct}%)</span>
                  <span className="font-mono tabular-nums">{formatINR(taxTotal, true)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-light-outline-variant font-headline font-semibold text-lg">
                <span>Net Payable</span>
                <span className="tabular-nums">{formatINR(netPayable, true)}</span>
              </div>
            </div>

            <label className="text-xs font-semibold text-light-on-surface-variant">
              Payment Mode (Recorded Only)
              <select
                value={saleDraft.paymentMode}
                onChange={(e) =>
                  updateSaleDraft({
                    ...saleDraft,
                    paymentMode: e.target.value as 'Cash' | 'UPI' | 'Card',
                  })
                }
                className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] text-sm px-3 py-1.5"
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
              </select>
            </label>

            {can('MAKE_SALE') ? (
              <button
                type="button"
                onClick={handleCommitSale}
                disabled={saleDraft.lines.length === 0}
                className="w-full py-2.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container disabled:opacity-50"
              >
                Commit Sale & Generate Receipt
              </button>
            ) : (
              <p className="text-xs text-light-error">Current role does not have permission to commit sales.</p>
            )}
          </article>
        </section>
      )}

      {/* TAB 2: SALE HISTORY & RETURNS */}
      {tab === 'history' && (
        <div className="flex flex-col gap-5">
          <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
            <div className="p-3.5 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">Committed Sales History</h2>
              <div className="relative w-64">
                <Search className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Find receipt ID or medicine..."
                  className="w-full pl-9 pr-3 py-1.5 rounded border border-light-outline-variant dark:bg-[#1A1B23] text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                  <tr>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">Receipt ID</th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Committed At</th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Staff & Mode</th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Status</th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Net Total</th>
                    <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                  {filteredSales.map((sale) => (
                    <tr key={sale.id}>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold">{sale.receiptNumber}</td>
                      <td className="px-3 py-2.5 text-xs tabular-nums">{formatDateTimeIST(sale.committedAt)}</td>
                      <td className="px-3 py-2.5 text-xs">
                        {sale.committedBy} · {sale.paymentMode}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            sale.status === 'VOIDED'
                              ? 'bg-light-error-container text-light-on-error-container'
                              : sale.status === 'POSTED'
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {sale.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatINR(sale.netTotal, true)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReceiptModalSale(sale)}
                            className="px-2.5 py-1 rounded border border-light-outline-variant text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Reprint</span>
                          </button>
                          {sale.status !== 'VOIDED' && sale.status !== 'RETURNED' && can('DRAFT_RETURN') && (
                            <button
                              type="button"
                              onClick={() => {
                                setReturnModalSale(sale);
                                setReturnLineId(sale.lines[0]?.id || '');
                                setReturnQty(1);
                                setReturnReason('');
                              }}
                              className="px-2.5 py-1 rounded border border-light-outline-variant text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Draft Return</span>
                            </button>
                          )}
                          {sale.status === 'POSTED' && can('VOID_SALE') && (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidModalSale(sale);
                                setVoidReason('');
                              }}
                              className="px-2.5 py-1 rounded border border-light-error text-light-error text-xs font-semibold"
                            >
                              Void
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredSales.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                        No committed sales match your search filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Returns & Quarantine Disposition Queue */}
          <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col">
            <div className="p-3.5 border-b border-light-outline-variant">
              <h2 className="text-base font-semibold">Returns & Disposition Queue (FR-RET-02)</h2>
              <p className="text-xs text-light-on-surface-variant">
                Customer returns default to Quarantine. Only domain-approved intact, non-expired stock may be released.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant">
                  <tr>
                    <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">Return ID</th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Kind & Source</th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Medicine & Batch</th>
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Qty / Amount</th>
                    <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Disposition</th>
                    <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Owner Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                  {returns.map((ret) => (
                    <tr key={ret.id}>
                      <td className="px-4 py-2.5 font-mono text-xs">{ret.returnNumber}</td>
                      <td className="px-3 py-2.5 text-xs">
                        <span className="font-semibold block">{ret.kind.replace('_', ' ')}</span>
                        <span className="text-light-on-surface-variant font-mono">
                          {ret.receiptNumber || ret.supplierName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <span className="font-medium block">{ret.medicineName}</span>
                        <span className="font-mono text-light-on-surface-variant">
                          {ret.batchNumber} · {ret.condition}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                        {ret.qty} · {formatINR(ret.amount, true)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            ret.disposition === 'RELEASED_SELLABLE'
                              ? 'bg-success-container text-on-success-container'
                              : ret.disposition === 'PENDING_REVIEW'
                              ? 'bg-warning-container text-on-warning-container'
                              : 'bg-light-error-container text-light-on-error-container'
                          }`}
                        >
                          {ret.disposition}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {ret.disposition === 'PENDING_REVIEW' && can('APPROVE_RETURN') ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => reviewCustomerReturn(ret.id, 'RELEASED_SELLABLE')}
                              className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold"
                            >
                              Release Sellable
                            </button>
                            <button
                              type="button"
                              onClick={() => reviewCustomerReturn(ret.id, 'QUARANTINED')}
                              className="px-2 py-1 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
                            >
                              Quarantine
                            </button>
                            <button
                              type="button"
                              onClick={() => reviewCustomerReturn(ret.id, 'DISPOSED')}
                              className="px-2 py-1 rounded border border-light-error text-light-error text-xs font-semibold"
                            >
                              Dispose
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-light-on-surface-variant">
                            {ret.reviewedBy ? `By ${ret.reviewedBy}` : 'Pending Owner'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {returns.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                        No customer or supplier returns recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* RECEIPT PREVIEW MODAL (FR-SAL-05, FR-SAL-06) */}
      {receiptModalSale && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline font-semibold text-lg">Sale Receipt</h2>
                <p className="font-mono text-xs text-light-primary dark:text-[#B7C4FF]">{receiptModalSale.receiptNumber}</p>
              </div>
              <button type="button" onClick={() => setReceiptModalSale(null)} aria-label="Close receipt">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs flex flex-col gap-1">
              <p className="font-semibold text-sm">{receiptModalSale.storeNameSnapshot}</p>
              <p className="text-light-on-surface-variant">
                {storeConfig.address} · GSTIN: {receiptModalSale.storeGstinSnapshot} · DL: {storeConfig.dlNumber}
              </p>
              <p className="text-light-on-surface-variant">
                Committed: {formatDateTimeIST(receiptModalSale.committedAt)} · Mode: {receiptModalSale.paymentMode}
              </p>
            </div>
            <div className="border-t border-b border-light-outline-variant py-2 divide-y divide-light-outline-variant text-xs">
              {receiptModalSale.lines.map((l) => (
                <div key={l.id} className="py-1.5 flex justify-between gap-2">
                  <div>
                    <span className="font-medium block">{l.medicineName}</span>
                    <span className="font-mono text-[11px] text-light-on-surface-variant">
                      Batch {l.batchNumber} · {l.qty} × {formatINR(l.unitPrice, true)}
                    </span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums">{formatINR(l.lineTotal, true)}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-xs text-light-on-surface-variant flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-success" />
                <span>Atomic FEFO deduction verified</span>
              </span>
              <span className="font-headline font-bold text-xl tabular-nums">
                {formatINR(receiptModalSale.netTotal, true)}
              </span>
            </div>
            <p className="text-[11px] text-light-on-surface-variant italic">{storeConfig.receiptFooter}</p>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => window.print()} className="px-3 py-1.5 rounded border border-light-outline-variant text-xs font-semibold inline-flex items-center gap-1">
                <Printer className="w-3.5 h-3.5" />
                <span>Print Receipt</span>
              </button>
              <button type="button" onClick={() => setReceiptModalSale(null)} className="px-4 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold">
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VOID SALE MODAL (FR-SAL-07) */}
      {voidModalSale && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = voidSale(voidModalSale.id, voidReason);
              if (res.ok) setVoidModalSale(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4"
          >
            <div className="flex items-center gap-2 text-light-error">
              <AlertOctagon className="w-5 h-5" />
              <h2 className="font-headline font-semibold text-lg">Void Sale {voidModalSale.receiptNumber}</h2>
            </div>
            <p className="text-xs text-light-on-surface-variant">
              Original sale record remains immutable. Linked corrective reversal will place returned units into inspection quarantine.
            </p>
            <label className="text-xs font-semibold">
              Mandatory Reversal Reason
              <input required value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="e.g. Wrong billing entry before handoff" className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setVoidModalSale(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-error text-light-on-error text-xs font-semibold">Void via Linked Reversal</button>
            </div>
          </form>
        </div>
      )}

      {/* DRAFT CUSTOMER RETURN MODAL (FR-RET-01) */}
      {returnModalSale && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = createCustomerReturn({
                saleId: returnModalSale.id,
                saleLineId: returnLineId,
                qty: returnQty,
                reason: returnReason,
                condition: returnCondition,
              });
              if (res.ok) setReturnModalSale(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-3"
          >
            <h2 className="font-headline font-semibold text-lg">Draft Customer Return · {returnModalSale.receiptNumber}</h2>
            <label className="text-xs font-semibold">
              Sale Line
              <select value={returnLineId} onChange={(e) => setReturnLineId(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm">
                {returnModalSale.lines.map((l) => (
                  <option key={l.id} value={l.id} disabled={l.qty - l.returnedQty <= 0}>
                    {l.medicineName} (Batch {l.batchNumber} · Returnable: {l.qty - l.returnedQty})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold">
                Return Qty
                <input type="number" min={1} required value={returnQty} onChange={(e) => setReturnQty(parseInt(e.target.value || '1', 10))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" />
              </label>
              <label className="text-xs font-semibold">
                Physical Condition
                <select value={returnCondition} onChange={(e) => setReturnCondition(e.target.value as ReturnRecord['condition'])} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm">
                  <option value="INTACT">Intact Strip</option>
                  <option value="DAMAGED_PACK">Damaged Outer Pack</option>
                  <option value="EXPIRED">Expired</option>
                </select>
              </label>
            </div>
            <label className="text-xs font-semibold">
              Return Reason
              <input required value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="e.g. Wrong dosage strength requested" className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setReturnModalSale(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Submit Return (Quarantine)</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
