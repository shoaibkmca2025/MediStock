export type UserRole = 'OWNER' | 'COUNTER' | 'INVENTORY' | 'PLATFORM_OPS';

export type ScreenId =
  | 'dashboard'
  | 'onboarding'
  | 'inventory'
  | 'purchases'
  | 'sales'
  | 'insights'
  | 'alerts'
  | 'settings'
  | 'ops';

export type BatchState =
  | 'SELLABLE'
  | 'NEAR_EXPIRY'
  | 'QUARANTINED'
  | 'EXPIRED'
  | 'RECALLED'
  | 'DISPOSED';

export interface StoreConfig {
  storeId: string;
  storeCode: string;
  storeName: string;
  city: string;
  address: string;
  gstin: string;
  dlNumber: string;
  phone: string;
  timezone: string;
  currency: string;
  nearExpiryDays: number;
  defaultLeadDays: number;
  defaultSafetyDays: number;
  maxCounterDiscountPct: number;
  taxRatePct: number;
  expiryInterpretation: 'END_OF_MONTH' | 'FIRST_OF_MONTH';
  receiptFooter: string;
  emailDigestEnabled: boolean;
  digestRecipient: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  protectedOwner?: boolean;
  lastActiveAt: string;
}

export interface StaffInvitation {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  token: string;
  expiresAt: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED';
  createdAt: string;
}

export interface Medicine {
  id: string;
  sku: string;
  barcode: string;
  brandName: string;
  genericName: string;
  strength: string;
  form: 'Tablet' | 'Capsule' | 'Syrup' | 'Injection' | 'Ointment' | 'Drops';
  category: string;
  baseUnit: string;
  packLabel: string;
  packConversion: number;
  salePrice: number; // per pack/strip
  minThreshold: number;
  leadDaysOverride?: number;
  avgDailyNetObserved: number;
  observedDays: number;
  stockoutDays: number;
  archived: boolean;
}

export interface Batch {
  id: string;
  medicineId: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  expiryInputLabel: string; // e.g. 18 Dec 2026 or 10/2028
  onHandQty: number;
  sellableQty: number;
  quarantinedQty: number;
  disposedQty: number;
  unitCost: number;
  mrp: number;
  quarantined: boolean;
  quarantineReason?: string;
  recalled: boolean;
  recallReference?: string;
  disposed: boolean;
  sourceRef: string;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  timestamp: string;
  medicineId: string;
  batchId: string;
  batchNumber: string;
  type:
    | 'OPENING'
    | 'RECEIPT'
    | 'SALE'
    | 'SALE_VOID'
    | 'CUSTOMER_RETURN'
    | 'SUPPLIER_RETURN'
    | 'COUNT_ADJ'
    | 'QUARANTINE'
    | 'RELEASE'
    | 'DISPOSAL';
  deltaQty: number;
  resultingOnHand: number;
  resultingSellable: number;
  sourceRef: string;
  actorName: string;
  reason?: string;
}

export interface PhysicalCount {
  id: string;
  medicineId: string;
  batchId: string;
  batchNumber: string;
  expectedSnapshotQty: number;
  actualCountQty: number;
  varianceQty: number;
  reason: string;
  submittedBy: string;
  submittedAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'STALE';
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  gstin: string;
  city: string;
  active: boolean;
  payableBalance: number;
}

export interface PurchaseOrderLine {
  medicineId: string;
  orderedQty: number;
  receivedQty: number;
  unitCostEstimate: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  status: 'DRAFT' | 'SENT' | 'PARTIAL' | 'CLOSED' | 'CANCELLED';
  expectedDate: string;
  createdAt: string;
  sentAt?: string;
  sentBy?: string;
  lines: PurchaseOrderLine[];
  notes?: string;
}

export interface PurchaseReceiptLine {
  medicineId: string;
  batchNumber: string;
  expiryDate: string;
  expiryLabel: string;
  acceptedQty: number;
  quarantinedQty: number;
  rejectedQty: number;
  unitCost: number;
  discountPct: number;
  taxPct: number;
  lineTotal: number;
}

export interface PurchaseReceipt {
  id: string;
  receiptNumber: string;
  poId?: string;
  poNumber?: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceRef: string;
  normalizedInvoiceRef: string;
  invoiceTotal: number;
  status: 'POSTED' | 'REVERSED';
  actionKey: string;
  committedAt: string;
  committedBy: string;
  lines: PurchaseReceiptLine[];
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  reference: string;
  type: 'PAYMENT' | 'CREDIT_ADJUSTMENT';
  recordedAt: string;
  recordedBy: string;
  notes?: string;
}

export interface SaleLine {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  qty: number;
  returnedQty: number;
  unitPrice: number;
  discountPct: number;
  taxPct: number;
  lineTotal: number;
  fefoOverridden?: boolean;
  overrideReason?: string;
}

export interface SaleRecord {
  id: string;
  receiptNumber: string;
  storeNameSnapshot: string;
  storeGstinSnapshot: string;
  paymentMode: 'Cash' | 'UPI' | 'Card';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  netTotal: number;
  status: 'POSTED' | 'VOIDED' | 'PARTIALLY_RETURNED' | 'RETURNED';
  actionKey: string;
  committedAt: string;
  committedBy: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
  lines: SaleLine[];
}

export interface ReturnRecord {
  id: string;
  returnNumber: string;
  kind: 'CUSTOMER_RETURN' | 'SUPPLIER_RETURN';
  saleId?: string;
  receiptNumber?: string;
  supplierId?: string;
  supplierName?: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  qty: number;
  amount: number;
  reason: string;
  condition: 'INTACT' | 'DAMAGED_PACK' | 'EXPIRED' | 'RECALLED';
  disposition: 'PENDING_REVIEW' | 'QUARANTINED' | 'RELEASED_SELLABLE' | 'DISPATCHED_SUPPLIER' | 'DISPOSED';
  refundRef?: string;
  createdBy: string;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface AlertItem {
  id: string;
  kind: 'EXPIRED' | 'NEAR_EXPIRY' | 'LOW_STOCK' | 'STOCKOUT' | 'RECALL' | 'QUARANTINE';
  severity: 'CRITICAL' | 'WARNING';
  medicineId: string;
  batchId?: string;
  title: string;
  detail: string;
  createdAt: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  resolved: boolean;
}

export interface MonthlyMetric {
  monthKey: string; // YYYY-MM
  label: string;
  grossSales: number;
  returnsAmount: number;
  netSales: number;
  netUnits: number;
  observedDays: number;
  totalDays: number;
  stockoutDays: number;
  isPartial?: boolean;
  priorYearAvailable: boolean;
  priorYearNetSales?: number;
  categoryBreakdown: Record<string, { netUnits: number; netSales: number }>;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  correlationId: string;
  scope: 'TENANT' | 'PLATFORM';
  storeId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entity: string;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
  reason?: string;
}

export interface StoreEntitlement {
  storeId: string;
  storeName: string;
  city: string;
  ownerName: string;
  ownerEmail: string;
  licenseRef: string;
  paymentRef: string;
  amountPaidINR: number;
  status: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED';
  verifiedBy?: string;
  verifiedAt?: string;
  suspensionReason?: string;
}

export interface SupportRequest {
  id: string;
  reference: string;
  storeId: string;
  storeName: string;
  type: 'DATA_CORRECTION' | 'EXPORT_ARCHIVE' | 'BACKUP_RESTORE' | 'ACCOUNT_CLOSURE' | 'INCIDENT';
  description: string;
  requestedBy: string;
  requestedAt: string;
  status: 'OPEN' | 'SCOPED_ACCESS_GRANTED' | 'RESOLVED';
  ownerConsentGranted: boolean;
  accessExpiresAt?: string;
  resolutionNote?: string;
}

export interface SaleDraftLine {
  medicineId: string;
  batchId: string;
  qty: number;
  discountPct: number;
  overrideReason?: string;
}

export interface SaleDraft {
  draftId: string;
  paymentMode: 'Cash' | 'UPI' | 'Card';
  lines: SaleDraftLine[];
  updatedAt: string;
}
