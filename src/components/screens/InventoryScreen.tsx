import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ClipboardCheck,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';
import { Batch, Medicine } from '../../types/medistock';
import {
  APP_REFERENCE_DATE,
  downloadCSV,
  formatDateShort,
  formatDateTimeIST,
  formatINR,
  getBatchState,
  isBatchEligibleForSale,
} from '../../utils/calculations';

export const InventoryScreen: React.FC = () => {
  const {
    storeConfig,
    medicines,
    batches,
    movements,
    counts,
    sales,
    can,
    inventoryInitialTab,
    setInventoryInitialTab,
    selectedBatchDetailId,
    setSelectedBatchDetailId,
    addMedicine,
    updateMedicine,
    archiveMedicine,
    bulkImportMedicines,
    recordOpeningBatch,
    quarantineOrReleaseBatch,
    disposeBatch,
    toggleBatchRecall,
    submitPhysicalCount,
    reviewPhysicalCount,
    pushToast,
  } = useMedistock();

  const [tab, setTab] = useState<'batches' | 'catalog' | 'ledger' | 'counts' | 'quarantine'>(
    inventoryInitialTab
  );

  useEffect(() => {
    setTab(inventoryInitialTab);
  }, [inventoryInitialTab]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'sellable' | 'expiring' | 'quarantined' | 'expired' | 'recalled'>('all');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('ALL');

  // Modals
  const [countModalBatch, setCountModalBatch] = useState<Batch | null>(null);
  const [countActual, setCountActual] = useState<number>(0);
  const [countReason, setCountReason] = useState('');

  const [addMedOpen, setAddMedOpen] = useState(false);
  const [medForm, setMedForm] = useState({
    brandName: '',
    genericName: '',
    strength: '',
    form: 'Tablet' as Medicine['form'],
    category: 'Diabetes',
    baseUnit: 'tablet',
    packLabel: 'Strip of 15',
    packConversion: 15,
    salePrice: 145,
    minThreshold: 25,
    sku: '',
    barcode: '',
  });

  const [editMed, setEditMed] = useState<Medicine | null>(null);
  const [editPrice, setEditPrice] = useState<number>(0);
  const [editConversion, setEditConversion] = useState<number>(10);
  const [editThreshold, setEditThreshold] = useState<number>(20);

  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [openingForm, setOpeningForm] = useState({
    medicineId: medicines[0]?.id || '',
    batchNumber: '',
    expiryRaw: '10/2027',
    qty: 20,
    unitCost: 110,
    mrp: 150,
  });

  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [quarantineModal, setQuarantineModal] = useState<{ batch: Batch; action: 'QUARANTINE' | 'RELEASE' } | null>(null);
  const [quarantineReason, setQuarantineReason] = useState('');

  const [recallModal, setRecallModal] = useState<{ batch: Batch; recall: boolean } | null>(null);
  const [recallReason, setRecallReason] = useState('');

  const selectedDetailBatch = batches.find((b) => b.id === selectedBatchDetailId) || null;
  const selectedDetailMed = selectedDetailBatch
    ? medicines.find((m) => m.id === selectedDetailBatch.medicineId)
    : null;

  const filteredBatches = batches.filter((b) => {
    const med = medicines.find((m) => m.id === b.medicineId);
    const bState = getBatchState(b, storeConfig.nearExpiryDays, APP_REFERENCE_DATE);
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      b.batchNumber.toLowerCase().includes(q) ||
      (med &&
        (med.brandName.toLowerCase().includes(q) ||
          med.genericName.toLowerCase().includes(q) ||
          med.strength.toLowerCase().includes(q) ||
          med.sku.toLowerCase().includes(q) ||
          med.barcode.toLowerCase().includes(q)));

    const matchesState =
      stateFilter === 'all' ||
      (stateFilter === 'sellable' && bState === 'SELLABLE') ||
      (stateFilter === 'expiring' && bState === 'NEAR_EXPIRY') ||
      (stateFilter === 'quarantined' && bState === 'QUARANTINED') ||
      (stateFilter === 'expired' && bState === 'EXPIRED') ||
      (stateFilter === 'recalled' && bState === 'RECALLED');

    return matchesSearch && matchesState;
  });

  const filteredMedicines = medicines.filter((m) => {
    const q = searchQuery.trim().toLowerCase();
    return (
      !q ||
      m.brandName.toLowerCase().includes(q) ||
      m.genericName.toLowerCase().includes(q) ||
      m.strength.toLowerCase().includes(q) ||
      m.sku.toLowerCase().includes(q) ||
      m.barcode.toLowerCase().includes(q)
    );
  });

  const filteredMovements = movements.filter((mv) => {
    const med = medicines.find((m) => m.id === mv.medicineId);
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      mv.batchNumber.toLowerCase().includes(q) ||
      mv.sourceRef.toLowerCase().includes(q) ||
      (med && med.brandName.toLowerCase().includes(q));
    const matchesType = ledgerTypeFilter === 'ALL' || mv.type === ledgerTypeFilter;
    return matchesSearch && matchesType;
  });

  const handleOpenCountModal = (batch?: Batch) => {
    const target = batch || batches.find((b) => !b.disposed) || batches[0];
    if (!target) return;
    setCountModalBatch(target);
    setCountActual(target.onHandQty);
    setCountReason('');
  };

  const handleSubmitCount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!countModalBatch) return;
    const res = submitPhysicalCount(countModalBatch.id, countActual, countReason);
    if (res.ok) {
      setCountModalBatch(null);
    }
  };

  const handleCreateMedicine = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addMedicine({
      ...medForm,
      sku: medForm.sku || `SKU-${Date.now().toString().slice(-4)}`,
      barcode: medForm.barcode || `8901234${Date.now().toString().slice(-6)}`,
    });
    if (res.ok) {
      setAddMedOpen(false);
      setMedForm({
        brandName: '',
        genericName: '',
        strength: '',
        form: 'Tablet',
        category: 'Diabetes',
        baseUnit: 'tablet',
        packLabel: 'Strip of 15',
        packConversion: 15,
        salePrice: 145,
        minThreshold: 25,
        sku: '',
        barcode: '',
      });
    }
  };

  const handleExportLedgerCSV = () => {
    downloadCSV(
      `medistock-movement-ledger-${APP_REFERENCE_DATE}.csv`,
      ['Timestamp', 'Medicine', 'Batch', 'Type', 'Delta Qty', 'Resulting On-Hand', 'Resulting Sellable', 'Source Ref', 'Actor', 'Reason'],
      filteredMovements.map((mv) => {
        const med = medicines.find((m) => m.id === mv.medicineId);
        return [
          formatDateTimeIST(mv.timestamp),
          med?.brandName || mv.medicineId,
          mv.batchNumber,
          mv.type,
          mv.deltaQty,
          mv.resultingOnHand,
          mv.resultingSellable,
          mv.sourceRef,
          mv.actorName,
          mv.reason || '',
        ];
      })
    );
    pushToast(`Movement ledger CSV exported (${filteredMovements.length} rows).`);
  };

  const bulkSampleRows = [
    {
      brandName: 'Metformin SR 500mg Tablet',
      genericName: 'Metformin Hydrochloride',
      strength: '500mg',
      form: 'Tablet' as const,
      category: 'Diabetes',
      packLabel: 'Strip of 20',
      packConversion: 20,
      salePrice: 48.0,
      minThreshold: 30,
      sku: 'MET-500-SR',
      barcode: '8901234001997',
    },
    {
      brandName: 'Atorva 10mg Tablet',
      genericName: 'Atorvastatin',
      strength: '10mg',
      form: 'Tablet' as const,
      category: 'Cardiology',
      packLabel: 'Strip of 15',
      packConversion: 15,
      salePrice: 84.5,
      minThreshold: 25,
      sku: 'ATR-10-TAB',
      barcode: '8901234001998',
    },
  ];

  const switchTab = (next: typeof tab) => {
    setTab(next);
    setInventoryInitialTab(next);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Inventory sections"
          className="inline-flex flex-wrap items-center gap-1 bg-light-surface-container-lowest dark:bg-[#1E1F27] p-1 rounded border border-light-outline-variant dark:border-[#434655]"
        >
          {(
            [
              { id: 'batches', label: `Batch Stock (${batches.filter((b) => !b.disposed).length})` },
              { id: 'catalog', label: `Medicine Catalog (${medicines.length})` },
              { id: 'ledger', label: `Movement Ledger (${movements.length})` },
              { id: 'counts', label: `Count Review (${counts.filter((c) => c.status === 'PENDING').length})` },
              { id: 'quarantine', label: 'Quarantine & Recall' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => switchTab(t.id)}
              className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant dark:text-[#C4C5D7] hover:text-light-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {can('EDIT_CATALOG') && (
            <button
              type="button"
              onClick={() => setOpeningModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1E1F27] text-xs font-semibold hover:bg-light-surface-container-low"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Opening Batch</span>
            </button>
          )}
          {can('SUBMIT_COUNT') && (
            <button
              type="button"
              onClick={() => handleOpenCountModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1E1F27] text-xs font-semibold hover:bg-light-surface-container-low"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Submit Physical Count</span>
            </button>
          )}
          {can('EDIT_CATALOG') && (
            <button
              type="button"
              onClick={() => setAddMedOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Medicine</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-64">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search medicine, generic, strength, SKU, barcode, or batch..."
              className="w-full pl-9 pr-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] text-sm"
            />
          </div>

          {tab === 'batches' && (
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as typeof stateFilter)}
              aria-label="Filter by stock state"
              className="rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] text-sm py-1.5 px-3"
            >
              <option value="all">All States ({batches.length})</option>
              <option value="sellable">Sellable</option>
              <option value="expiring">Near Expiry</option>
              <option value="quarantined">Quarantined</option>
              <option value="expired">Expired / Blocked</option>
              <option value="recalled">Recalled</option>
            </select>
          )}

          {tab === 'ledger' && (
            <select
              value={ledgerTypeFilter}
              onChange={(e) => setLedgerTypeFilter(e.target.value)}
              aria-label="Filter by movement type"
              className="rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] text-sm py-1.5 px-3"
            >
              <option value="ALL">All Movement Types</option>
              <option value="OPENING">OPENING</option>
              <option value="RECEIPT">RECEIPT</option>
              <option value="SALE">SALE</option>
              <option value="SALE_VOID">SALE_VOID</option>
              <option value="CUSTOMER_RETURN">CUSTOMER_RETURN</option>
              <option value="SUPPLIER_RETURN">SUPPLIER_RETURN</option>
              <option value="COUNT_ADJ">COUNT_ADJ</option>
              <option value="QUARANTINE">QUARANTINE</option>
              <option value="RELEASE">RELEASE</option>
              <option value="DISPOSAL">DISPOSAL</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'catalog' && can('EDIT_CATALOG') && (
            <button
              type="button"
              onClick={() => setBulkImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Bulk Import Preview (P1)</span>
            </button>
          )}
          {tab === 'ledger' && can('EXPORT_REPORTS') && (
            <button
              type="button"
              onClick={handleExportLedgerCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ledger CSV</span>
            </button>
          )}
        </div>
      </section>

      {/* TAB 1: BATCH STOCK */}
      {tab === 'batches' && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
              <tr>
                <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Medicine & Pack Unit
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Batch ID
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Expiry
                </th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Sellable / On-Hand
                </th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  MRP
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  State
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
              {filteredBatches.map((batch) => {
                const med = medicines.find((m) => m.id === batch.medicineId);
                const state = getBatchState(batch, storeConfig.nearExpiryDays, APP_REFERENCE_DATE);
                return (
                  <tr
                    key={batch.id}
                    className="hover:bg-light-surface-container-low dark:hover:bg-[#282932] transition-colors"
                  >
                    <td className="px-4 py-2.5">
                      <span className="text-sm font-medium text-light-on-surface dark:text-[#E2E1ED] block">
                        {med?.brandName}
                      </span>
                      <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                        {med?.genericName} · {med?.strength} · {med?.packLabel}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{batch.batchNumber}</td>
                    <td
                      className={`px-3 py-2.5 font-mono text-xs tabular-nums ${
                        state === 'EXPIRED'
                          ? 'text-light-error font-semibold'
                          : state === 'NEAR_EXPIRY'
                          ? 'text-warning font-semibold'
                          : ''
                      }`}
                    >
                      {formatDateShort(batch.expiryDate)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums ${
                        batch.sellableQty === 0 && batch.onHandQty > 0 ? 'text-light-error' : ''
                      }`}
                    >
                      {batch.sellableQty} / {batch.onHandQty}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                      {formatINR(batch.mrp, true)}
                    </td>
                    <td className="px-3 py-2.5">
                      <BatchStateBadge state={state} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedBatchDetailId(batch.id)}
                          className="px-2 py-1 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-medium hover:bg-light-surface-container-low inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Ledger</span>
                        </button>

                        {state === 'EXPIRED' && can('DISPOSE_STOCK') && (
                          <button
                            type="button"
                            onClick={() => disposeBatch(batch.id, 'Expired batch disposal write-off')}
                            className="px-2.5 py-1 rounded bg-light-error text-light-on-error text-xs font-semibold hover:opacity-90"
                          >
                            Write Off
                          </button>
                        )}

                        {(state === 'SELLABLE' || state === 'NEAR_EXPIRY') && can('QUARANTINE_SUBMIT') && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuarantineModal({ batch, action: 'QUARANTINE' });
                              setQuarantineReason('');
                            }}
                            className="px-2.5 py-1 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container"
                          >
                            Quarantine
                          </button>
                        )}

                        {state === 'QUARANTINED' && can('QUARANTINE_RELEASE') && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuarantineModal({ batch, action: 'RELEASE' });
                              setQuarantineReason('Owner inspection cleared');
                            }}
                            className="px-2.5 py-1 rounded bg-light-primary text-light-on-primary text-xs font-semibold hover:bg-light-primary-container"
                          >
                            Release
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredBatches.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-light-on-surface-variant">
                    No batches match your search or state filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* TAB 2: MEDICINE CATALOG */}
      {tab === 'catalog' && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
              <tr>
                <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Medicine & Generic Identity
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  SKU / Barcode
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Pack Conversion
                </th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Sellable
                </th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Sale Price
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
              {filteredMedicines.map((med) => {
                const sellable = batches
                  .filter((b) => b.medicineId === med.id && isBatchEligibleForSale(b, APP_REFERENCE_DATE))
                  .reduce((s, b) => s + b.sellableQty, 0);
                return (
                  <tr key={med.id} className={med.archived ? 'opacity-60' : ''}>
                    <td className="px-4 py-2.5">
                      <span className="text-sm font-medium block">
                        {med.brandName} · <span className="text-xs text-light-primary dark:text-[#B7C4FF]">{med.strength}</span>
                      </span>
                      <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                        {med.genericName} · {med.form} · {med.category}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs tabular-nums">
                      <div>{med.sku}</div>
                      <div className="text-[11px] text-light-on-surface-variant">{med.barcode}</div>
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {med.packLabel} ({med.packConversion} {med.baseUnit}s)
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                      {sellable} {sellable <= med.minThreshold ? `(Min ${med.minThreshold})` : ''}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatINR(med.salePrice, true)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {can('EDIT_CATALOG') && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditMed(med);
                              setEditPrice(med.salePrice);
                              setEditConversion(med.packConversion);
                              setEditThreshold(med.minThreshold);
                            }}
                            className="px-2 py-1 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                        {can('ARCHIVE_CATALOG') && (
                          <button
                            type="button"
                            onClick={() => archiveMedicine(med.id)}
                            className="px-2 py-1 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Archive className="w-3 h-3" />
                            <span>{med.archived ? 'Restore' : 'Archive'}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredMedicines.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                    No medicines in the catalog match your search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* TAB 3: APPEND-ONLY MOVEMENT LEDGER */}
      {tab === 'ledger' && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
              <tr>
                <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Timestamp (IST)
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Medicine & Batch
                </th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Movement Type
                </th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Signed Delta
                </th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Closing (Sell / Hand)
                </th>
                <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Source & Actor
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
              {filteredMovements.map((mv) => {
                const med = medicines.find((m) => m.id === mv.medicineId);
                return (
                  <tr key={mv.id}>
                    <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                      {formatDateTimeIST(mv.timestamp)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="text-sm font-medium block">{med?.brandName}</span>
                      <span className="font-mono text-xs text-light-on-surface-variant">{mv.batchNumber}</span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold">{mv.type}</td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums ${
                        mv.deltaQty > 0
                          ? 'text-light-secondary dark:text-[#68DBA9]'
                          : mv.deltaQty < 0
                          ? 'text-light-error'
                          : ''
                      }`}
                    >
                      {mv.deltaQty > 0 ? `+${mv.deltaQty}` : mv.deltaQty}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                      {mv.resultingSellable} / {mv.resultingOnHand}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span className="font-mono font-semibold block">{mv.sourceRef}</span>
                      <span className="text-light-on-surface-variant">
                        {mv.actorName} {mv.reason ? `· ${mv.reason}` : ''}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filteredMovements.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                    No ledger movements match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* TAB 4: PHYSICAL COUNT REVIEW */}
      {tab === 'counts' && (
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
              <tr>
                <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">Count ID</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Medicine & Batch</th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Snapshot</th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Physical</th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Variance</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Reason & Actor</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Status</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
              {counts.map((cnt) => {
                const med = medicines.find((m) => m.id === cnt.medicineId);
                return (
                  <tr key={cnt.id}>
                    <td className="px-4 py-2.5 font-mono text-xs">{cnt.id}</td>
                    <td className="px-3 py-2.5">
                      <span className="text-sm font-medium block">{med?.brandName}</span>
                      <span className="font-mono text-xs text-light-on-surface-variant">{cnt.batchNumber}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{cnt.expectedSnapshotQty}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{cnt.actualCountQty}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-warning">
                      {cnt.varianceQty > 0 ? `+${cnt.varianceQty}` : cnt.varianceQty}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <span className="block">{cnt.reason}</span>
                      <span className="text-light-on-surface-variant">By {cnt.submittedBy}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          cnt.status === 'APPROVED'
                            ? 'bg-success-container text-on-success-container'
                            : cnt.status === 'PENDING'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-light-error-container text-light-on-error-container'
                        }`}
                      >
                        {cnt.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {cnt.status === 'PENDING' && can('APPROVE_COUNT') ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => reviewPhysicalCount(cnt.id, 'RECOUNT')}
                            className="px-2 py-1 rounded border border-light-outline-variant text-xs font-semibold"
                          >
                            Recount
                          </button>
                          <button
                            type="button"
                            onClick={() => reviewPhysicalCount(cnt.id, 'APPROVE')}
                            className="px-2.5 py-1 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
                          >
                            Approve Delta
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-light-on-surface-variant">
                          {cnt.reviewedBy ? `Reviewed by ${cnt.reviewedBy}` : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {counts.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-light-on-surface-variant dark:text-[#C4C5D7]">
                    No physical stock counts submitted yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* TAB 5: QUARANTINE & RECALL MANAGEMENT (FR-INV-05, FR-INV-08) */}
      {tab === 'quarantine' && (
        <section className="flex flex-col gap-4">
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Quarantine, Expired Blocks & Recall Control</h2>
              <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                Flagging a batch as recalled immediately blocks counter sale and lists affected past receipts for customer notification.
              </p>
            </div>
          </div>

          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant dark:border-[#434655]">
                <tr>
                  <th className="px-4 py-2.5 text-xs font-semibold text-light-on-surface-variant">Medicine & Batch</th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">State</th>
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">On-Hand</th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Reason / Reference</th>
                  <th className="px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant">Past Sales Linked</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold text-light-on-surface-variant">Recall / Disposition</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-[#434655]">
                {batches
                  .filter((b) => !b.disposed)
                  .map((batch) => {
                    const med = medicines.find((m) => m.id === batch.medicineId);
                    const state = getBatchState(batch, storeConfig.nearExpiryDays, APP_REFERENCE_DATE);
                    const linkedSales = sales.filter((s) => s.lines.some((l) => l.batchId === batch.id));
                    return (
                      <tr key={batch.id}>
                        <td className="px-4 py-2.5">
                          <span className="text-sm font-medium block">{med?.brandName}</span>
                          <span className="font-mono text-xs text-light-on-surface-variant">
                            {batch.batchNumber} · Exp {formatDateShort(batch.expiryDate)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <BatchStateBadge state={state} />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{batch.onHandQty}</td>
                        <td className="px-3 py-2.5 text-xs text-light-on-surface-variant">
                          {batch.recallReference || batch.quarantineReason || (state === 'EXPIRED' ? 'Past expiry date' : 'Eligible')}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs">
                          {linkedSales.length > 0 ? linkedSales.map((s) => s.receiptNumber).join(', ') : 'None'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {can('RECALL_MANAGE') && (
                            <button
                              type="button"
                              onClick={() => {
                                setRecallModal({ batch, recall: !batch.recalled });
                                setRecallReason(batch.recalled ? 'Manufacturer clearance verified' : 'CDSCO / Manufacturer Recall Notice');
                              }}
                              className={`px-2.5 py-1 rounded text-xs font-semibold ${
                                batch.recalled
                                  ? 'bg-light-primary text-light-on-primary'
                                  : 'border border-light-error text-light-error hover:bg-light-error-container'
                              }`}
                            >
                              {batch.recalled ? 'Resolve Recall' : 'Flag Recall'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* BATCH DETAIL & MOVEMENT LEDGER DRAWER */}
      {selectedDetailBatch && selectedDetailMed && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex justify-end"
        >
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border-l border-light-outline-variant dark:border-[#434655] max-w-xl w-full h-full overflow-y-auto p-6 flex flex-col gap-5">
            <div className="flex items-start justify-between border-b border-light-outline-variant dark:border-[#434655] pb-4">
              <div>
                <h2 className="font-headline font-semibold text-lg">{selectedDetailMed.brandName}</h2>
                <p className="font-mono text-xs text-light-on-surface-variant">
                  Batch {selectedDetailBatch.batchNumber} · Exp {formatDateShort(selectedDetailBatch.expiryDate)} · Source {selectedDetailBatch.sourceRef}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBatchDetailId(null)}
                aria-label="Close detail"
                className="p-1 rounded hover:bg-light-surface-container-low"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-[#1A1B23] border border-light-outline-variant dark:border-[#434655]">
                <span className="text-[11px] text-light-on-surface-variant block">Sellable</span>
                <span className="font-mono text-lg font-semibold tabular-nums">{selectedDetailBatch.sellableQty}</span>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-[#1A1B23] border border-light-outline-variant dark:border-[#434655]">
                <span className="text-[11px] text-light-on-surface-variant block">On-Hand</span>
                <span className="font-mono text-lg font-semibold tabular-nums">{selectedDetailBatch.onHandQty}</span>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low dark:bg-[#1A1B23] border border-light-outline-variant dark:border-[#434655]">
                <span className="text-[11px] text-light-on-surface-variant block">Unit Cost</span>
                <span className="font-mono text-lg font-semibold tabular-nums">{formatINR(selectedDetailBatch.unitCost, true)}</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {can('SUBMIT_COUNT') && !selectedDetailBatch.disposed && (
                <button
                  type="button"
                  onClick={() => handleOpenCountModal(selectedDetailBatch)}
                  className="px-3 py-1.5 rounded border border-light-outline-variant text-xs font-semibold"
                >
                  Submit Physical Count
                </button>
              )}
              {can('RECALL_MANAGE') && !selectedDetailBatch.disposed && (
                <button
                  type="button"
                  onClick={() => {
                    setRecallModal({ batch: selectedDetailBatch, recall: !selectedDetailBatch.recalled });
                    setRecallReason('');
                  }}
                  className="px-3 py-1.5 rounded border border-light-error text-light-error text-xs font-semibold"
                >
                  {selectedDetailBatch.recalled ? 'Resolve Recall' : 'Flag Recall'}
                </button>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                <History className="w-4 h-4" />
                <span>Batch Movement History</span>
              </h3>
              <div className="border border-light-outline-variant dark:border-[#434655] rounded divide-y divide-light-outline-variant dark:divide-[#434655]">
                {movements
                  .filter((m) => m.batchId === selectedDetailBatch.id)
                  .map((m) => (
                    <div key={m.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-mono font-semibold">{m.type}</span> · <span>{m.sourceRef}</span>
                        <p className="text-light-on-surface-variant mt-0.5">
                          {formatDateTimeIST(m.timestamp)} · {m.actorName} {m.reason ? `· ${m.reason}` : ''}
                        </p>
                      </div>
                      <div className="text-right font-mono">
                        <span className={m.deltaQty > 0 ? 'text-light-secondary font-semibold' : m.deltaQty < 0 ? 'text-light-error font-semibold' : ''}>
                          {m.deltaQty > 0 ? `+${m.deltaQty}` : m.deltaQty}
                        </span>
                        <span className="block text-[11px] text-light-on-surface-variant">Bal: {m.resultingOnHand}</span>
                      </div>
                    </div>
                  ))}
                {movements.filter((m) => m.batchId === selectedDetailBatch.id).length === 0 && (
                  <p className="p-4 text-xs text-light-on-surface-variant">Opening batch balance from {selectedDetailBatch.sourceRef}.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SUBMIT PHYSICAL COUNT */}
      {countModalBatch && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitCount} className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md max-w-md w-full p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline font-semibold text-lg">Submit Physical Count</h2>
              <button type="button" onClick={() => setCountModalBatch(null)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="text-xs font-semibold text-light-on-surface-variant">
              Batch & Expected Snapshot
              <input
                type="text"
                readOnly
                value={`${countModalBatch.batchNumber} · Expected: ${countModalBatch.onHandQty} strips`}
                className="mt-1 w-full rounded border border-light-outline-variant bg-light-surface-container-low dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant">
              Actual Physical Count
              <input
                type="number"
                min={0}
                value={countActual}
                onChange={(e) => setCountActual(parseInt(e.target.value || '0', 10))}
                className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="text-xs font-semibold text-light-on-surface-variant">
              Reason (Mandatory)
              <input
                type="text"
                required
                value={countReason}
                onChange={(e) => setCountReason(e.target.value)}
                placeholder="e.g. Shelf audit discrepancy (-2 damaged strips)"
                className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setCountModalBatch(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">
                Submit for Approval
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD MEDICINE */}
      {addMedOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateMedicine} className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md max-w-lg w-full p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline font-semibold text-lg">Add Medicine to Catalog</h2>
              <button type="button" onClick={() => setAddMedOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold">
                Brand Name
                <input required value={medForm.brandName} onChange={(e) => setMedForm({ ...medForm, brandName: e.target.value })} placeholder="e.g. Glycomet-GP 2 Tablet" className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-semibold">
                Strength
                <input required value={medForm.strength} onChange={(e) => setMedForm({ ...medForm, strength: e.target.value })} placeholder="e.g. 2mg + 500mg" className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-semibold">
                Generic Name
                <input required value={medForm.genericName} onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })} placeholder="Glimepiride + Metformin" className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-semibold">
                Category
                <input required value={medForm.category} onChange={(e) => setMedForm({ ...medForm, category: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-semibold">
                Pack Label
                <input required value={medForm.packLabel} onChange={(e) => setMedForm({ ...medForm, packLabel: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-semibold">
                Pack Conversion (Base Units)
                <input type="number" min={1} required value={medForm.packConversion} onChange={(e) => setMedForm({ ...medForm, packConversion: parseInt(e.target.value || '1', 10) })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" />
              </label>
              <label className="text-xs font-semibold">
                Sale Price (₹ MRP)
                <input type="number" step="0.01" min={0.01} required value={medForm.salePrice} onChange={(e) => setMedForm({ ...medForm, salePrice: parseFloat(e.target.value || '0') })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" />
              </label>
              <label className="text-xs font-semibold">
                Min Threshold
                <input type="number" min={0} required value={medForm.minThreshold} onChange={(e) => setMedForm({ ...medForm, minThreshold: parseInt(e.target.value || '0', 10) })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-1.5 text-sm font-mono" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setAddMedOpen(false)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">
                Save Medicine
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT MEDICINE */}
      {editMed && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = updateMedicine(editMed.id, {
                salePrice: editPrice,
                packConversion: editConversion,
                minThreshold: editThreshold,
              });
              if (res.ok) setEditMed(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline font-semibold text-lg">Edit {editMed.brandName}</h2>
              <button type="button" onClick={() => setEditMed(null)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="text-xs font-semibold">
              Sale Price (₹)
              <input type="number" step="0.01" min={0.01} value={editPrice} onChange={(e) => setEditPrice(parseFloat(e.target.value || '0'))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
            </label>
            <label className="text-xs font-semibold">
              Pack-to-Base Conversion (Protected if stock exists)
              <input type="number" min={1} value={editConversion} onChange={(e) => setEditConversion(parseInt(e.target.value || '1', 10))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
            </label>
            <label className="text-xs font-semibold">
              Minimum Threshold
              <input type="number" min={0} value={editThreshold} onChange={(e) => setEditThreshold(parseInt(e.target.value || '0', 10))} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setEditMed(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECORD OPENING BATCH */}
      {openingModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = recordOpeningBatch(openingForm);
              if (res.ok) setOpeningModalOpen(false);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline font-semibold text-lg">Record Controlled Opening Batch</h2>
              <button type="button" onClick={() => setOpeningModalOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="text-xs font-semibold">
              Medicine
              <select
                value={openingForm.medicineId}
                onChange={(e) => setOpeningForm({ ...openingForm, medicineId: e.target.value })}
                className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm"
              >
                {medicines.filter((m) => !m.archived).map((m) => (
                  <option key={m.id} value={m.id}>{m.brandName} ({m.strength})</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold">
                Batch Number
                <input required value={openingForm.batchNumber} onChange={(e) => setOpeningForm({ ...openingForm, batchNumber: e.target.value })} placeholder="OPN-8821" className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
              </label>
              <label className="text-xs font-semibold">
                Expiry (YYYY-MM-DD or MM/YYYY)
                <input required value={openingForm.expiryRaw} onChange={(e) => setOpeningForm({ ...openingForm, expiryRaw: e.target.value })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
              </label>
              <label className="text-xs font-semibold">
                Opening Quantity
                <input type="number" min={1} required value={openingForm.qty} onChange={(e) => setOpeningForm({ ...openingForm, qty: parseInt(e.target.value || '1', 10) })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
              </label>
              <label className="text-xs font-semibold">
                Acquisition Cost (₹)
                <input type="number" step="0.01" min={0} required value={openingForm.unitCost} onChange={(e) => setOpeningForm({ ...openingForm, unitCost: parseFloat(e.target.value || '0') })} className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setOpeningModalOpen(false)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Commit Opening Batch</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: QUARANTINE / RELEASE */}
      {quarantineModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = quarantineOrReleaseBatch(quarantineModal.batch.id, quarantineModal.action, quarantineReason);
              if (res.ok) setQuarantineModal(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4"
          >
            <h2 className="font-headline font-semibold text-lg">
              {quarantineModal.action === 'QUARANTINE' ? 'Quarantine Batch' : 'Release Batch to Sellable'}
            </h2>
            <p className="text-xs text-light-on-surface-variant">
              Batch <span className="font-mono font-semibold">{quarantineModal.batch.batchNumber}</span> · {quarantineModal.batch.onHandQty} strips
            </p>
            <label className="text-xs font-semibold">
              Mandatory Audit Reason
              <input required value={quarantineReason} onChange={(e) => setQuarantineReason(e.target.value)} placeholder="Enter inspection reason..." className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setQuarantineModal(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold">Confirm</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECALL FLAG / RESOLVE */}
      {recallModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = toggleBatchRecall(recallModal.batch.id, recallModal.recall, recallReason);
              if (res.ok) setRecallModal(null);
            }}
            className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4"
          >
            <h2 className="font-headline font-semibold text-lg">
              {recallModal.recall ? 'Flag Batch as Recalled' : 'Resolve Recall Status'}
            </h2>
            <p className="text-xs text-light-on-surface-variant">
              Batch <span className="font-mono font-semibold">{recallModal.batch.batchNumber}</span>
            </p>
            <label className="text-xs font-semibold">
              Documented Recall Reference / Review
              <input required value={recallReason} onChange={(e) => setRecallReason(e.target.value)} placeholder="Circular or review ID..." className="mt-1 w-full rounded border border-light-outline-variant dark:bg-[#1A1B23] px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setRecallModal(null)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded bg-light-error text-light-on-error text-xs font-semibold">Confirm</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: BULK CATALOG IMPORT PREVIEW (FR-CAT-05) */}
      {bulkImportOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-light-inverse-surface/60 flex items-center justify-center p-4">
          <div className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant rounded-md max-w-2xl w-full p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-headline font-semibold text-lg">Bulk Catalog Import Preview (FR-CAT-05)</h2>
                <p className="text-xs text-light-on-surface-variant">Row-level validation preview; duplicate SKUs are automatically skipped.</p>
              </div>
              <button type="button" onClick={() => setBulkImportOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-x-auto border border-light-outline-variant rounded">
              <table className="w-full text-left text-xs">
                <thead className="bg-light-surface-container-low dark:bg-[#1A1B23] border-b border-light-outline-variant">
                  <tr>
                    <th className="px-3 py-2">Brand & Strength</th>
                    <th className="px-3 py-2">SKU</th>
                    <th className="px-3 py-2">Pack</th>
                    <th className="px-3 py-2 text-right">MRP</th>
                    <th className="px-3 py-2">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant">
                  {bulkSampleRows.map((row) => {
                    const dup = medicines.some((m) => m.sku === row.sku);
                    return (
                      <tr key={row.sku}>
                        <td className="px-3 py-2">{row.brandName} ({row.strength})</td>
                        <td className="px-3 py-2 font-mono">{row.sku}</td>
                        <td className="px-3 py-2">{row.packLabel}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatINR(row.salePrice, true)}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded font-semibold ${dup ? 'bg-warning-container text-on-warning-container' : 'bg-success-container text-on-success-container'}`}>
                            {dup ? 'Duplicate SKU (Skip)' : 'Valid'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
              <button type="button" onClick={() => setBulkImportOpen(false)} className="px-4 py-2 rounded border border-light-outline-variant text-xs font-semibold">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  bulkImportMedicines(bulkSampleRows);
                  setBulkImportOpen(false);
                }}
                className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
              >
                Import Valid Rows
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const BatchStateBadge: React.FC<{ state: ReturnType<typeof getBatchState> }> = ({ state }) => {
  if (state === 'SELLABLE') {
    return <span className="inline-flex items-center px-2 py-0.5 rounded bg-success-container text-on-success-container text-[11px] font-semibold">Sellable</span>;
  }
  if (state === 'NEAR_EXPIRY') {
    return <span className="inline-flex items-center px-2 py-0.5 rounded bg-warning-container text-on-warning-container text-[11px] font-semibold">Near Expiry</span>;
  }
  if (state === 'QUARANTINED') {
    return <span className="inline-flex items-center px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container text-[11px] font-semibold">Quarantined</span>;
  }
  if (state === 'RECALLED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container text-[11px] font-semibold">
        <ShieldAlert className="w-3 h-3" />
        <span>Recalled</span>
      </span>
    );
  }
  if (state === 'DISPOSED') {
    return <span className="inline-flex items-center px-2 py-0.5 rounded bg-light-surface-container text-light-on-surface-variant text-[11px] font-semibold">Disposed</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container text-[11px] font-semibold">
      <AlertTriangle className="w-3 h-3" />
      <span>Expired · Blocked</span>
    </span>
  );
};
