import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  CreditCard,
  Eye,
  Plus,
  Printer,
  RotateCcw,
  Truck,
  X,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import { PurchaseOrder, PurchaseReceiptLine, Supplier } from '../../types/medistock';
import {
  APP_REFERENCE_DATE,
  downloadCSV,
  formatDateShort,
  formatDateTimeIST,
  formatINR,
} from '../../utils/calculations';

interface ReceiveRowState {
  medicineId: string;
  orderedQty: number;
  remainingQty: number;
  batchNumber: string;
  expiryLabel: string;
  acceptedQty: number;
  quarantinedQty: number;
  rejectedQty: number;
  unitCost: number;
  discountPct: number;
  taxPct: number;
}

const RECEIVE_DRAFTS_KEY = 'medistock_receive_drafts_v1';

interface SavedReceiveDraft {
  supplierInvoiceRef: string;
  directSupplierId?: string;
  rows: ReceiveRowState[];
}

function loadReceiveDrafts(): Record<string, SavedReceiveDraft> {
  try {
    const raw = localStorage.getItem(RECEIVE_DRAFTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveReceiveDrafts(drafts: Record<string, SavedReceiveDraft>): void {
  try {
    localStorage.setItem(RECEIVE_DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    // Ignore storage quota errors
  }
}

export const PurchasesScreen: React.FC = () => {
  const {
    medicines,
    batches,
    suppliers,
    purchaseOrders,
    receipts,
    supplierPayments,
    can,
    purchasesInitialTab,
    setPurchasesInitialTab,
    selectedPoIdForReceiving,
    setSelectedPoIdForReceiving,
    createDraftPO,
    markPOSent,
    cancelPORemainder,
    commitPurchaseReceipt,
    addSupplier,
    toggleSupplierActive,
    recordSupplierPayment,
    createSupplierReturn,
    pushToast,
  } = useMedistock();

  const [tab, setTab] = useState<'receive' | 'orders' | 'suppliers'>(purchasesInitialTab);

  useEffect(() => {
    setTab(purchasesInitialTab);
  }, [purchasesInitialTab]);

  // Receiving form state
  const [selectedPoId, setSelectedPoId] = useState<string>(selectedPoIdForReceiving || 'PO-219');
  const [directSupplierId, setDirectSupplierId] = useState<string>(suppliers[0]?.id || 'SUP-01');
  const [supplierInvoiceRef, setSupplierInvoiceRef] = useState('MHV-2026-88412');
  const [receiveActionKey, setReceiveActionKey] = useState(() => `rec-act-${Date.now()}`);
  const [receiveRows, setReceiveRows] = useState<ReceiveRowState[]>([]);

  useEffect(() => {
    if (selectedPoIdForReceiving) {
      setSelectedPoId(selectedPoIdForReceiving);
    }
  }, [selectedPoIdForReceiving]);

  useEffect(() => {
    const saved = loadReceiveDrafts()[selectedPoId];
    if (saved && saved.rows.length > 0) {
      setReceiveRows(saved.rows);
      setSupplierInvoiceRef(saved.supplierInvoiceRef);
      if (selectedPoId === 'DIRECT' && saved.directSupplierId) {
        setDirectSupplierId(saved.directSupplierId);
      }
      return;
    }

    if (selectedPoId === 'DIRECT') {
      const firstMed = medicines.find((m) => !m.archived);
      setReceiveRows(
        firstMed
          ? [
              {
                medicineId: firstMed.id,
                orderedQty: 0,
                remainingQty: 0,
                batchNumber: `DIR-${Date.now().toString().slice(-4)}`,
                expiryLabel: '10/2028',
                acceptedQty: 20,
                quarantinedQty: 0,
                rejectedQty: 0,
                unitCost: Number((firstMed.salePrice * 0.75).toFixed(2)),
                discountPct: 0,
                taxPct: 0,
              },
            ]
          : []
      );
      return;
    }

    const po = purchaseOrders.find((p) => p.id === selectedPoId);
    if (po) {
      setDirectSupplierId(po.supplierId);
      setReceiveRows(
        po.lines.map((line, idx) => {
          const rem = Math.max(0, line.orderedQty - line.receivedQty);
          const isShelcal = line.medicineId === 'MED-06' && po.id === 'PO-219';
          return {
            medicineId: line.medicineId,
            orderedQty: line.orderedQty,
            remainingQty: rem,
            batchNumber:
              po.id === 'PO-219' && idx === 0
                ? 'DL-9941A'
                : po.id === 'PO-219' && idx === 1
                ? 'SHL-4410'
                : `BTH-${Date.now().toString().slice(-4)}`,
            expiryLabel: idx === 0 ? '10/2028' : '06/2028',
            acceptedQty: isShelcal ? Math.max(0, rem - 2) : rem,
            quarantinedQty: isShelcal ? 2 : 0,
            rejectedQty: 0,
            unitCost: line.unitCostEstimate,
            discountPct: 0,
            taxPct: 0,
          };
        })
      );
    }
  }, [selectedPoId, purchaseOrders, medicines]);

  // Modals
  const [newPoOpen, setNewPoOpen] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState(suppliers.find((s) => s.active)?.id || '');
  const [poExpectedDate, setPoExpectedDate] = useState('2026-12-06');
  const [poLineMedId, setPoLineMedId] = useState(medicines[0]?.id || '');
  const [poLineQty, setPoLineQty] = useState(30);
  const [poDraftLines, setPoDraftLines] = useState<Array<{ medicineId: string; orderedQty: number; unitCostEstimate: number }>>([]);
  const [poNotes, setPoNotes] = useState('');

  const [printPo, setPrintPo] = useState<PurchaseOrder | null>(null);

  const [addSupOpen, setAddSupOpen] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', contactName: '', phone: '', email: '', gstin: '', city: 'Pune' });

  const [paymentModalSup, setPaymentModalSup] = useState<Supplier | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payRef, setPayRef] = useState('');
  const [payType, setPayType] = useState<'PAYMENT' | 'CREDIT_ADJUSTMENT'>('PAYMENT');
  const [payNotes, setPayNotes] = useState('');

  const [supHistorySup, setSupHistorySup] = useState<Supplier | null>(null);

  const [supReturnModalSup, setSupReturnModalSup] = useState<Supplier | null>(null);
  const [supReturnBatchId, setSupReturnBatchId] = useState(batches.find((b) => b.onHandQty > 0)?.id || '');
  const [supReturnQty, setSupReturnQty] = useState(1);
  const [supReturnReason, setSupReturnReason] = useState('Near-expiry / damaged wholesaler credit return');

  const switchTab = (next: typeof tab) => {
    setTab(next);
    setPurchasesInitialTab(next);
  };

  const computeRowTotal = (r: ReceiveRowState) => {
    const gross = r.acceptedQty * r.unitCost;
    const afterDisc = gross * (1 - r.discountPct / 100);
    const afterTax = afterDisc * (1 + r.taxPct / 100);
    return Number(afterTax.toFixed(2));
  };

  const invoiceTotal = Number(receiveRows.reduce((sum, r) => sum + computeRowTotal(r), 0).toFixed(2));
  const totalDamagedUnits = receiveRows.reduce((sum, r) => sum + r.quarantinedQty, 0);

  const handleCommitReceipt = () => {
    const lines: PurchaseReceiptLine[] = receiveRows.map((r) => ({
      medicineId: r.medicineId,
      batchNumber: r.batchNumber,
      expiryDate: r.expiryLabel,
      expiryLabel: r.expiryLabel,
      acceptedQty: r.acceptedQty,
      quarantinedQty: r.quarantinedQty,
      rejectedQty: r.rejectedQty,
      unitCost: r.unitCost,
      discountPct: r.discountPct,
      taxPct: r.taxPct,
      lineTotal: computeRowTotal(r),
    }));

    const res = commitPurchaseReceipt({
      poId: selectedPoId === 'DIRECT' ? undefined : selectedPoId,
      supplierId: directSupplierId,
      supplierInvoiceRef,
      actionKey: receiveActionKey,
      lines,
    });

    if (res.ok) {
      const drafts = loadReceiveDrafts();
      delete drafts[selectedPoId];
      saveReceiveDrafts(drafts);
      setReceiveActionKey(`rec-act-${Date.now()}`);
      setSupplierInvoiceRef(`INV-2026-${Math.floor(10000 + Math.random() * 89999)}`);
    }
  };

  const handleSaveReceiveDraft = () => {
    const drafts = loadReceiveDrafts();
    drafts[selectedPoId] = {
      supplierInvoiceRef,
      directSupplierId: selectedPoId === 'DIRECT' ? directSupplierId : undefined,
      rows: receiveRows,
    };
    saveReceiveDrafts(drafts);
    pushToast('Draft receipt saved locally. No stock effect until committed.');
  };

  const openPoList = purchaseOrders.filter((p) => p.status === 'DRAFT' || p.status === 'SENT' || p.status === 'PARTIAL');

  const handleExportPoCSV = (po: PurchaseOrder) => {
    downloadCSV(
      `${po.poNumber}.csv`,
      ['PO Number', 'Supplier', 'Medicine', 'Pack', 'Ordered Qty', 'Received Qty', 'Remaining'],
      po.lines.map((l) => {
        const med = medicines.find((m) => m.id === l.medicineId);
        return [
          po.poNumber,
          po.supplierName,
          med?.brandName || l.medicineId,
          med?.packLabel || 'Strip',
          l.orderedQty,
          l.receivedQty,
          Math.max(0, l.orderedQty - l.receivedQty),
        ];
      })
    );
    pushToast(`Purchase Order ${po.poNumber} exported for external wholesaler handoff.`);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-view Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Purchase sections"
          className="inline-flex flex-wrap items-center gap-1 bg-light-surface-container-lowest dark:bg-[#1E1F27] p-1 rounded border border-light-outline-variant dark:border-[#434655]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'receive'}
            onClick={() => switchTab('receive')}
            className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap ${
              tab === 'receive'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
            }`}
          >
            Receive Delivery {selectedPoId !== 'DIRECT' ? `(${selectedPoId})` : '(Direct)'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'orders'}
            onClick={() => switchTab('orders')}
            className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap ${
              tab === 'orders'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
            }`}
          >
            Purchase Orders ({openPoList.length} open)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'suppliers'}
            onClick={() => switchTab('suppliers')}
            className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap ${
              tab === 'suppliers'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
            }`}
          >
            Suppliers ({suppliers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {can('EDIT_PO') && (
            <button
              type="button"
              onClick={() => {
                setPoDraftLines([]);
                setNewPoOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Draft PO</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const target = purchaseOrders.find((p) => p.id === selectedPoId) || purchaseOrders[0];
              if (target) setPrintPo(target);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1E1F27] text-xs font-semibold hover:bg-light-surface-container-low"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Export PO</span>
          </button>
        </div>
      </div>

      {/* PANEL 1: ATOMIC DELIVERY RECEIVING */}
      {tab === 'receive' && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md flex flex-col gap-4 p-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-4 border-b border-light-outline-variant dark:border-[#434655]">
            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Linked Purchase Order / Mode
              <select
                value={selectedPoId}
                onChange={(e) => {
                  setSelectedPoId(e.target.value);
                  setSelectedPoIdForReceiving(e.target.value);
                }}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] text-sm px-3 py-1.5 font-mono"
              >
                {openPoList.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.poNumber} ({po.status}) · {po.supplierName}
                  </option>
                ))}
                <option value="DIRECT">Direct Supplier Invoice (No PO)</option>
              </select>
            </label>

            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Wholesaler
              <select
                value={directSupplierId}
                disabled={selectedPoId !== 'DIRECT'}
                onChange={(e) => setDirectSupplierId(e.target.value)}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] text-sm px-3 py-1.5 disabled:opacity-80"
              >
                {suppliers.filter((s) => s.active).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
              Supplier Invoice Ref (Duplicate-checked)
              <input
                type="text"
                value={supplierInvoiceRef}
                onChange={(e) => setSupplierInvoiceRef(e.target.value)}
                className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] dark:bg-[#1A1B23] text-sm font-mono px-3 py-1.5"
              />
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                <tr>
                  <th className="px-3 py-2 text-xs font-semibold text-light-on-surface-variant">Medicine</th>
                  <th className="px-2 py-2 text-xs font-semibold text-light-on-surface-variant">Remaining</th>
                  <th className="px-2 py-2 text-xs font-semibold text-light-on-surface-variant">Batch</th>
                  <th className="px-2 py-2 text-xs font-semibold text-light-on-surface-variant">Expiry</th>
                  <th className="px-2 py-2 text-xs font-semibold text-light-on-surface-variant">Accepted</th>
                  <th className="px-2 py-2 text-xs font-semibold text-light-on-surface-variant">Damaged (Quarantine)</th>
                  <th className="px-2 py-2 text-xs font-semibold text-light-on-surface-variant">Rejected</th>
                  <th className="px-2 py-2 text-right text-xs font-semibold text-light-on-surface-variant">Unit Cost</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-light-on-surface-variant">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                {receiveRows.map((row, idx) => {
                  const med = medicines.find((m) => m.id === row.medicineId);
                  return (
                    <tr key={`${row.medicineId}-${idx}`}>
                      <td className="px-3 py-2.5 text-sm font-medium">
                        {selectedPoId === 'DIRECT' ? (
                          <div className="flex items-center gap-1.5">
                            <select
                              value={row.medicineId}
                              onChange={(e) => {
                                const nextMed = medicines.find((m) => m.id === e.target.value);
                                setReceiveRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          medicineId: e.target.value,
                                          unitCost: nextMed ? Number((nextMed.salePrice * 0.75).toFixed(2)) : r.unitCost,
                                        }
                                      : r
                                  )
                                );
                              }}
                              className="rounded border border-light-outline-variant dark:bg-[#1A1B23] text-xs px-2 py-1"
                            >
                              {medicines.filter((m) => !m.archived).map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.brandName} ({m.strength})
                                </option>
                              ))}
                            </select>
                            {receiveRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setReceiveRows((prev) => prev.filter((_, i) => i !== idx))}
                                aria-label="Remove invoice line"
                                className="p-1 rounded text-light-error hover:bg-light-error-container"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          med?.brandName
                        )}
                      </td>
                      <td className="px-2 py-2.5 font-mono text-xs text-light-on-surface-variant tabular-nums">
                        {selectedPoId === 'DIRECT' ? 'Direct' : `${row.remainingQty} strips`}
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="text"
                          value={row.batchNumber}
                          onChange={(e) =>
                            setReceiveRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, batchNumber: e.target.value } : r))
                            )
                          }
                          className="w-28 rounded border border-light-outline-variant dark:bg-[#1A1B23] font-mono text-xs px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="text"
                          value={row.expiryLabel}
                          onChange={(e) =>
                            setReceiveRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, expiryLabel: e.target.value } : r))
                            )
                          }
                          placeholder="MM/YYYY"
                          className="w-24 rounded border border-light-outline-variant dark:bg-[#1A1B23] font-mono text-xs px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          value={row.acceptedQty}
                          onChange={(e) =>
                            setReceiveRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, acceptedQty: Math.max(0, parseInt(e.target.value || '0', 10)) } : r
                              )
                            )
                          }
                          className="w-20 rounded border border-light-outline-variant dark:bg-[#1A1B23] font-mono text-xs px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          value={row.quarantinedQty}
                          onChange={(e) =>
                            setReceiveRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, quarantinedQty: Math.max(0, parseInt(e.target.value || '0', 10)) } : r
                              )
                            )
                          }
                          className={`w-20 rounded border font-mono text-xs px-2 py-1 dark:bg-[#1A1B23] ${
                            row.quarantinedQty > 0 ? 'border-light-error text-light-error' : 'border-light-outline-variant'
                          }`}
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          value={row.rejectedQty}
                          onChange={(e) =>
                            setReceiveRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, rejectedQty: Math.max(0, parseInt(e.target.value || '0', 10)) } : r
                              )
                            )
                          }
                          className="w-20 rounded border border-light-outline-variant dark:bg-[#1A1B23] font-mono text-xs px-2 py-1"
                        />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={row.unitCost}
                          onChange={(e) =>
                            setReceiveRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, unitCost: Math.max(0, parseFloat(e.target.value || '0')) } : r
                              )
                            )
                          }
                          className="w-24 rounded border border-light-outline-variant dark:bg-[#1A1B23] font-mono text-xs px-2 py-1 text-right"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatINR(computeRowTotal(row), true)}
                      </td>
                    </tr>
                  );
                })}
                {receiveRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-6 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                      Select an open Purchase Order or Direct Supplier Invoice to add delivery lines.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {selectedPoId === 'DIRECT' && (
            <button
              type="button"
              onClick={() => {
                const med = medicines.find((m) => !m.archived);
                if (!med) return;
                setReceiveRows((prev) => [
                  ...prev,
                  {
                    medicineId: med.id,
                    orderedQty: 0,
                    remainingQty: 0,
                    batchNumber: `DIR-${Date.now().toString().slice(-4)}`,
                    expiryLabel: '10/2028',
                    acceptedQty: 10,
                    quarantinedQty: 0,
                    rejectedQty: 0,
                    unitCost: Number((med.salePrice * 0.75).toFixed(2)),
                    discountPct: 0,
                    taxPct: 0,
                  },
                ]);
              }}
              className="self-start text-xs font-semibold text-light-primary hover:underline inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Invoice Line</span>
            </button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-light-outline-variant dark:border-[#434655]">
            <div>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                Damaged units ({totalDamagedUnits}) are quarantined separately and excluded from sellable stock. Rejected units do not increase on-hand.
              </p>
              <p className="font-headline font-semibold text-lg tabular-nums mt-1">
                Invoice Total: {formatINR(invoiceTotal, true)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveReceiveDraft}
                className="px-4 py-2 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low"
              >
                Save Draft
              </button>
              {can('POST_RECEIPT') && (
                <button
                  type="button"
                  onClick={handleCommitReceipt}
                  className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
                >
                  Commit Receipt & Update Stock
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* PANEL 2: PURCHASE ORDERS */}
      {tab === 'orders' && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
              <tr>
                <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">PO Number</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Wholesaler</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Lines & Progress</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Expected Date</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Status</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
              {purchaseOrders.map((po) => {
                const totalOrd = po.lines.reduce((s, l) => s + l.orderedQty, 0);
                const totalRec = po.lines.reduce((s, l) => s + l.receivedQty, 0);
                return (
                  <tr key={po.id}>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">{po.poNumber}</td>
                    <td className="px-3 py-2.5 text-sm">{po.supplierName}</td>
                    <td className="px-3 py-2.5 text-xs font-mono tabular-nums">
                      {po.lines.length} lines · {totalRec}/{totalOrd} received
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{formatDateShort(po.expectedDate)}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          po.status === 'CLOSED'
                            ? 'bg-success-container text-on-success-container'
                            : po.status === 'SENT' || po.status === 'PARTIAL'
                            ? 'bg-warning-container text-on-warning-container'
                            : po.status === 'CANCELLED'
                            ? 'bg-light-error-container text-light-on-error-container'
                            : 'bg-light-surface-container text-light-on-surface'
                        }`}
                      >
                        {po.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrintPo(po)}
                          className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold"
                        >
                          View / Print
                        </button>
                        {po.status === 'DRAFT' && can('EDIT_PO') && (
                          <button
                            type="button"
                            onClick={() => markPOSent(po.id)}
                            className="px-2.5 py-1 rounded border border-light-outline-variant text-xs font-semibold hover:bg-light-surface-container-low"
                          >
                            Mark Sent
                          </button>
                        )}
                        {(po.status === 'SENT' || po.status === 'PARTIAL') && can('POST_RECEIPT') && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPoId(po.id);
                                setSelectedPoIdForReceiving(po.id);
                                switchTab('receive');
                              }}
                              className="px-2.5 py-1 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
                            >
                              Receive
                            </button>
                            <button
                              type="button"
                              onClick={() => cancelPORemainder(po.id)}
                              className="px-2 py-1 rounded border border-light-error text-light-error text-xs font-semibold"
                            >
                              Close Remainder
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {purchaseOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                    No purchase orders created yet. Click New Draft PO to start ordering.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* PANEL 3: SUPPLIER DIRECTORY & PAYMENTS */}
      {tab === 'suppliers' && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
              Operational wholesaler payables (reconciled from posted invoices, payments & credits — not full accounting).
            </p>
            {can('EDIT_PO') && (
              <button
                type="button"
                onClick={() => setAddSupOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-container-lowest dark:bg-[#1E1F27] text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Wholesaler</span>
              </button>
            )}
          </div>

          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                <tr>
                  <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">Wholesaler</th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Contact & GSTIN</th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Status</th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Recorded Payable</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                {suppliers.map((sup) => (
                  <tr key={sup.id} className={!sup.active ? 'opacity-60' : ''}>
                    <td className="px-4 py-2.5">
                      <span className="text-sm font-medium block">{sup.name}</span>
                      <span className="text-xs text-light-on-surface-variant">{sup.city}</span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs">
                      <div>{sup.phone}</div>
                      <div className="text-[11px] text-light-on-surface-variant">{sup.gstin}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${sup.active ? 'bg-success-container text-on-success-container' : 'bg-light-error-container text-light-on-error-container'}`}>
                        {sup.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatINR(sup.payableBalance, true)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSupHistorySup(sup)}
                          className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>History</span>
                        </button>
                        {can('RECORD_SUPPLIER_PAYMENT') && (
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentModalSup(sup);
                              setPayAmount(sup.payableBalance);
                              setPayRef(`NEFT-${Date.now().toString().slice(-6)}`);
                            }}
                            className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>Payment</span>
                          </button>
                        )}
                        {can('APPROVE_RETURN') && (
                          <button
                            type="button"
                            onClick={() => setSupReturnModalSup(sup)}
                            className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Return</span>
                          </button>
                        )}
                        {can('EDIT_PO') && (
                          <button
                            type="button"
                            onClick={() => toggleSupplierActive(sup.id)}
                            className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold"
                          >
                            {sup.active ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {suppliers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                      No wholesalers configured. Add a wholesaler to start procurement.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* MODAL: NEW DRAFT PO */}
      {newPoOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-xl w-full p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline font-semibold text-lg">Create Draft Purchase Order</h2>
              <button type="button" onClick={() => setNewPoOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold">
                Active Supplier
                <select value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm">
                  {suppliers.filter((s) => s.active).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold">
                Expected Delivery Date
                <input type="date" value={poExpectedDate} onChange={(e) => setPoExpectedDate(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" />
              </label>
            </div>
            <div className="flex items-end gap-2 pt-2 border-t border-light-outline-variant">
              <label className="flex-1 text-xs font-semibold">
                Add Active Medicine
                <select value={poLineMedId} onChange={(e) => setPoLineMedId(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm">
                  {medicines.filter((m) => !m.archived).map((m) => (
                    <option key={m.id} value={m.id}>{m.brandName} ({m.strength})</option>
                  ))}
                </select>
              </label>
              <label className="w-24 text-xs font-semibold">
                Qty
                <input type="number" min={1} value={poLineQty} onChange={(e) => setPoLineQty(parseInt(e.target.value || '1', 10))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-2 py-1.5 text-sm font-mono" />
              </label>
              <button
                type="button"
                onClick={() => {
                  const med = medicines.find((m) => m.id === poLineMedId);
                  if (!med || poLineQty <= 0) return;
                  setPoDraftLines((prev) => [
                    ...prev.filter((l) => l.medicineId !== med.id),
                    { medicineId: med.id, orderedQty: poLineQty, unitCostEstimate: Number((med.salePrice * 0.75).toFixed(2)) },
                  ]);
                }}
                className="px-3 py-2 rounded border border-light-outline-variant text-xs font-semibold"
              >
                Add Line
              </button>
            </div>
            {poDraftLines.length > 0 && (
              <div className="border border-light-outline-variant rounded divide-y divide-light-outline-variant text-xs">
                {poDraftLines.map((l) => {
                  const med = medicines.find((m) => m.id === l.medicineId);
                  return (
                    <div key={l.medicineId} className="px-3 py-2 flex items-center justify-between">
                      <span>{med?.brandName}</span>
                      <span className="font-mono font-semibold">{l.orderedQty} strips</span>
                    </div>
                  );
                })}
              </div>
            )}
            <label className="text-xs font-semibold">
              Notes (Optional)
              <input value={poNotes} onChange={(e) => setPoNotes(e.target.value)} placeholder="Delivery instructions..." className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setNewPoOpen(false)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  const res = createDraftPO({ supplierId: poSupplierId, expectedDate: poExpectedDate, lines: poDraftLines, notes: poNotes });
                  if (res.ok) {
                    setNewPoOpen(false);
                    switchTab('orders');
                  }
                }}
                className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                Save Draft PO
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRINT / EXPORT PO */}
      {printPo && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-lg w-full p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline font-semibold text-lg">Purchase Order {printPo.poNumber}</h2>
                <p className="text-xs text-light-on-surface-variant">
                  Supplier: {printPo.supplierName} · Expected: {formatDateShort(printPo.expectedDate)}
                </p>
              </div>
              <button type="button" onClick={() => setPrintPo(null)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant">
                <tr>
                  <th className="px-2 py-2">Medicine</th>
                  <th className="px-2 py-2">Pack Unit</th>
                  <th className="px-2 py-2 text-right">Ordered Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {printPo.lines.map((l) => {
                  const med = medicines.find((m) => m.id === l.medicineId);
                  return (
                    <tr key={l.medicineId}>
                      <td className="px-2 py-2">{med?.brandName} ({med?.strength})</td>
                      <td className="px-2 py-2">{med?.packLabel}</td>
                      <td className="px-2 py-2 text-right font-mono font-semibold">{l.orderedQty}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[11px] text-light-on-surface-variant">
              Note: Marking as sent records external handoff timestamp and does not claim automated wholesaler confirmation (FR-PUR-02).
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => handleExportPoCSV(printPo)} className="px-3 py-1.5 rounded border border-light-outline-variant text-xs font-semibold">
                Export CSV
              </button>
              <button type="button" onClick={() => window.print()} className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold">
                Print PO
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD SUPPLIER */}
      {addSupOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = addSupplier(supForm);
              if (res.ok) setAddSupOpen(false);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline font-semibold text-lg">Add Wholesaler</h2>
              <button type="button" onClick={() => setAddSupOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="text-xs font-semibold">Wholesaler Name<input required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" /></label>
            <label className="text-xs font-semibold">Contact Person<input required value={supForm.contactName} onChange={(e) => setSupForm({ ...supForm, contactName: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" /></label>
            <label className="text-xs font-semibold">Phone<input required value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" /></label>
            <label className="text-xs font-semibold">GSTIN (Optional)<input value={supForm.gstin} onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" /></label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setAddSupOpen(false)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Save Wholesaler</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECORD SUPPLIER PAYMENT */}
      {paymentModalSup && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = recordSupplierPayment(paymentModalSup.id, payAmount, payRef, payType, payNotes);
              if (res.ok) setPaymentModalSup(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-3"
          >
            <h2 className="font-headline font-semibold text-lg">Record Payment · {paymentModalSup.name}</h2>
            <p className="text-xs text-light-on-surface-variant">Recorded Operational Payable: {formatINR(paymentModalSup.payableBalance, true)}</p>
            <label className="text-xs font-semibold">Type
              <select value={payType} onChange={(e) => setPayType(e.target.value as 'PAYMENT' | 'CREDIT_ADJUSTMENT')} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm">
                <option value="PAYMENT">Payment</option>
                <option value="CREDIT_ADJUSTMENT">Credit Note Adjustment</option>
              </select>
            </label>
            <label className="text-xs font-semibold">Amount (₹)<input type="number" step="0.01" min={0.01} required value={payAmount} onChange={(e) => setPayAmount(parseFloat(e.target.value || '0'))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" /></label>
            <label className="text-xs font-semibold">Payment / Credit Reference (Unique)<input required value={payRef} onChange={(e) => setPayRef(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" /></label>
            <label className="text-xs font-semibold">Notes<input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" /></label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setPaymentModalSup(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Record Entry</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: SUPPLIER HISTORY */}
      {supHistorySup && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-xl w-full p-6 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline font-semibold text-lg">{supHistorySup.name} · History</h2>
                <p className="text-xs text-light-on-surface-variant">Balance: {formatINR(supHistorySup.payableBalance, true)} (Operational balance)</p>
              </div>
              <button type="button" onClick={() => setSupHistorySup(null)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <h3 className="text-xs font-semibold mb-1.5">Posted Purchase Receipts</h3>
              <div className="border border-light-outline-variant rounded divide-y divide-light-outline-variant text-xs">
                {receipts.filter((r) => r.supplierId === supHistorySup.id).map((r) => (
                  <div key={r.id} className="px-3 py-2 flex justify-between">
                    <span><strong className="font-mono">{r.receiptNumber}</strong> · Inv {r.supplierInvoiceRef}</span>
                    <span className="font-mono font-semibold">{formatINR(r.invoiceTotal, true)}</span>
                  </div>
                ))}
                {receipts.filter((r) => r.supplierId === supHistorySup.id).length === 0 && (
                  <p className="p-3 text-light-on-surface-variant">No posted receipts yet.</p>
                )}
              </div>
            </div>
            <div>
              <h3 className="text-xs font-semibold mb-1.5">Recorded Payments & Credits</h3>
              <div className="border border-light-outline-variant rounded divide-y divide-light-outline-variant text-xs">
                {supplierPayments.filter((p) => p.supplierId === supHistorySup.id).map((p) => (
                  <div key={p.id} className="px-3 py-2 flex justify-between">
                    <span><strong className="font-mono">{p.reference}</strong> · {formatDateTimeIST(p.recordedAt)}</span>
                    <span className="font-mono text-light-secondary font-semibold">-{formatINR(p.amount, true)}</span>
                  </div>
                ))}
                {supplierPayments.filter((p) => p.supplierId === supHistorySup.id).length === 0 && (
                  <p className="p-3 text-light-on-surface-variant">No recorded payments yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SUPPLIER RETURN DISPATCH (FR-RET-03) */}
      {supReturnModalSup && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = createSupplierReturn({
                supplierId: supReturnModalSup.id,
                batchId: supReturnBatchId,
                qty: supReturnQty,
                reason: supReturnReason,
              });
              if (res.ok) setSupReturnModalSup(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-3"
          >
            <h2 className="font-headline font-semibold text-lg">Dispatch Supplier Return · {supReturnModalSup.name}</h2>
            <label className="text-xs font-semibold">
              Batch to Dispatch
              <select value={supReturnBatchId} onChange={(e) => setSupReturnBatchId(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm">
                {batches.filter((b) => b.onHandQty > 0).map((b) => {
                  const m = medicines.find((med) => med.id === b.medicineId);
                  return (
                    <option key={b.id} value={b.id}>
                      {m?.brandName} · {b.batchNumber} (On-Hand: {b.onHandQty})
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="text-xs font-semibold">Quantity<input type="number" min={1} required value={supReturnQty} onChange={(e) => setSupReturnQty(parseInt(e.target.value || '1', 10))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" /></label>
            <label className="text-xs font-semibold">Reason<input required value={supReturnReason} onChange={(e) => setSupReturnReason(e.target.value)} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" /></label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setSupReturnModalSup(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Approve & Dispatch</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
