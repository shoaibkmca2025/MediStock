import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  AlertItem,
  AuditEvent,
  Batch,
  Medicine,
  MonthlyMetric,
  PhysicalCount,
  PurchaseOrder,
  PurchaseReceipt,
  PurchaseReceiptLine,
  ReturnRecord,
  SaleDraft,
  SaleRecord,
  ScreenId,
  StaffInvitation,
  StaffMember,
  StockMovement,
  StoreConfig,
  StoreEntitlement,
  Supplier,
  SupplierPayment,
  SupportRequest,
  UserRole,
} from '../types/medistock';
import {
  INITIAL_ALERTS,
  INITIAL_AUDIT_EVENTS,
  INITIAL_BATCHES,
  INITIAL_COUNTS,
  INITIAL_ENTITLEMENTS,
  INITIAL_INVITATIONS,
  INITIAL_MEDICINES,
  INITIAL_MONTHLY_METRICS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_RECEIPTS,
  INITIAL_RETURNS,
  INITIAL_SALES,
  INITIAL_SALE_DRAFT,
  INITIAL_STAFF,
  INITIAL_MOVEMENTS,
  INITIAL_STORE_CONFIG,
  INITIAL_SUPPLIERS,
  INITIAL_SUPPLIER_PAYMENTS,
  INITIAL_SUPPORT_REQUESTS,
} from '../data/seedData';
import {
  APP_REFERENCE_DATE,
  daysUntilDate,
  isBatchEligibleForSale,
  parseMonthOrDateExpiry,
} from '../utils/calculations';

const STORAGE_KEY = 'medistock_workspace_v1';

export type PermissionAction =
  | 'VIEW_DASHBOARD'
  | 'VIEW_INVENTORY'
  | 'EDIT_CATALOG'
  | 'ARCHIVE_CATALOG'
  | 'SUBMIT_COUNT'
  | 'APPROVE_COUNT'
  | 'QUARANTINE_SUBMIT'
  | 'QUARANTINE_RELEASE'
  | 'DISPOSE_STOCK'
  | 'RECALL_MANAGE'
  | 'VIEW_PURCHASES'
  | 'EDIT_PO'
  | 'POST_RECEIPT'
  | 'RECORD_SUPPLIER_PAYMENT'
  | 'MAKE_SALE'
  | 'VOID_SALE'
  | 'DRAFT_RETURN'
  | 'APPROVE_RETURN'
  | 'VIEW_INSIGHTS'
  | 'EXPORT_REPORTS'
  | 'VIEW_ALERTS'
  | 'ACK_ALERT'
  | 'MANAGE_SETTINGS'
  | 'VIEW_STORE_AUDIT'
  | 'PLATFORM_OPS';

const ROLE_PERMISSIONS: Record<UserRole, PermissionAction[]> = {
  OWNER: [
    'VIEW_DASHBOARD',
    'VIEW_INVENTORY',
    'EDIT_CATALOG',
    'ARCHIVE_CATALOG',
    'SUBMIT_COUNT',
    'APPROVE_COUNT',
    'QUARANTINE_SUBMIT',
    'QUARANTINE_RELEASE',
    'DISPOSE_STOCK',
    'RECALL_MANAGE',
    'VIEW_PURCHASES',
    'EDIT_PO',
    'POST_RECEIPT',
    'RECORD_SUPPLIER_PAYMENT',
    'MAKE_SALE',
    'VOID_SALE',
    'DRAFT_RETURN',
    'APPROVE_RETURN',
    'VIEW_INSIGHTS',
    'EXPORT_REPORTS',
    'VIEW_ALERTS',
    'ACK_ALERT',
    'MANAGE_SETTINGS',
    'VIEW_STORE_AUDIT',
  ],
  COUNTER: [
    'VIEW_DASHBOARD',
    'VIEW_INVENTORY',
    'MAKE_SALE',
    'DRAFT_RETURN',
    'VIEW_ALERTS',
  ],
  INVENTORY: [
    'VIEW_DASHBOARD',
    'VIEW_INVENTORY',
    'EDIT_CATALOG',
    'SUBMIT_COUNT',
    'QUARANTINE_SUBMIT',
    'VIEW_PURCHASES',
    'EDIT_PO',
    'POST_RECEIPT',
    'DRAFT_RETURN',
    'VIEW_ALERTS',
    'ACK_ALERT',
  ],
  PLATFORM_OPS: ['PLATFORM_OPS'],
};

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'warning' | 'error';
}

export interface UncertainCommitState {
  kind: 'SALE' | 'RECEIPT';
  actionKey: string;
  referenceId: string;
  summary: string;
  payload: unknown;
}

interface PersistedWorkspace {
  storeConfig: StoreConfig;
  staff: StaffMember[];
  invitations: StaffInvitation[];
  medicines: Medicine[];
  batches: Batch[];
  movements: StockMovement[];
  counts: PhysicalCount[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  receipts: PurchaseReceipt[];
  supplierPayments: SupplierPayment[];
  sales: SaleRecord[];
  returns: ReturnRecord[];
  alerts: AlertItem[];
  monthlyMetrics: MonthlyMetric[];
  auditEvents: AuditEvent[];
  entitlements: StoreEntitlement[];
  supportRequests: SupportRequest[];
  saleDraft: SaleDraft;
  activeUserId: string;
  darkMode: boolean;
}

function getDefaultWorkspace(): PersistedWorkspace {
  return {
    storeConfig: INITIAL_STORE_CONFIG,
    staff: INITIAL_STAFF,
    invitations: INITIAL_INVITATIONS,
    medicines: INITIAL_MEDICINES,
    batches: INITIAL_BATCHES,
    movements: INITIAL_MOVEMENTS,
    counts: INITIAL_COUNTS,
    suppliers: INITIAL_SUPPLIERS,
    purchaseOrders: INITIAL_PURCHASE_ORDERS,
    receipts: INITIAL_RECEIPTS,
    supplierPayments: INITIAL_SUPPLIER_PAYMENTS,
    sales: INITIAL_SALES,
    returns: INITIAL_RETURNS,
    alerts: INITIAL_ALERTS,
    monthlyMetrics: INITIAL_MONTHLY_METRICS,
    auditEvents: INITIAL_AUDIT_EVENTS,
    entitlements: INITIAL_ENTITLEMENTS,
    supportRequests: INITIAL_SUPPORT_REQUESTS,
    saleDraft: INITIAL_SALE_DRAFT,
    activeUserId: 'USR-01',
    darkMode: false,
  };
}

function loadWorkspace(): PersistedWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultWorkspace();
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    const def = getDefaultWorkspace();
    return { ...def, ...parsed };
  } catch {
    return getDefaultWorkspace();
  }
}

export interface ActionResult {
  ok: boolean;
  message: string;
  reference?: string;
  uncertain?: boolean;
}

interface MedistockContextValue extends PersistedWorkspace {
  activeScreen: ScreenId;
  setActiveScreen: (screen: ScreenId) => void;
  activeUser: StaffMember;
  authenticated: boolean;
  sessionExpired: boolean;
  isOnline: boolean;
  simulateNextCommitFailure: boolean;
  setSimulateNextCommitFailure: (v: boolean) => void;
  toggleOnline: () => void;
  expireSession: () => void;
  reauthenticateSession: (userId?: string) => void;
  signOut: () => void;
  signInAsUser: (userId: string) => ActionResult;
  toggleDarkMode: () => void;
  can: (action: PermissionAction) => boolean;
  isStoreSuspended: boolean;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: 'success' | 'warning' | 'error') => void;
  dismissToast: (id: string) => void;
  uncertainCommit: UncertainCommitState | null;
  resolveUncertainCommit: (mode: 'CHECK_STATUS' | 'DISMISS') => void;
  // Navigation deep links
  inventoryInitialTab: 'batches' | 'catalog' | 'ledger' | 'counts' | 'quarantine';
  setInventoryInitialTab: (t: 'batches' | 'catalog' | 'ledger' | 'counts' | 'quarantine') => void;
  purchasesInitialTab: 'receive' | 'orders' | 'suppliers';
  setPurchasesInitialTab: (t: 'receive' | 'orders' | 'suppliers') => void;
  salesInitialTab: 'counter' | 'history';
  setSalesInitialTab: (t: 'counter' | 'history') => void;
  selectedPoIdForReceiving: string | null;
  setSelectedPoIdForReceiving: (id: string | null) => void;
  selectedBatchDetailId: string | null;
  setSelectedBatchDetailId: (id: string | null) => void;
  // Mutations
  updateStoreConfig: (patch: Partial<StoreConfig>) => ActionResult;
  addMedicine: (input: Omit<Medicine, 'id' | 'avgDailyNetObserved' | 'observedDays' | 'stockoutDays' | 'archived'>) => ActionResult;
  updateMedicine: (id: string, patch: Partial<Medicine>) => ActionResult;
  archiveMedicine: (id: string) => ActionResult;
  bulkImportMedicines: (rows: Array<{ brandName: string; genericName: string; strength: string; form: Medicine['form']; category: string; packLabel: string; packConversion: number; salePrice: number; minThreshold: number; sku: string; barcode: string }>) => ActionResult;
  recordOpeningBatch: (input: { medicineId: string; batchNumber: string; expiryRaw: string; qty: number; unitCost: number; mrp: number }) => ActionResult;
  quarantineOrReleaseBatch: (batchId: string, action: 'QUARANTINE' | 'RELEASE', reason: string) => ActionResult;
  disposeBatch: (batchId: string, reason: string) => ActionResult;
  toggleBatchRecall: (batchId: string, recall: boolean, reason: string) => ActionResult;
  submitPhysicalCount: (batchId: string, actualQty: number, reason: string) => ActionResult;
  reviewPhysicalCount: (countId: string, decision: 'APPROVE' | 'REJECT' | 'RECOUNT') => ActionResult;
  // Suppliers & Procurement
  addSupplier: (input: Omit<Supplier, 'id' | 'active' | 'payableBalance'>) => ActionResult;
  toggleSupplierActive: (supplierId: string) => ActionResult;
  recordSupplierPayment: (supplierId: string, amount: number, reference: string, type: 'PAYMENT' | 'CREDIT_ADJUSTMENT', notes: string) => ActionResult;
  createDraftPO: (input: { supplierId: string; expectedDate: string; lines: Array<{ medicineId: string; orderedQty: number; unitCostEstimate: number }>; notes?: string }) => ActionResult;
  markPOSent: (poId: string) => ActionResult;
  cancelPORemainder: (poId: string) => ActionResult;
  commitPurchaseReceipt: (input: {
    poId?: string;
    supplierId: string;
    supplierInvoiceRef: string;
    actionKey: string;
    lines: PurchaseReceiptLine[];
  }) => ActionResult;
  // Sales & Returns
  updateSaleDraft: (draft: SaleDraft) => void;
  commitSale: (actionKey: string) => ActionResult & { sale?: SaleRecord };
  voidSale: (saleId: string, reason: string) => ActionResult;
  createCustomerReturn: (input: { saleId: string; saleLineId: string; qty: number; reason: string; condition: ReturnRecord['condition'] }) => ActionResult;
  reviewCustomerReturn: (returnId: string, disposition: 'RELEASED_SELLABLE' | 'QUARANTINED' | 'DISPOSED', refundRef?: string) => ActionResult;
  createSupplierReturn: (input: { supplierId: string; batchId: string; qty: number; reason: string }) => ActionResult;
  // Alerts, Staff, Support & Ops
  acknowledgeAlert: (alertId: string) => ActionResult;
  inviteStaff: (name: string, email: string, role: UserRole) => ActionResult;
  acceptInvitation: (token: string) => ActionResult;
  toggleStaffActive: (staffId: string) => ActionResult;
  changeStaffRole: (staffId: string, role: UserRole) => ActionResult;
  createSupportRequest: (type: SupportRequest['type'], description: string) => ActionResult;
  toggleSupportConsent: (reqId: string, grant: boolean) => ActionResult;
  opsVerifyLicense: (storeId: string, paymentRef: string) => ActionResult;
  opsToggleSuspension: (storeId: string, suspend: boolean, reason: string) => ActionResult;
  opsResolveSupportRequest: (reqId: string, note: string) => ActionResult;
  resetDemoData: () => void;
}

const MedistockContext = createContext<MedistockContextValue | null>(null);

export const MedistockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedWorkspace>(() => loadWorkspace());
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [authenticated, setAuthenticated] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [simulateNextCommitFailure, setSimulateNextCommitFailure] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [uncertainCommit, setUncertainCommit] = useState<UncertainCommitState | null>(null);

  const [inventoryInitialTab, setInventoryInitialTab] = useState<'batches' | 'catalog' | 'ledger' | 'counts' | 'quarantine'>('batches');
  const [purchasesInitialTab, setPurchasesInitialTab] = useState<'receive' | 'orders' | 'suppliers'>('receive');
  const [salesInitialTab, setSalesInitialTab] = useState<'counter' | 'history'>('counter');
  const [selectedPoIdForReceiving, setSelectedPoIdForReceiving] = useState<string | null>('PO-219');
  const [selectedBatchDetailId, setSelectedBatchDetailId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  useEffect(() => {
    if (state.darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [state.darkMode]);

  const activeUser =
    state.staff.find((u) => u.id === state.activeUserId) || state.staff[0];

  const activeEntitlement = state.entitlements.find(
    (e) => e.storeId === state.storeConfig.storeId
  );
  const isStoreSuspended = activeEntitlement?.status === 'SUSPENDED';

  const pushToast = (text: string, tone: 'success' | 'warning' | 'error' = 'success') => {
    const id = `tst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const can = (action: PermissionAction): boolean => {
    if (!authenticated || !activeUser.active) return false;
    return ROLE_PERMISSIONS[activeUser.role].includes(action);
  };

  const makeAudit = (
    action: string,
    entity: string,
    outcome: AuditEvent['outcome'] = 'SUCCESS',
    reason?: string,
    scope: 'TENANT' | 'PLATFORM' = 'TENANT',
    storeId = state.storeConfig.storeId
  ): AuditEvent => ({
    id: `AUD-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    timestamp: new Date().toISOString(),
    correlationId: `REQ-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
    scope,
    storeId,
    actorName: activeUser.name,
    actorRole: activeUser.role,
    action,
    entity,
    outcome,
    reason,
  });

  const guardWrite = (permission: PermissionAction, allowWhenSuspended = false): string | null => {
    if (!authenticated) return 'Authentication required.';
    if (sessionExpired) return 'Session expired. Your draft is safely preserved—re-authenticate to commit.';
    if (!isOnline) return 'Offline mode active: commits are disabled to prevent split-brain stock state.';
    if (!activeUser.active) return 'Your user account is disabled.';
    if (!can(permission)) return `Permission denied for role ${activeUser.role} (${permission}).`;
    if (isStoreSuspended && !allowWhenSuspended) {
      return 'Store license is currently SUSPENDED. Transactions are blocked; historical exports remain available.';
    }
    return null;
  };

  const toggleOnline = () => {
    setIsOnline((prev) => {
      const next = !prev;
      pushToast(
        next ? 'Connection restored. Safe retry ready.' : 'Offline simulated: write commits disabled (FR-OPS-01).',
        next ? 'success' : 'warning'
      );
      return next;
    });
  };

  const expireSession = () => {
    setSessionExpired(true);
    pushToast('Session expired. Draft inputs remain preserved locally.', 'warning');
  };

  const reauthenticateSession = (userId?: string) => {
    setSessionExpired(false);
    if (userId) {
      const target = state.staff.find((s) => s.id === userId);
      if (target && target.active) {
        setState((prev) => ({
          ...prev,
          activeUserId: userId,
          auditEvents: [
            {
              id: `AUD-${Date.now()}`,
              timestamp: new Date().toISOString(),
              correlationId: `REQ-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
              scope: target.role === 'PLATFORM_OPS' ? 'PLATFORM' : 'TENANT',
              storeId: state.storeConfig.storeId,
              actorName: target.name,
              actorRole: target.role,
              action: 'SESSION_REAUTHENTICATED',
              entity: target.id,
              outcome: 'SUCCESS',
            },
            ...prev.auditEvents,
          ],
        }));
      }
    }
    setAuthenticated(true);
    pushToast('Session verified. Preserved draft restored.', 'success');
  };

  const signOut = () => {
    setAuthenticated(false);
    setSessionExpired(false);
  };

  const signInAsUser = (userId: string): ActionResult => {
    const user = state.staff.find((u) => u.id === userId);
    if (!user) return { ok: false, message: 'Invalid credentials.' };
    if (!user.active) return { ok: false, message: 'Account disabled by store owner.' };
    setState((prev) => ({
      ...prev,
      activeUserId: user.id,
      auditEvents: [
        {
          id: `AUD-${Date.now()}`,
          timestamp: new Date().toISOString(),
          correlationId: `REQ-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
          scope: user.role === 'PLATFORM_OPS' ? 'PLATFORM' : 'TENANT',
          storeId: prev.storeConfig.storeId,
          actorName: user.name,
          actorRole: user.role,
          action: 'USER_SIGN_IN',
          entity: user.email,
          outcome: 'SUCCESS',
        },
        ...prev.auditEvents,
      ],
    }));
    setAuthenticated(true);
    setSessionExpired(false);
    setActiveScreen(user.role === 'PLATFORM_OPS' ? 'ops' : user.role === 'COUNTER' ? 'sales' : 'dashboard');
    pushToast(`Signed in as ${user.name} (${user.role}).`);
    return { ok: true, message: 'Signed in.' };
  };

  const toggleDarkMode = () => {
    setState((prev) => ({ ...prev, darkMode: !prev.darkMode }));
  };

  const updateStoreConfig = (patch: Partial<StoreConfig>): ActionResult => {
    const err = guardWrite('MANAGE_SETTINGS');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    if (
      (patch.nearExpiryDays !== undefined && patch.nearExpiryDays < 0) ||
      (patch.defaultLeadDays !== undefined && patch.defaultLeadDays < 0) ||
      (patch.defaultSafetyDays !== undefined && patch.defaultSafetyDays < 0)
    ) {
      const msg = 'Thresholds cannot be negative (FR-SET-02).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    setState((prev) => ({
      ...prev,
      storeConfig: { ...prev.storeConfig, ...patch },
      auditEvents: [makeAudit('STORE_CONFIG_UPDATED', prev.storeConfig.storeId, 'SUCCESS', 'Updated store configuration & thresholds'), ...prev.auditEvents],
    }));
    pushToast('Store configuration & alert thresholds saved.');
    return { ok: true, message: 'Saved.' };
  };

  const addMedicine: MedistockContextValue['addMedicine'] = (input) => {
    const err = guardWrite('EDIT_CATALOG');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    if (!input.brandName.trim() || !input.strength.trim() || input.packConversion <= 0 || input.salePrice <= 0) {
      const msg = 'Brand name, strength, positive pack conversion, and positive sale price are required.';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const dup = state.medicines.find(
      (m) =>
        m.brandName.toLowerCase() === input.brandName.trim().toLowerCase() &&
        m.strength.toLowerCase() === input.strength.trim().toLowerCase()
    );
    if (dup) {
      const msg = `Duplicate identity warning: ${dup.brandName} (${dup.strength}) already exists in catalog.`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const newMed: Medicine = {
      ...input,
      id: `MED-${Date.now().toString().slice(-4)}`,
      avgDailyNetObserved: 0,
      observedDays: 0,
      stockoutDays: 0,
      archived: false,
    };
    setState((prev) => ({
      ...prev,
      medicines: [newMed, ...prev.medicines],
      auditEvents: [makeAudit('CATALOG_ITEM_CREATED', `${newMed.brandName} (${newMed.strength})`), ...prev.auditEvents],
    }));
    pushToast(`Added "${newMed.brandName}" to active store catalog.`);
    return { ok: true, message: 'Medicine added.', reference: newMed.id };
  };

  const updateMedicine = (id: string, patch: Partial<Medicine>): ActionResult => {
    const err = guardWrite('EDIT_CATALOG');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    if (patch.packConversion !== undefined && patch.packConversion <= 0) {
      return { ok: false, message: 'Pack conversion must be positive.' };
    }
    const hasStock = state.batches.some((b) => b.medicineId === id && b.onHandQty > 0);
    const existing = state.medicines.find((m) => m.id === id);
    if (existing && patch.packConversion && patch.packConversion !== existing.packConversion && hasStock) {
      const msg = 'Pack conversion cannot be changed while open batch stock exists. Create a new SKU or deplete stock first (FR-CAT-02).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    setState((prev) => ({
      ...prev,
      medicines: prev.medicines.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      auditEvents: [makeAudit('CATALOG_ITEM_UPDATED', id, 'SUCCESS', `Price/definition updated`), ...prev.auditEvents],
    }));
    pushToast('Catalog item updated.');
    return { ok: true, message: 'Updated.' };
  };

  const archiveMedicine = (id: string): ActionResult => {
    const err = guardWrite('ARCHIVE_CATALOG');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const unresolvedStock = state.batches
      .filter((b) => b.medicineId === id)
      .reduce((s, b) => s + b.onHandQty, 0);
    if (unresolvedStock > 0) {
      const msg = `Cannot archive: ${unresolvedStock} units of unresolved on-hand stock remain (FR-CAT-04).`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    setState((prev) => ({
      ...prev,
      medicines: prev.medicines.map((m) => (m.id === id ? { ...m, archived: !m.archived } : m)),
      auditEvents: [makeAudit('CATALOG_ITEM_ARCHIVED', id), ...prev.auditEvents],
    }));
    pushToast('Catalog archive status updated.');
    return { ok: true, message: 'Archived status updated.' };
  };

  const bulkImportMedicines: MedistockContextValue['bulkImportMedicines'] = (rows) => {
    const err = guardWrite('EDIT_CATALOG');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const added: Medicine[] = [];
    rows.forEach((r, idx) => {
      const dup = state.medicines.some(
        (m) => m.sku.toLowerCase() === r.sku.toLowerCase() || (m.brandName.toLowerCase() === r.brandName.toLowerCase() && m.strength.toLowerCase() === r.strength.toLowerCase())
      );
      if (!dup && r.brandName && r.packConversion > 0 && r.salePrice > 0) {
        added.push({
          ...r,
          id: `MED-IMP-${Date.now().toString().slice(-3)}-${idx}`,
          baseUnit: 'unit',
          avgDailyNetObserved: 0,
          observedDays: 0,
          stockoutDays: 0,
          archived: false,
        });
      }
    });
    setState((prev) => ({
      ...prev,
      medicines: [...added, ...prev.medicines],
      auditEvents: [makeAudit('CATALOG_BULK_IMPORT', `${added.length} SKUs imported`), ...prev.auditEvents],
    }));
    pushToast(`Imported ${added.length} validated medicines into catalog.`);
    return { ok: true, message: `Imported ${added.length} rows.` };
  };

  const recordOpeningBatch: MedistockContextValue['recordOpeningBatch'] = ({
    medicineId,
    batchNumber,
    expiryRaw,
    qty,
    unitCost,
    mrp,
  }) => {
    const err = guardWrite('EDIT_CATALOG');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const parsed = parseMonthOrDateExpiry(expiryRaw, state.storeConfig.expiryInterpretation);
    if (!parsed.valid) {
      const msg = 'Invalid expiry format. Use YYYY-MM-DD or MM/YYYY.';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    if (qty <= 0 || !batchNumber.trim()) {
      return { ok: false, message: 'Batch number and positive quantity required.' };
    }
    const conflict = state.batches.find(
      (b) => b.medicineId === medicineId && b.batchNumber.toLowerCase() === batchNumber.trim().toLowerCase()
    );
    if (conflict) {
      const msg =
        conflict.expiryDate !== parsed.isoDate
          ? `Conflicting expiry detected for existing batch ${conflict.batchNumber} (${conflict.expiryDate} vs ${parsed.isoDate}). Blocked for review (FR-INV-01).`
          : `Opening stock for batch ${conflict.batchNumber} already recorded (duplicate blocked, FR-INV-02).`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }

    const isExp = daysUntilDate(parsed.isoDate, APP_REFERENCE_DATE) < 0;
    const batchId = `BAT-${Date.now().toString().slice(-4)}`;
    const ref = `OPN-${Date.now().toString().slice(-5)}`;
    const newBatch: Batch = {
      id: batchId,
      medicineId,
      batchNumber: batchNumber.trim().toUpperCase(),
      expiryDate: parsed.isoDate,
      expiryInputLabel: parsed.label,
      onHandQty: qty,
      sellableQty: isExp ? 0 : qty,
      quarantinedQty: isExp ? qty : 0,
      disposedQty: 0,
      unitCost,
      mrp,
      quarantined: false,
      recalled: false,
      disposed: false,
      sourceRef: ref,
      createdAt: new Date().toISOString(),
    };
    const mov: StockMovement = {
      id: `MOV-${Date.now()}`,
      timestamp: new Date().toISOString(),
      medicineId,
      batchId,
      batchNumber: newBatch.batchNumber,
      type: 'OPENING',
      deltaQty: qty,
      resultingOnHand: qty,
      resultingSellable: newBatch.sellableQty,
      sourceRef: ref,
      actorName: activeUser.name,
      reason: 'Controlled opening stock entry',
    };
    setState((prev) => ({
      ...prev,
      batches: [newBatch, ...prev.batches],
      movements: [mov, ...prev.movements],
      auditEvents: [makeAudit('OPENING_STOCK_RECORDED', `${newBatch.batchNumber} (+${qty})`), ...prev.auditEvents],
    }));
    pushToast(`Opening batch ${newBatch.batchNumber} recorded (${ref}).`);
    return { ok: true, message: 'Opening stock recorded.', reference: ref };
  };

  const quarantineOrReleaseBatch = (batchId: string, action: 'QUARANTINE' | 'RELEASE', reason: string): ActionResult => {
    const err = guardWrite(action === 'QUARANTINE' ? 'QUARANTINE_SUBMIT' : 'QUARANTINE_RELEASE');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) return { ok: false, message: 'Batch not found.' };
    if (!reason.trim()) {
      const msg = 'Mandatory reason required for quarantine/release.';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    if (action === 'RELEASE') {
      if (daysUntilDate(batch.expiryDate, APP_REFERENCE_DATE) < 0) {
        const msg = 'Safety block: Expired stock cannot be released to sellable inventory (FR-INV-05).';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
      if (batch.recalled) {
        const msg = 'Safety block: Recalled stock cannot be released while recall is active.';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
    }

    const updatedBatch: Batch =
      action === 'QUARANTINE'
        ? {
            ...batch,
            quarantined: true,
            quarantineReason: reason.trim(),
            quarantinedQty: batch.onHandQty,
            sellableQty: 0,
          }
        : {
            ...batch,
            quarantined: false,
            quarantineReason: undefined,
            quarantinedQty: 0,
            sellableQty: batch.onHandQty,
          };

    const mov: StockMovement = {
      id: `MOV-${Date.now()}`,
      timestamp: new Date().toISOString(),
      medicineId: batch.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      type: action,
      deltaQty: 0,
      resultingOnHand: updatedBatch.onHandQty,
      resultingSellable: updatedBatch.sellableQty,
      sourceRef: `QRT-${Date.now().toString().slice(-4)}`,
      actorName: activeUser.name,
      reason: reason.trim(),
    };

    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batchId ? updatedBatch : b)),
      movements: [mov, ...prev.movements],
      auditEvents: [makeAudit(action === 'QUARANTINE' ? 'BATCH_QUARANTINED' : 'BATCH_RELEASED', batch.batchNumber, 'SUCCESS', reason), ...prev.auditEvents],
    }));

    pushToast(
      action === 'QUARANTINE'
        ? `Batch ${batch.batchNumber} quarantined and removed from sellable stock.`
        : `Batch ${batch.batchNumber} released to sellable stock (Audit logged).`
    );
    return { ok: true, message: 'Updated.' };
  };

  const disposeBatch = (batchId: string, reason: string): ActionResult => {
    const err = guardWrite('DISPOSE_STOCK');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch || batch.disposed || batch.onHandQty <= 0) {
      return { ok: false, message: 'Batch already disposed or zero on-hand.' };
    }
    const ref = `DSP-2026-${Math.floor(Math.random() * 900 + 100)}`;
    const qtyDisposed = batch.onHandQty;
    const updated: Batch = {
      ...batch,
      onHandQty: 0,
      sellableQty: 0,
      quarantinedQty: 0,
      disposedQty: batch.disposedQty + qtyDisposed,
      disposed: true,
    };
    const mov: StockMovement = {
      id: `MOV-${Date.now()}`,
      timestamp: new Date().toISOString(),
      medicineId: batch.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      type: 'DISPOSAL',
      deltaQty: -qtyDisposed,
      resultingOnHand: 0,
      resultingSellable: 0,
      sourceRef: ref,
      actorName: activeUser.name,
      reason: reason || 'Expired/non-sellable batch disposal write-off',
    };
    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batchId ? updated : b)),
      movements: [mov, ...prev.movements],
      alerts: prev.alerts.map((a) => (a.batchId === batchId ? { ...a, resolved: true } : a)),
      auditEvents: [makeAudit('BATCH_DISPOSED', `${batch.batchNumber} (-${qtyDisposed})`, 'SUCCESS', reason), ...prev.auditEvents],
    }));
    pushToast(`Expired batch ${batch.batchNumber} disposed · Ledger ID ${ref}.`);
    return { ok: true, message: 'Disposed.', reference: ref };
  };

  const toggleBatchRecall = (batchId: string, recall: boolean, reason: string): ActionResult => {
    const err = guardWrite('RECALL_MANAGE');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) return { ok: false, message: 'Batch not found.' };
    if (!reason.trim()) {
      const msg = 'Documented recall reference/review reason is required (FR-INV-08).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const isExp = daysUntilDate(batch.expiryDate, APP_REFERENCE_DATE) < 0;
    const updated: Batch = recall
      ? {
          ...batch,
          recalled: true,
          recallReference: reason.trim(),
          sellableQty: 0,
          quarantinedQty: batch.onHandQty,
        }
      : {
          ...batch,
          recalled: false,
          recallReference: undefined,
          sellableQty: isExp || batch.quarantined ? 0 : batch.onHandQty,
          quarantinedQty: isExp || batch.quarantined ? batch.onHandQty : 0,
        };

    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batchId ? updated : b)),
      alerts: recall
        ? [
            {
              id: `ALT-RCL-${Date.now()}`,
              kind: 'RECALL',
              severity: 'CRITICAL',
              medicineId: batch.medicineId,
              batchId: batch.id,
              title: `Batch ${batch.batchNumber} Recalled`,
              detail: `${batch.onHandQty} units immediately blocked · ${reason}`,
              createdAt: new Date().toISOString(),
              resolved: false,
            },
            ...prev.alerts,
          ]
        : prev.alerts.map((a) => (a.batchId === batchId && a.kind === 'RECALL' ? { ...a, resolved: true } : a)),
      auditEvents: [makeAudit(recall ? 'BATCH_RECALLED' : 'RECALL_RESOLVED', batch.batchNumber, 'SUCCESS', reason), ...prev.auditEvents],
    }));
    pushToast(
      recall
        ? `Batch ${batch.batchNumber} flagged as RECALLED and blocked from counter sale immediately.`
        : `Recall resolved for batch ${batch.batchNumber} after owner review.`
    );
    return { ok: true, message: 'Recall status updated.' };
  };

  const submitPhysicalCount = (batchId: string, actualQty: number, reason: string): ActionResult => {
    const err = guardWrite('SUBMIT_COUNT');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) return { ok: false, message: 'Batch not found.' };
    if (actualQty < 0 || !reason.trim()) {
      const msg = 'Non-negative actual count and mandatory reason required (FR-INV-04).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const countId = `CNT-2026-${Math.floor(Math.random() * 9000 + 1000)}`;
    const newCount: PhysicalCount = {
      id: countId,
      medicineId: batch.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expectedSnapshotQty: batch.onHandQty,
      actualCountQty: actualQty,
      varianceQty: actualQty - batch.onHandQty,
      reason: reason.trim(),
      submittedBy: activeUser.name,
      submittedAt: new Date().toISOString(),
      status: 'PENDING',
    };
    setState((prev) => ({
      ...prev,
      counts: [newCount, ...prev.counts],
      auditEvents: [makeAudit('COUNT_VARIANCE_SUBMITTED', `${countId} (${batch.batchNumber}: ${newCount.varianceQty})`, 'SUCCESS', reason), ...prev.auditEvents],
    }));
    pushToast(`Physical count variance submitted for owner approval (${countId}).`);
    return { ok: true, message: 'Submitted.', reference: countId };
  };

  const reviewPhysicalCount = (countId: string, decision: 'APPROVE' | 'REJECT' | 'RECOUNT'): ActionResult => {
    const err = guardWrite('APPROVE_COUNT');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const cnt = state.counts.find((c) => c.id === countId);
    if (!cnt) return { ok: false, message: 'Count record not found.' };
    const batch = state.batches.find((b) => b.id === cnt.batchId);
    if (!batch) return { ok: false, message: 'Batch not found.' };

    if (decision === 'RECOUNT' || decision === 'REJECT') {
      setState((prev) => ({
        ...prev,
        counts: prev.counts.map((c) =>
          c.id === countId
            ? {
                ...c,
                status: decision === 'RECOUNT' ? 'STALE' : 'REJECTED',
                reviewedBy: activeUser.name,
                reviewedAt: new Date().toISOString(),
              }
            : c
        ),
        auditEvents: [makeAudit('COUNT_VARIANCE_REJECTED', countId, 'SUCCESS', decision === 'RECOUNT' ? 'Recount requested with fresh snapshot' : 'Rejected by owner'), ...prev.auditEvents],
      }));
      pushToast(decision === 'RECOUNT' ? `Recount requested for ${cnt.batchNumber} with fresh snapshot.` : `Count variance ${countId} rejected.`);
      return { ok: true, message: 'Updated.' };
    }

    // Stale snapshot detection (FR-INV-04)
    if (batch.onHandQty !== cnt.expectedSnapshotQty) {
      setState((prev) => ({
        ...prev,
        counts: prev.counts.map((c) => (c.id === countId ? { ...c, status: 'STALE' } : c)),
        auditEvents: [makeAudit('COUNT_SNAPSHOT_STALE', countId, 'FAILED', `Expected ${cnt.expectedSnapshotQty}, current on-hand ${batch.onHandQty}`), ...prev.auditEvents],
      }));
      const msg = `Stale snapshot detected! Stock changed from ${cnt.expectedSnapshotQty} to ${batch.onHandQty} during review. Recount required (FR-INV-04).`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }

    const delta = cnt.actualCountQty - batch.onHandQty;
    const isBlocked = batch.quarantined || batch.recalled || daysUntilDate(batch.expiryDate, APP_REFERENCE_DATE) < 0;
    const updatedBatch: Batch = {
      ...batch,
      onHandQty: cnt.actualCountQty,
      sellableQty: isBlocked ? 0 : cnt.actualCountQty,
      quarantinedQty: isBlocked ? cnt.actualCountQty : 0,
    };
    const mov: StockMovement = {
      id: `MOV-${Date.now()}`,
      timestamp: new Date().toISOString(),
      medicineId: batch.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      type: 'COUNT_ADJ',
      deltaQty: delta,
      resultingOnHand: updatedBatch.onHandQty,
      resultingSellable: updatedBatch.sellableQty,
      sourceRef: cnt.id,
      actorName: activeUser.name,
      reason: `${cnt.reason} (Approved by ${activeUser.name})`,
    };
    const selfApprovedNote = cnt.submittedBy === activeUser.name ? 'Self-approved by store owner (logged)' : undefined;

    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batch.id ? updatedBatch : b)),
      movements: [mov, ...prev.movements],
      counts: prev.counts.map((c) =>
        c.id === countId
          ? { ...c, status: 'APPROVED', reviewedBy: activeUser.name, reviewedAt: new Date().toISOString() }
          : c
      ),
      auditEvents: [makeAudit('COUNT_VARIANCE_APPROVED', `${cnt.id} (delta ${delta})`, 'SUCCESS', selfApprovedNote || cnt.reason), ...prev.auditEvents],
    }));
    pushToast(`Count variance approved and ledger updated (${cnt.id}).`);
    return { ok: true, message: 'Approved.', reference: cnt.id };
  };

  const addSupplier: MedistockContextValue['addSupplier'] = (input) => {
    const err = guardWrite('EDIT_PO');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    if (!input.name.trim()) {
      return { ok: false, message: 'Supplier name required.' };
    }
    const newSup: Supplier = {
      ...input,
      id: `SUP-${Date.now().toString().slice(-4)}`,
      active: true,
      payableBalance: 0,
    };
    setState((prev) => ({
      ...prev,
      suppliers: [newSup, ...prev.suppliers],
      auditEvents: [makeAudit('SUPPLIER_CREATED', newSup.name), ...prev.auditEvents],
    }));
    pushToast(`Added supplier "${newSup.name}".`);
    return { ok: true, message: 'Added.' };
  };

  const toggleSupplierActive = (supplierId: string): ActionResult => {
    const err = guardWrite('EDIT_PO');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    setState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) => (s.id === supplierId ? { ...s, active: !s.active } : s)),
      auditEvents: [makeAudit('SUPPLIER_STATUS_CHANGED', supplierId), ...prev.auditEvents],
    }));
    pushToast('Supplier active status updated.');
    return { ok: true, message: 'Updated.' };
  };

  const recordSupplierPayment = (
    supplierId: string,
    amount: number,
    reference: string,
    type: 'PAYMENT' | 'CREDIT_ADJUSTMENT',
    notes: string
  ): ActionResult => {
    const err = guardWrite('RECORD_SUPPLIER_PAYMENT');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const sup = state.suppliers.find((s) => s.id === supplierId);
    if (!sup) return { ok: false, message: 'Supplier not found.' };
    if (amount <= 0 || !reference.trim()) {
      const msg = 'Positive amount and payment/credit reference required (FR-SUP-03).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    if (state.supplierPayments.some((p) => p.reference.toLowerCase() === reference.trim().toLowerCase())) {
      const msg = `Duplicate payment reference "${reference}" flagged and blocked.`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const pay: SupplierPayment = {
      id: `PAY-${Date.now().toString().slice(-4)}`,
      supplierId,
      supplierName: sup.name,
      amount,
      reference: reference.trim(),
      type,
      recordedAt: new Date().toISOString(),
      recordedBy: activeUser.name,
      notes,
    };
    setState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) =>
        s.id === supplierId ? { ...s, payableBalance: Math.max(0, s.payableBalance - amount) } : s
      ),
      supplierPayments: [pay, ...prev.supplierPayments],
      auditEvents: [makeAudit('SUPPLIER_PAYMENT_RECORDED', `${sup.name} (${reference})`), ...prev.auditEvents],
    }));
    pushToast(`Payment reference ${reference} recorded for ${sup.name}.`);
    return { ok: true, message: 'Recorded.', reference: pay.id };
  };

  const createDraftPO: MedistockContextValue['createDraftPO'] = ({ supplierId, expectedDate, lines, notes }) => {
    const err = guardWrite('EDIT_PO');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const sup = state.suppliers.find((s) => s.id === supplierId && s.active);
    if (!sup) {
      const msg = 'Active supplier is required to create a purchase order (FR-PUR-01).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const validLines = lines.filter((l) => l.orderedQty > 0);
    if (validLines.length === 0) {
      return { ok: false, message: 'At least one medicine line with positive quantity is required.' };
    }
    const poNumber = `PO-2026-${Math.floor(220 + Math.random() * 779)}`;
    const newPO: PurchaseOrder = {
      id: `PO-${Date.now().toString().slice(-4)}`,
      poNumber,
      supplierId: sup.id,
      supplierName: sup.name,
      status: 'DRAFT',
      expectedDate,
      createdAt: new Date().toISOString(),
      lines: validLines.map((l) => ({ ...l, receivedQty: 0 })),
      notes,
    };
    setState((prev) => ({
      ...prev,
      purchaseOrders: [newPO, ...prev.purchaseOrders],
      auditEvents: [makeAudit('PO_DRAFT_CREATED', `${poNumber} (${validLines.length} lines)`), ...prev.auditEvents],
    }));
    pushToast(`Draft ${poNumber} created with ${validLines.length} medicine lines.`);
    return { ok: true, message: 'PO Created.', reference: poNumber };
  };

  const markPOSent = (poId: string): ActionResult => {
    const err = guardWrite('EDIT_PO');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const po = state.purchaseOrders.find((p) => p.id === poId);
    if (!po) return { ok: false, message: 'PO not found.' };
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) =>
        p.id === poId
          ? { ...p, status: 'SENT', sentAt: new Date().toISOString(), sentBy: activeUser.name }
          : p
      ),
      auditEvents: [makeAudit('PO_MARKED_SENT', po.poNumber, 'SUCCESS', 'External handoff recorded (does not imply supplier acceptance)'), ...prev.auditEvents],
    }));
    pushToast(`${po.poNumber} marked as Sent externally.`);
    return { ok: true, message: 'Marked sent.' };
  };

  const cancelPORemainder = (poId: string): ActionResult => {
    const err = guardWrite('EDIT_PO');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const po = state.purchaseOrders.find((p) => p.id === poId);
    if (!po) return { ok: false, message: 'PO not found.' };
    const hasReceived = po.lines.some((l) => l.receivedQty > 0);
    const nextStatus = hasReceived ? 'CLOSED' : 'CANCELLED';
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? { ...p, status: nextStatus } : p)),
      auditEvents: [makeAudit('PO_REMAINDER_CLOSED', po.poNumber, 'SUCCESS', `Status set to ${nextStatus}; received stock preserved`), ...prev.auditEvents],
    }));
    pushToast(`${po.poNumber} unreceived remainder closed (${nextStatus}). Received stock preserved.`);
    return { ok: true, message: 'Closed.' };
  };

  const commitPurchaseReceipt: MedistockContextValue['commitPurchaseReceipt'] = ({
    poId,
    supplierId,
    supplierInvoiceRef,
    actionKey,
    lines,
  }) => {
    const err = guardWrite('POST_RECEIPT');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    // Idempotency check (FR-PUR-05)
    const existingAction = state.receipts.find((r) => r.actionKey === actionKey);
    if (existingAction) {
      pushToast(`Idempotent retry: returned existing receipt ${existingAction.receiptNumber}.`);
      return { ok: true, message: 'Returned existing receipt.', reference: existingAction.receiptNumber };
    }

    const sup = state.suppliers.find((s) => s.id === supplierId);
    if (!sup) return { ok: false, message: 'Supplier not found.' };

    const normalized = supplierInvoiceRef.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!normalized) {
      const msg = 'Supplier invoice reference is required.';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    // FR-PUR-06 duplicate supplier invoice detection
    const dupInvoice = state.receipts.find(
      (r) => r.supplierId === supplierId && r.normalizedInvoiceRef === normalized && r.status === 'POSTED'
    );
    if (dupInvoice) {
      const msg = `Duplicate supplier invoice blocked! ${supplierInvoiceRef} was already posted as ${dupInvoice.receiptNumber} (FR-PUR-06).`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }

    if (simulateNextCommitFailure) {
      setSimulateNextCommitFailure(false);
      const receiptNum = `PUR-2026-0${Math.floor(242 + state.receipts.length)}`;
      setUncertainCommit({
        kind: 'RECEIPT',
        actionKey,
        referenceId: receiptNum,
        summary: `Receipt for ${sup.name} · Invoice ${supplierInvoiceRef}`,
        payload: { poId, supplierId, supplierInvoiceRef, actionKey, lines },
      });
      const msg = 'Network loss simulated after commit request! No partial stock mutated. Check action status to safely recover.';
      pushToast(msg, 'warning');
      return { ok: false, message: msg, uncertain: true };
    }

    // Validate lines
    for (const line of lines) {
      if (!line.batchNumber.trim()) {
        const msg = 'All received lines require a batch number.';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
      if (line.acceptedQty < 0 || line.quarantinedQty < 0 || line.rejectedQty < 0 || line.unitCost < 0) {
        const msg = 'Quantities and unit costs cannot be negative.';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
      const parsedExp = parseMonthOrDateExpiry(line.expiryLabel, state.storeConfig.expiryInterpretation);
      if (!parsedExp.valid) {
        const msg = `Invalid expiry format "${line.expiryLabel}" for batch ${line.batchNumber}.`;
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
    }

    const receiptNumber = `PUR-2026-0${Math.floor(242 + state.receipts.length)}`;
    const po = poId ? state.purchaseOrders.find((p) => p.id === poId) : undefined;
    const nowIso = new Date().toISOString();
    const invoiceTotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);

    const newReceipt: PurchaseReceipt = {
      id: `REC-${Date.now()}`,
      receiptNumber,
      poId: po?.id,
      poNumber: po?.poNumber,
      supplierId,
      supplierName: sup.name,
      supplierInvoiceRef: supplierInvoiceRef.trim(),
      normalizedInvoiceRef: normalized,
      invoiceTotal,
      status: 'POSTED',
      actionKey,
      committedAt: nowIso,
      committedBy: activeUser.name,
      lines,
    };

    const nextBatches = [...state.batches];
    const nextMovements = [...state.movements];
    let totalAccepted = 0;
    let totalQuarantined = 0;

    lines.forEach((line, idx) => {
      const parsedExp = parseMonthOrDateExpiry(line.expiryLabel, state.storeConfig.expiryInterpretation);
      const isExp = daysUntilDate(parsedExp.isoDate, APP_REFERENCE_DATE) < 0;
      const acceptedSellable = isExp ? 0 : line.acceptedQty;
      const quarantinedUnits = line.quarantinedQty + (isExp ? line.acceptedQty : 0);
      totalAccepted += acceptedSellable;
      totalQuarantined += quarantinedUnits;

      if (acceptedSellable > 0) {
        const bId = `BAT-${Date.now().toString().slice(-4)}-${idx}A`;
        const b: Batch = {
          id: bId,
          medicineId: line.medicineId,
          batchNumber: line.batchNumber.trim().toUpperCase(),
          expiryDate: parsedExp.isoDate,
          expiryInputLabel: parsedExp.label,
          onHandQty: acceptedSellable,
          sellableQty: acceptedSellable,
          quarantinedQty: 0,
          disposedQty: 0,
          unitCost: line.unitCost,
          mrp: state.medicines.find((m) => m.id === line.medicineId)?.salePrice || line.unitCost * 1.25,
          quarantined: false,
          recalled: false,
          disposed: false,
          sourceRef: receiptNumber,
          createdAt: nowIso,
        };
        nextBatches.unshift(b);
        nextMovements.unshift({
          id: `MOV-${Date.now()}-${idx}A`,
          timestamp: nowIso,
          medicineId: line.medicineId,
          batchId: bId,
          batchNumber: b.batchNumber,
          type: 'RECEIPT',
          deltaQty: acceptedSellable,
          resultingOnHand: acceptedSellable,
          resultingSellable: acceptedSellable,
          sourceRef: receiptNumber,
          actorName: activeUser.name,
          reason: `${sup.name} Invoice ${supplierInvoiceRef}`,
        });
      }

      if (quarantinedUnits > 0) {
        const qId = `BAT-${Date.now().toString().slice(-4)}-${idx}Q`;
        const qb: Batch = {
          id: qId,
          medicineId: line.medicineId,
          batchNumber: `${line.batchNumber.trim().toUpperCase()}-DMG`,
          expiryDate: parsedExp.isoDate,
          expiryInputLabel: parsedExp.label,
          onHandQty: quarantinedUnits,
          sellableQty: 0,
          quarantinedQty: quarantinedUnits,
          disposedQty: 0,
          unitCost: line.unitCost,
          mrp: state.medicines.find((m) => m.id === line.medicineId)?.salePrice || line.unitCost * 1.25,
          quarantined: true,
          quarantineReason: 'Damaged/expired at receiving',
          recalled: false,
          disposed: false,
          sourceRef: receiptNumber,
          createdAt: nowIso,
        };
        nextBatches.unshift(qb);
        nextMovements.unshift({
          id: `MOV-${Date.now()}-${idx}Q`,
          timestamp: nowIso,
          medicineId: line.medicineId,
          batchId: qId,
          batchNumber: qb.batchNumber,
          type: 'QUARANTINE',
          deltaQty: quarantinedUnits,
          resultingOnHand: quarantinedUnits,
          resultingSellable: 0,
          sourceRef: receiptNumber,
          actorName: activeUser.name,
          reason: 'Quarantined at receiving (non-sellable)',
        });
      }
    });

    // Update PO if linked
    const nextPOs = state.purchaseOrders.map((p) => {
      if (p.id !== poId) return p;
      const updatedLines = p.lines.map((pl) => {
        const recLine = lines.find((rl) => rl.medicineId === pl.medicineId);
        const recTotal = recLine ? recLine.acceptedQty + recLine.quarantinedQty : 0;
        return { ...pl, receivedQty: pl.receivedQty + recTotal };
      });
      const allComplete = updatedLines.every((l) => l.receivedQty >= l.orderedQty);
      return {
        ...p,
        lines: updatedLines,
        status: allComplete ? ('CLOSED' as const) : ('PARTIAL' as const),
      };
    });

    // Update alerts if stock replenished
    const nextAlerts = state.alerts.map((a) => {
      if ((a.kind === 'STOCKOUT' || a.kind === 'LOW_STOCK') && lines.some((l) => l.medicineId === a.medicineId && l.acceptedQty > 0)) {
        const med = state.medicines.find((m) => m.id === a.medicineId);
        const newSellable = nextBatches
          .filter((b) => b.medicineId === a.medicineId && isBatchEligibleForSale(b))
          .reduce((s, b) => s + b.sellableQty, 0);
        if (med && newSellable > med.minThreshold) {
          return { ...a, resolved: true };
        }
      }
      return a;
    });

    setState((prev) => ({
      ...prev,
      batches: nextBatches,
      movements: nextMovements,
      receipts: [newReceipt, ...prev.receipts],
      purchaseOrders: nextPOs,
      suppliers: prev.suppliers.map((s) =>
        s.id === supplierId ? { ...s, payableBalance: s.payableBalance + invoiceTotal } : s
      ),
      alerts: nextAlerts,
      auditEvents: [
        makeAudit('RECEIPT_COMMITTED', `${receiptNumber} (Inv ${supplierInvoiceRef})`, 'SUCCESS', `${totalAccepted} sellable, ${totalQuarantined} quarantined`),
        ...prev.auditEvents,
      ],
    }));

    pushToast(`Receipt ${supplierInvoiceRef} committed atomically (${receiptNumber}). ${totalAccepted} sellable, ${totalQuarantined} quarantined.`);
    return { ok: true, message: 'Committed.', reference: receiptNumber };
  };

  const updateSaleDraft = (draft: SaleDraft) => {
    setState((prev) => ({ ...prev, saleDraft: { ...draft, updatedAt: new Date().toISOString() } }));
  };

  const commitSale: MedistockContextValue['commitSale'] = (actionKey) => {
    const err = guardWrite('MAKE_SALE');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }

    const existing = state.sales.find((s) => s.actionKey === actionKey);
    if (existing) {
      pushToast(`Idempotent retry: recovered existing receipt ${existing.receiptNumber}.`);
      return { ok: true, message: 'Recovered existing receipt.', reference: existing.receiptNumber, sale: existing };
    }

    if (state.saleDraft.lines.length === 0) {
      const msg = 'Add at least one medicine line to commit a sale.';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }

    if (simulateNextCommitFailure) {
      setSimulateNextCommitFailure(false);
      const pendingReceipt = `SAL-2026-0${915 + state.sales.length - 2}`;
      setUncertainCommit({
        kind: 'SALE',
        actionKey,
        referenceId: pendingReceipt,
        summary: `Counter sale draft (${state.saleDraft.lines.length} lines · ${state.saleDraft.paymentMode})`,
        payload: { actionKey },
      });
      const msg = 'Uncertain commit: connection dropped during sale commit. No partial deduction occurred. Check action status before retrying (FR-OPS-01).';
      pushToast(msg, 'warning');
      return { ok: false, message: msg, uncertain: true };
    }

    // Revalidate all lines atomically against current batch eligibility (FR-SAL-03)
    const nextBatches = [...state.batches];
    const saleLines: SaleRecord['lines'] = [];
    let subtotal = 0;
    let discountAmount = 0;
    let taxAmount = 0;

    for (const dLine of state.saleDraft.lines) {
      const med = state.medicines.find((m) => m.id === dLine.medicineId);
      const bIndex = nextBatches.findIndex((b) => b.id === dLine.batchId);
      const batch = bIndex >= 0 ? nextBatches[bIndex] : undefined;

      if (!med || !batch) {
        return { ok: false, message: 'Selected medicine or batch no longer exists.' };
      }
      if (dLine.qty <= 0 || !Number.isInteger(dLine.qty)) {
        const msg = `Invalid quantity for ${med.brandName}. Positive integer required.`;
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
      if (dLine.discountPct < 0 || dLine.discountPct > state.storeConfig.maxCounterDiscountPct) {
        const msg = `Unauthorized discount (${dLine.discountPct}%) on ${med.brandName}. Store limit is ${state.storeConfig.maxCounterDiscountPct}% (FR-SAL-04).`;
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
      if (!isBatchEligibleForSale(batch, APP_REFERENCE_DATE)) {
        const msg = `Commit blocked: Batch ${batch.batchNumber} (${med.brandName}) is expired, quarantined, or recalled (FR-SAL-03).`;
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
      if (batch.sellableQty < dLine.qty) {
        const msg = `Insufficient sellable stock for ${med.brandName} batch ${batch.batchNumber} (Available: ${batch.sellableQty}, Requested: ${dLine.qty}).`;
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }

      const lineGross = med.salePrice * dLine.qty;
      const lineDisc = Number(((lineGross * dLine.discountPct) / 100).toFixed(2));
      const lineTax = Number((((lineGross - lineDisc) * state.storeConfig.taxRatePct) / 100).toFixed(2));
      const lineTotal = Number((lineGross - lineDisc + lineTax).toFixed(2));

      subtotal += lineGross;
      discountAmount += lineDisc;
      taxAmount += lineTax;

      nextBatches[bIndex] = {
        ...batch,
        onHandQty: batch.onHandQty - dLine.qty,
        sellableQty: batch.sellableQty - dLine.qty,
      };

      saleLines.push({
        id: `SL-${Date.now()}-${saleLines.length}`,
        medicineId: med.id,
        medicineName: med.brandName,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        expiryDate: batch.expiryDate,
        qty: dLine.qty,
        returnedQty: 0,
        unitPrice: med.salePrice,
        discountPct: dLine.discountPct,
        taxPct: state.storeConfig.taxRatePct,
        lineTotal,
        fefoOverridden: Boolean(dLine.overrideReason),
        overrideReason: dLine.overrideReason,
      });
    }

    const receiptNumber = `SAL-2026-0${915 + Math.max(0, state.sales.length - 2)}`;
    const nowIso = new Date().toISOString();
    const netTotal = Number((subtotal - discountAmount + taxAmount).toFixed(2));

    const newSale: SaleRecord = {
      id: `SAL-${Date.now()}`,
      receiptNumber,
      storeNameSnapshot: state.storeConfig.storeName,
      storeGstinSnapshot: state.storeConfig.gstin,
      paymentMode: state.saleDraft.paymentMode,
      subtotal: Number(subtotal.toFixed(2)),
      discountAmount: Number(discountAmount.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      netTotal,
      status: 'POSTED',
      actionKey,
      committedAt: nowIso,
      committedBy: activeUser.name,
      lines: saleLines,
    };

    const newMovements: StockMovement[] = saleLines.map((sl, idx) => {
      const updatedBatch = nextBatches.find((b) => b.id === sl.batchId)!;
      return {
        id: `MOV-${Date.now()}-${idx}`,
        timestamp: nowIso,
        medicineId: sl.medicineId,
        batchId: sl.batchId,
        batchNumber: sl.batchNumber,
        type: 'SALE',
        deltaQty: -sl.qty,
        resultingOnHand: updatedBatch.onHandQty,
        resultingSellable: updatedBatch.sellableQty,
        sourceRef: receiptNumber,
        actorName: activeUser.name,
        reason: sl.fefoOverridden ? `FEFO override: ${sl.overrideReason}` : 'Counter sale FEFO allocation',
      };
    });

    // Check if any physical count became stale
    const nextCounts = state.counts.map((c) => {
      const touched = nextBatches.find((b) => b.id === c.batchId);
      if (c.status === 'PENDING' && touched && touched.onHandQty !== c.expectedSnapshotQty) {
        return { ...c, status: 'STALE' as const };
      }
      return c;
    });

    // Trigger low-stock/stockout alerts if needed
    const nextAlerts = [...state.alerts];
    saleLines.forEach((sl) => {
      const med = state.medicines.find((m) => m.id === sl.medicineId);
      if (!med) return;
      const remSellable = nextBatches
        .filter((b) => b.medicineId === med.id && isBatchEligibleForSale(b))
        .reduce((s, b) => s + b.sellableQty, 0);
      if (remSellable <= med.minThreshold) {
        const exists = nextAlerts.some((a) => !a.resolved && a.medicineId === med.id && (a.kind === 'LOW_STOCK' || a.kind === 'STOCKOUT'));
        if (!exists) {
          nextAlerts.unshift({
            id: `ALT-${Date.now()}-${med.id}`,
            kind: remSellable === 0 ? 'STOCKOUT' : 'LOW_STOCK',
            severity: remSellable === 0 ? 'CRITICAL' : 'WARNING',
            medicineId: med.id,
            title: `${med.brandName} · ${remSellable === 0 ? 'Zero Sellable Stock' : `Below Min (${remSellable}/${med.minThreshold})`}`,
            detail: `Triggered by sale ${receiptNumber}`,
            createdAt: nowIso,
            resolved: false,
          });
        }
      }
    });

    setState((prev) => ({
      ...prev,
      batches: nextBatches,
      movements: [...newMovements, ...prev.movements],
      sales: [newSale, ...prev.sales],
      counts: nextCounts,
      alerts: nextAlerts,
      saleDraft: {
        draftId: `DFT-${Date.now().toString().slice(-4)}`,
        paymentMode: prev.saleDraft.paymentMode,
        lines: [],
        updatedAt: nowIso,
      },
      auditEvents: [makeAudit('SALE_COMMITTED', `${receiptNumber} (${saleLines.length} lines · ₹${netTotal})`), ...prev.auditEvents],
    }));

    pushToast(`Sale ${receiptNumber} committed atomically · Receipt ready.`);
    return { ok: true, message: 'Sale committed.', reference: receiptNumber, sale: newSale };
  };

  const voidSale = (saleId: string, reason: string): ActionResult => {
    const err = guardWrite('VOID_SALE');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const sale = state.sales.find((s) => s.id === saleId);
    if (!sale || sale.status === 'VOIDED') {
      return { ok: false, message: 'Sale not found or already voided.' };
    }
    if (!reason.trim()) {
      const msg = 'Mandatory reason required to void a committed sale (FR-SAL-07).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }

    const nowIso = new Date().toISOString();
    const nextBatches = [...state.batches];
    const revMovements: StockMovement[] = [];

    // Returned units undergo quarantine inspection before sellable release (FR-SAL-07)
    sale.lines.forEach((sl, idx) => {
      const qtyToReverse = sl.qty - sl.returnedQty;
      if (qtyToReverse <= 0) return;
      const bIdx = nextBatches.findIndex((b) => b.id === sl.batchId);
      if (bIdx >= 0) {
        const b = nextBatches[bIdx];
        nextBatches[bIdx] = {
          ...b,
          onHandQty: b.onHandQty + qtyToReverse,
          quarantined: true,
          quarantineReason: `Voided sale ${sale.receiptNumber} awaiting inspection`,
          quarantinedQty: b.onHandQty + qtyToReverse,
          sellableQty: 0,
        };
        revMovements.push({
          id: `MOV-VOID-${Date.now()}-${idx}`,
          timestamp: nowIso,
          medicineId: sl.medicineId,
          batchId: sl.batchId,
          batchNumber: sl.batchNumber,
          type: 'SALE_VOID',
          deltaQty: qtyToReverse,
          resultingOnHand: nextBatches[bIdx].onHandQty,
          resultingSellable: 0,
          sourceRef: `${sale.receiptNumber}-REV`,
          actorName: activeUser.name,
          reason: `Void reversal (Quarantined for inspection): ${reason}`,
        });
      }
    });

    setState((prev) => ({
      ...prev,
      batches: nextBatches,
      movements: [...revMovements, ...prev.movements],
      sales: prev.sales.map((s) =>
        s.id === saleId
          ? { ...s, status: 'VOIDED', voidReason: reason.trim(), voidedBy: activeUser.name, voidedAt: nowIso }
          : s
      ),
      auditEvents: [makeAudit('SALE_VOIDED', sale.receiptNumber, 'SUCCESS', reason.trim()), ...prev.auditEvents],
    }));
    pushToast(`Sale ${sale.receiptNumber} voided via linked reversal. Units placed in inspection quarantine.`);
    return { ok: true, message: 'Voided.' };
  };

  const createCustomerReturn: MedistockContextValue['createCustomerReturn'] = ({
    saleId,
    saleLineId,
    qty,
    reason,
    condition,
  }) => {
    const err = guardWrite('DRAFT_RETURN');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const sale = state.sales.find((s) => s.id === saleId);
    const line = sale?.lines.find((l) => l.id === saleLineId);
    if (!sale || !line) return { ok: false, message: 'Original sale line not found.' };
    const remainingReturnable = line.qty - line.returnedQty;
    if (qty <= 0 || qty > remainingReturnable) {
      const msg = `Return quantity (${qty}) cannot exceed remaining returnable quantity (${remainingReturnable}) (FR-RET-01).`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    if (!reason.trim()) {
      return { ok: false, message: 'Return reason is required.' };
    }

    const retNumber = `RET-2026-00${32 + state.returns.length}`;
    const nowIso = new Date().toISOString();
    const retAmount = Number(((line.lineTotal / line.qty) * qty).toFixed(2));
    const newRet: ReturnRecord = {
      id: `RET-${Date.now()}`,
      returnNumber: retNumber,
      kind: 'CUSTOMER_RETURN',
      saleId: sale.id,
      receiptNumber: sale.receiptNumber,
      medicineId: line.medicineId,
      medicineName: line.medicineName,
      batchId: line.batchId,
      batchNumber: line.batchNumber,
      qty,
      amount: retAmount,
      reason: reason.trim(),
      condition,
      disposition: 'PENDING_REVIEW', // Defaults to quarantine pending owner review (FR-RET-02)
      refundRef: `RFND-${retNumber}`,
      createdBy: activeUser.name,
      createdAt: nowIso,
    };

    // Update sale line returnedQty and quarantine batch units (no automatic sellable restock!)
    const nextBatches = state.batches.map((b) =>
      b.id === line.batchId
        ? { ...b, onHandQty: b.onHandQty + qty, quarantinedQty: b.quarantinedQty + qty }
        : b
    );
    const updatedBatch = nextBatches.find((b) => b.id === line.batchId)!;
    const mov: StockMovement = {
      id: `MOV-${Date.now()}`,
      timestamp: nowIso,
      medicineId: line.medicineId,
      batchId: line.batchId,
      batchNumber: line.batchNumber,
      type: 'CUSTOMER_RETURN',
      deltaQty: qty,
      resultingOnHand: updatedBatch.onHandQty,
      resultingSellable: updatedBatch.sellableQty,
      sourceRef: retNumber,
      actorName: activeUser.name,
      reason: `Customer return (${condition}) — quarantined pending owner disposition`,
    };

    setState((prev) => ({
      ...prev,
      batches: nextBatches,
      movements: [mov, ...prev.movements],
      returns: [newRet, ...prev.returns],
      sales: prev.sales.map((s) => {
        if (s.id !== saleId) return s;
        const updatedLines = s.lines.map((l) =>
          l.id === saleLineId ? { ...l, returnedQty: l.returnedQty + qty } : l
        );
        const allReturned = updatedLines.every((l) => l.returnedQty >= l.qty);
        return {
          ...s,
          lines: updatedLines,
          status: allReturned ? 'RETURNED' : 'PARTIALLY_RETURNED',
        };
      }),
      auditEvents: [makeAudit('CUSTOMER_RETURN_CREATED', `${retNumber} (${sale.receiptNumber})`, 'SUCCESS', 'Placed in quarantine pending review'), ...prev.auditEvents],
    }));

    pushToast(`Customer return ${retNumber} recorded for ${sale.receiptNumber} (defaulted to Quarantine pending owner review).`);
    return { ok: true, message: 'Return drafted.', reference: retNumber };
  };

  const reviewCustomerReturn = (
    returnId: string,
    disposition: 'RELEASED_SELLABLE' | 'QUARANTINED' | 'DISPOSED',
    refundRef?: string
  ): ActionResult => {
    const err = guardWrite('APPROVE_RETURN');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const ret = state.returns.find((r) => r.id === returnId);
    const batch = ret ? state.batches.find((b) => b.id === ret.batchId) : undefined;
    if (!ret || !batch) return { ok: false, message: 'Return or batch not found.' };

    if (disposition === 'RELEASED_SELLABLE') {
      if (daysUntilDate(batch.expiryDate, APP_REFERENCE_DATE) < 0 || batch.recalled || ret.condition === 'EXPIRED' || ret.condition === 'RECALLED') {
        const msg = 'Safety block: Expired or recalled returned stock cannot be released to sellable stock (FR-RET-02).';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
    }

    const nowIso = new Date().toISOString();
    let updatedBatch = { ...batch };
    let mov: StockMovement | null = null;

    if (disposition === 'RELEASED_SELLABLE') {
      updatedBatch = {
        ...batch,
        quarantined: false,
        quarantinedQty: Math.max(0, batch.quarantinedQty - ret.qty),
        sellableQty: batch.sellableQty + ret.qty,
      };
      mov = {
        id: `MOV-${Date.now()}`,
        timestamp: nowIso,
        medicineId: ret.medicineId,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        type: 'RELEASE',
        deltaQty: 0,
        resultingOnHand: updatedBatch.onHandQty,
        resultingSellable: updatedBatch.sellableQty,
        sourceRef: ret.returnNumber,
        actorName: activeUser.name,
        reason: 'Owner approved return release to sellable stock',
      };
    } else if (disposition === 'DISPOSED') {
      updatedBatch = {
        ...batch,
        onHandQty: Math.max(0, batch.onHandQty - ret.qty),
        quarantinedQty: Math.max(0, batch.quarantinedQty - ret.qty),
        disposedQty: batch.disposedQty + ret.qty,
      };
      mov = {
        id: `MOV-${Date.now()}`,
        timestamp: nowIso,
        medicineId: ret.medicineId,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        type: 'DISPOSAL',
        deltaQty: -ret.qty,
        resultingOnHand: updatedBatch.onHandQty,
        resultingSellable: updatedBatch.sellableQty,
        sourceRef: ret.returnNumber,
        actorName: activeUser.name,
        reason: 'Owner approved disposal of damaged customer return',
      };
    }

    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batch.id ? updatedBatch : b)),
      movements: mov ? [mov, ...prev.movements] : prev.movements,
      returns: prev.returns.map((r) =>
        r.id === returnId
          ? {
              ...r,
              disposition,
              refundRef: refundRef || r.refundRef,
              reviewedBy: activeUser.name,
              reviewedAt: nowIso,
            }
          : r
      ),
      auditEvents: [makeAudit('CUSTOMER_RETURN_DISPOSITION', `${ret.returnNumber} → ${disposition}`, 'SUCCESS', refundRef), ...prev.auditEvents],
    }));
    pushToast(`Return ${ret.returnNumber} dispositioned as ${disposition}.`);
    return { ok: true, message: 'Disposition saved.' };
  };

  const createSupplierReturn: MedistockContextValue['createSupplierReturn'] = ({
    supplierId,
    batchId,
    qty,
    reason,
  }) => {
    const err = guardWrite('APPROVE_RETURN');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const sup = state.suppliers.find((s) => s.id === supplierId);
    const batch = state.batches.find((b) => b.id === batchId);
    const med = batch ? state.medicines.find((m) => m.id === batch.medicineId) : undefined;
    if (!sup || !batch || !med) return { ok: false, message: 'Supplier or batch not found.' };
    if (qty <= 0 || qty > batch.onHandQty) {
      const msg = `Invalid return quantity. Available batch on-hand is ${batch.onHandQty}.`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }

    const retNumber = `SRET-2026-00${32 + state.returns.length}`;
    const nowIso = new Date().toISOString();
    const amount = Number((batch.unitCost * qty).toFixed(2));
    const sellableDeduct = Math.min(batch.sellableQty, qty);
    const quarDeduct = qty - sellableDeduct;
    const updatedBatch: Batch = {
      ...batch,
      onHandQty: batch.onHandQty - qty,
      sellableQty: batch.sellableQty - sellableDeduct,
      quarantinedQty: Math.max(0, batch.quarantinedQty - quarDeduct),
    };

    const newRet: ReturnRecord = {
      id: `RET-${Date.now()}`,
      returnNumber: retNumber,
      kind: 'SUPPLIER_RETURN',
      supplierId: sup.id,
      supplierName: sup.name,
      medicineId: med.id,
      medicineName: med.brandName,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      qty,
      amount,
      reason,
      condition: batch.quarantined ? 'DAMAGED_PACK' : 'EXPIRED',
      disposition: 'DISPATCHED_SUPPLIER',
      createdBy: activeUser.name,
      createdAt: nowIso,
      reviewedBy: activeUser.name,
      reviewedAt: nowIso,
    };

    const mov: StockMovement = {
      id: `MOV-${Date.now()}`,
      timestamp: nowIso,
      medicineId: med.id,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      type: 'SUPPLIER_RETURN',
      deltaQty: -qty,
      resultingOnHand: updatedBatch.onHandQty,
      resultingSellable: updatedBatch.sellableQty,
      sourceRef: retNumber,
      actorName: activeUser.name,
      reason: `Dispatched to ${sup.name}: ${reason}`,
    };

    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batch.id ? updatedBatch : b)),
      movements: [mov, ...prev.movements],
      returns: [newRet, ...prev.returns],
      suppliers: prev.suppliers.map((s) =>
        s.id === sup.id ? { ...s, payableBalance: Math.max(0, s.payableBalance - amount) } : s
      ),
      auditEvents: [makeAudit('SUPPLIER_RETURN_DISPATCHED', `${retNumber} → ${sup.name}`, 'SUCCESS', reason), ...prev.auditEvents],
    }));

    pushToast(`Supplier return ${retNumber} dispatched to ${sup.name}. Payable credit adjusted by ₹${amount}.`);
    return { ok: true, message: 'Dispatched.', reference: retNumber };
  };

  const acknowledgeAlert = (alertId: string): ActionResult => {
    const err = guardWrite('ACK_ALERT');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) =>
        a.id === alertId
          ? { ...a, acknowledgedBy: activeUser.name, acknowledgedAt: new Date().toISOString() }
          : a
      ),
      auditEvents: [makeAudit('ALERT_ACKNOWLEDGED', alertId, 'SUCCESS', 'Sale blocks remain active for expired/recalled stock'), ...prev.auditEvents],
    }));
    pushToast('Alert acknowledged with actor & timestamp. Sale blocks remain active.');
    return { ok: true, message: 'Acknowledged.' };
  };

  const inviteStaff = (name: string, email: string, role: UserRole): ActionResult => {
    const err = guardWrite('MANAGE_SETTINGS');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    if (!name.trim() || !email.trim()) {
      return { ok: false, message: 'Name and email are required.' };
    }
    const dup = state.invitations.some(
      (i) => i.email.toLowerCase() === email.trim().toLowerCase() && i.status === 'PENDING'
    );
    if (dup) {
      const msg = 'Duplicate active invitation rejected (FR-AUTH-03).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const token = `MED-INV-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const inv: StaffInvitation = {
      id: `INV-${Date.now()}`,
      name: name.trim(),
      email: email.trim(),
      role,
      token,
      expiresAt: '2026-12-10T23:59:00+05:30',
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      invitations: [inv, ...prev.invitations],
      auditEvents: [makeAudit('STAFF_INVITED', `${email} (${role})`), ...prev.auditEvents],
    }));
    pushToast(`Single-use expiring invitation sent to ${name} (Token: ${token}).`);
    return { ok: true, message: 'Invited.', reference: token };
  };

  const acceptInvitation = (token: string): ActionResult => {
    const inv = state.invitations.find((i) => i.token.toUpperCase() === token.trim().toUpperCase());
    if (!inv || inv.status !== 'PENDING') {
      return { ok: false, message: 'Invalid, already used, or expired invitation token.' };
    }
    const newMember: StaffMember = {
      id: `USR-${Date.now().toString().slice(-3)}`,
      name: inv.name,
      email: inv.email,
      role: inv.role,
      active: true,
      lastActiveAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      staff: [...prev.staff, newMember],
      invitations: prev.invitations.map((i) => (i.id === inv.id ? { ...i, status: 'ACCEPTED' } : i)),
      auditEvents: [makeAudit('INVITATION_ACCEPTED', `${newMember.email} (${newMember.role})`), ...prev.auditEvents],
    }));
    pushToast(`Invitation accepted! ${newMember.name} can now sign in.`);
    return { ok: true, message: 'Invitation accepted.' };
  };

  const toggleStaffActive = (staffId: string): ActionResult => {
    const err = guardWrite('MANAGE_SETTINGS');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const target = state.staff.find((s) => s.id === staffId);
    if (!target) return { ok: false, message: 'Staff not found.' };
    const activeOwners = state.staff.filter((s) => s.role === 'OWNER' && s.active);
    if (target.role === 'OWNER' && target.active && activeOwners.length <= 1) {
      const msg = 'Safety rule: The last active store owner cannot be disabled or demoted (FR-SET-03).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const nextActive = !target.active;
    setState((prev) => ({
      ...prev,
      staff: prev.staff.map((s) => (s.id === staffId ? { ...s, active: nextActive } : s)),
      auditEvents: [makeAudit(nextActive ? 'STAFF_ENABLED' : 'STAFF_DISABLED', target.name), ...prev.auditEvents],
    }));
    pushToast(
      nextActive
        ? `Staff account ${target.name} re-enabled.`
        : `Staff access for ${target.name} revoked immediately and active sessions invalidated.`
    );
    return { ok: true, message: 'Updated.' };
  };

  const changeStaffRole = (staffId: string, role: UserRole): ActionResult => {
    const err = guardWrite('MANAGE_SETTINGS');
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const target = state.staff.find((s) => s.id === staffId);
    if (!target) return { ok: false, message: 'Staff not found.' };
    const activeOwners = state.staff.filter((s) => s.role === 'OWNER' && s.active);
    if (target.role === 'OWNER' && role !== 'OWNER' && activeOwners.length <= 1) {
      const msg = 'Last active owner cannot be demoted (FR-SET-03).';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    setState((prev) => ({
      ...prev,
      staff: prev.staff.map((s) => (s.id === staffId ? { ...s, role } : s)),
      auditEvents: [makeAudit('STAFF_ROLE_CHANGED', `${target.name}: ${target.role} → ${role}`), ...prev.auditEvents],
    }));
    pushToast(`Updated ${target.name} role to ${role}. Takes effect on next authorization check.`);
    return { ok: true, message: 'Role updated.' };
  };

  const createSupportRequest = (type: SupportRequest['type'], description: string): ActionResult => {
    const err = guardWrite('MANAGE_SETTINGS', true);
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const ref = `SUP-2026-0${15 + state.supportRequests.length}`;
    const req: SupportRequest = {
      id: `SUPREQ-${Date.now()}`,
      reference: ref,
      storeId: state.storeConfig.storeId,
      storeName: state.storeConfig.storeName,
      type,
      description,
      requestedBy: activeUser.name,
      requestedAt: new Date().toISOString(),
      status: 'OPEN',
      ownerConsentGranted: false,
    };
    setState((prev) => ({
      ...prev,
      supportRequests: [req, ...prev.supportRequests],
      auditEvents: [makeAudit('SUPPORT_REQUEST_CREATED', `${ref} (${type})`), ...prev.auditEvents],
    }));
    pushToast(`Support request logged (${ref}). Scoped read access requires explicit owner consent.`);
    return { ok: true, message: 'Logged.', reference: ref };
  };

  const toggleSupportConsent = (reqId: string, grant: boolean): ActionResult => {
    const err = guardWrite('MANAGE_SETTINGS', true);
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const expiry = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    setState((prev) => ({
      ...prev,
      supportRequests: prev.supportRequests.map((r) =>
        r.id === reqId
          ? {
              ...r,
              ownerConsentGranted: grant,
              status: grant ? 'SCOPED_ACCESS_GRANTED' : 'OPEN',
              accessExpiresAt: grant ? expiry : undefined,
            }
          : r
      ),
      auditEvents: [makeAudit(grant ? 'SUPPORT_ACCESS_GRANTED' : 'SUPPORT_ACCESS_REVOKED', reqId), ...prev.auditEvents],
    }));
    pushToast(grant ? 'Time-limited scoped read access granted to Platform Ops (4h).' : 'Support access revoked.');
    return { ok: true, message: 'Updated.' };
  };

  const opsVerifyLicense = (storeId: string, paymentRef: string): ActionResult => {
    const err = guardWrite('PLATFORM_OPS', true);
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    const dup = state.entitlements.some(
      (e) => e.storeId !== storeId && e.paymentRef.toLowerCase() === paymentRef.trim().toLowerCase() && e.status === 'ACTIVE'
    );
    if (dup) {
      const msg = `Duplicate payment reference "${paymentRef}" blocked (FR-LIC-01).`;
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    }
    const nowIso = new Date().toISOString();
    const licRef = `LIC-2026-${storeId.replace('STR-', 'PN')}-${Math.floor(100 + Math.random() * 899)}`;
    setState((prev) => ({
      ...prev,
      entitlements: prev.entitlements.map((e) =>
        e.storeId === storeId
          ? { ...e, status: 'ACTIVE', paymentRef: paymentRef.trim(), licenseRef: licRef, verifiedBy: activeUser.name, verifiedAt: nowIso }
          : e
      ),
      auditEvents: [makeAudit('LICENSE_ACTIVATED', `${storeId} (${licRef})`, 'SUCCESS', `Payment ref ${paymentRef}`, 'PLATFORM', storeId), ...prev.auditEvents],
    }));
    pushToast(`Store ${storeId} license verified and activated (${licRef}).`);
    return { ok: true, message: 'Activated.', reference: licRef };
  };

  const opsToggleSuspension = (storeId: string, suspend: boolean, reason: string): ActionResult => {
    const err = guardWrite('PLATFORM_OPS', true);
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    if (!reason.trim()) {
      return { ok: false, message: 'Reason and approval required for suspension/reactivation (FR-LIC-03).' };
    }
    setState((prev) => ({
      ...prev,
      entitlements: prev.entitlements.map((e) =>
        e.storeId === storeId
          ? { ...e, status: suspend ? 'SUSPENDED' : 'ACTIVE', suspensionReason: suspend ? reason.trim() : undefined }
          : e
      ),
      auditEvents: [makeAudit(suspend ? 'STORE_SUSPENDED' : 'STORE_REACTIVATED', storeId, 'SUCCESS', reason.trim(), 'PLATFORM', storeId), ...prev.auditEvents],
    }));
    pushToast(suspend ? `Store ${storeId} suspended. Historical exports preserved.` : `Store ${storeId} reactivated.`);
    return { ok: true, message: 'Updated.' };
  };

  const opsResolveSupportRequest = (reqId: string, note: string): ActionResult => {
    const err = guardWrite('PLATFORM_OPS', true);
    if (err) {
      pushToast(err, 'error');
      return { ok: false, message: err };
    }
    setState((prev) => ({
      ...prev,
      supportRequests: prev.supportRequests.map((r) =>
        r.id === reqId ? { ...r, status: 'RESOLVED', ownerConsentGranted: false, resolutionNote: note } : r
      ),
      auditEvents: [makeAudit('SUPPORT_REQUEST_RESOLVED', reqId, 'SUCCESS', note, 'PLATFORM'), ...prev.auditEvents],
    }));
    pushToast('Support request resolved and scoped access automatically revoked.');
    return { ok: true, message: 'Resolved.' };
  };

  const resolveUncertainCommit = (mode: 'CHECK_STATUS' | 'DISMISS') => {
    if (!uncertainCommit) return;
    if (mode === 'DISMISS') {
      setUncertainCommit(null);
      return;
    }
    if (!isOnline) {
      pushToast('Still offline. Reconnect first to verify transaction status.', 'error');
      return;
    }
    if (uncertainCommit.kind === 'SALE') {
      const existing = state.sales.find((s) => s.actionKey === uncertainCommit.actionKey);
      if (existing) {
        setUncertainCommit(null);
        pushToast(`Verified: sale ${existing.receiptNumber} was already committed.`);
      } else {
        setUncertainCommit(null);
        commitSale(uncertainCommit.actionKey);
      }
    } else {
      const existing = state.receipts.find((r) => r.actionKey === uncertainCommit.actionKey);
      if (existing) {
        setUncertainCommit(null);
        pushToast(`Verified: receipt ${existing.receiptNumber} was already committed.`);
      } else {
        const p = uncertainCommit.payload as {
          poId?: string;
          supplierId: string;
          supplierInvoiceRef: string;
          actionKey: string;
          lines: PurchaseReceiptLine[];
        };
        setUncertainCommit(null);
        commitPurchaseReceipt(p);
      }
    }
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('medistock_receive_drafts_v1');
    setState(getDefaultWorkspace());
    setAuthenticated(true);
    setSessionExpired(false);
    setIsOnline(true);
    setSimulateNextCommitFailure(false);
    setUncertainCommit(null);
    setInventoryInitialTab('batches');
    setPurchasesInitialTab('receive');
    setSalesInitialTab('counter');
    setSelectedPoIdForReceiving('PO-219');
    setSelectedBatchDetailId(null);
    setActiveScreen('dashboard');
    pushToast('Demo store data reset to initial baseline.');
  };

  return (
    <MedistockContext.Provider
      value={{
        ...state,
        activeScreen,
        setActiveScreen,
        activeUser,
        authenticated,
        sessionExpired,
        isOnline,
        simulateNextCommitFailure,
        setSimulateNextCommitFailure,
        toggleOnline,
        expireSession,
        reauthenticateSession,
        signOut,
        signInAsUser,
        toggleDarkMode,
        can,
        isStoreSuspended,
        toasts,
        pushToast,
        dismissToast,
        uncertainCommit,
        resolveUncertainCommit,
        inventoryInitialTab,
        setInventoryInitialTab,
        purchasesInitialTab,
        setPurchasesInitialTab,
        salesInitialTab,
        setSalesInitialTab,
        selectedPoIdForReceiving,
        setSelectedPoIdForReceiving,
        selectedBatchDetailId,
        setSelectedBatchDetailId,
        updateStoreConfig,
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
        addSupplier,
        toggleSupplierActive,
        recordSupplierPayment,
        createDraftPO,
        markPOSent,
        cancelPORemainder,
        commitPurchaseReceipt,
        updateSaleDraft,
        commitSale,
        voidSale,
        createCustomerReturn,
        reviewCustomerReturn,
        createSupplierReturn,
        acknowledgeAlert,
        inviteStaff,
        acceptInvitation,
        toggleStaffActive,
        changeStaffRole,
        createSupportRequest,
        toggleSupportConsent,
        opsVerifyLicense,
        opsToggleSuspension,
        opsResolveSupportRequest,
        resetDemoData,
      }}
    >
      {children}
    </MedistockContext.Provider>
  );
};

export function useMedistock(): MedistockContextValue {
  const ctx = useContext(MedistockContext);
  if (!ctx) throw new Error('useMedistock must be used within MedistockProvider');
  return ctx;
}
