import type { Db, IndexDescription } from 'mongodb';

// Every tenant collection gets { storeId, id } unique; extra indexes exist only for real access patterns.
const TENANT_COLLECTIONS = [
  'medicines',
  'batches',
  'stock_movements',
  'physical_counts',
  'suppliers',
  'supplier_payments',
  'purchase_orders',
  'purchase_receipts',
  'sales',
  'returns',
  'alerts',
  'audit_events',
];

const EXTRA: Record<string, IndexDescription[]> = {
  stores: [{ key: { storeId: 1 }, unique: true }],
  users: [{ key: { email: 1 }, unique: true }, { key: { storeId: 1, id: 1 }, unique: true }],
  sessions: [
    { key: { sessionHash: 1 }, unique: true },
    { key: { userId: 1 } },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
  ],
  staff_invitations: [{ key: { tokenHash: 1 }, unique: true }, { key: { storeId: 1, email: 1, status: 1 } }],
  password_recoveries: [{ key: { tokenHash: 1 }, unique: true }, { key: { expiresAt: 1 }, expireAfterSeconds: 86400 }],
  store_entitlements: [
    { key: { storeId: 1 }, unique: true },
    { key: { paymentRefKey: 1 }, unique: true, partialFilterExpression: { paymentRefKey: { $type: 'string' } } },
  ],
  support_requests: [{ key: { id: 1 }, unique: true }, { key: { storeId: 1, requestedAt: -1 } }],
  counters: [],
  sale_drafts: [{ key: { storeId: 1, userId: 1 }, unique: true }],
  monthly_metrics: [{ key: { storeId: 1, monthKey: 1 }, unique: true }],
  medicines: [
    { key: { storeId: 1, sku: 1 }, unique: true },
    { key: { storeId: 1, identityKey: 1 }, unique: true },
  ],
  batches: [{ key: { storeId: 1, medicineId: 1, batchNumber: 1 }, unique: true }],
  stock_movements: [{ key: { storeId: 1, timestamp: -1 } }, { key: { storeId: 1, batchId: 1, timestamp: -1 } }],
  physical_counts: [{ key: { storeId: 1, status: 1, submittedAt: -1 } }],
  supplier_payments: [{ key: { storeId: 1, referenceKey: 1 }, unique: true }],
  purchase_orders: [{ key: { storeId: 1, createdAt: -1 } }],
  purchase_receipts: [
    { key: { storeId: 1, actionKey: 1 }, unique: true },
    {
      key: { storeId: 1, supplierId: 1, normalizedInvoiceRef: 1 },
      unique: true,
      partialFilterExpression: { status: 'POSTED' },
    },
  ],
  sales: [
    { key: { storeId: 1, actionKey: 1 }, unique: true },
    { key: { storeId: 1, receiptNumber: 1 }, unique: true },
    { key: { storeId: 1, committedAt: -1 } },
  ],
  returns: [{ key: { storeId: 1, createdAt: -1 } }],
  alerts: [{ key: { storeId: 1, key: 1 }, unique: true, partialFilterExpression: { resolved: false } }],
  audit_events: [{ key: { storeId: 1, scope: 1, timestamp: -1 } }],
};

export async function ensureIndexes(database: Db) {
  const names = new Set([...TENANT_COLLECTIONS, ...Object.keys(EXTRA)]);
  for (const name of names) {
    const indexes = [
      ...(TENANT_COLLECTIONS.includes(name) ? [{ key: { storeId: 1, id: 1 }, unique: true }] : []),
      ...(EXTRA[name] ?? []),
    ];
    // Collections must exist before use inside multi-document transactions.
    await database.createCollection(name).catch(() => undefined);
    if (indexes.length) await database.collection(name).createIndexes(indexes);
  }
}
