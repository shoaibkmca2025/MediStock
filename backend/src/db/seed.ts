import * as seed from '../../../src/data/seedData.ts';
import { db } from '../config/database.ts';
import { env } from '../config/env.ts';
import { logger } from '../config/logger.ts';
import { PLATFORM_STORE_ID } from '../constants/permissions.ts';
import { hashPassword, sha256 } from '../utils/security.ts';
import { medicineIdentityKey } from '../modules/catalog/service.ts';
import { alertKey } from '../modules/alerts/service.ts';

const OFFSET_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?([+-]\d{2}:\d{2})$/;

/** Seed timestamps carry +05:30 offsets; store everything as UTC ISO so string ordering is chronological. */
function toUtc<T>(value: T): T {
  if (typeof value === 'string' && OFFSET_TS.test(value)) return new Date(value).toISOString() as T;
  if (Array.isArray(value)) return value.map(toUtc) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toUtc(v)])) as T;
  }
  return value;
}

const maxSuffix = (values: (string | undefined)[]) =>
  Math.max(0, ...values.map((v) => Number(v?.match(/(\d+)$/)?.[1] ?? 0)));

/** Seeds the demo store (Shree Ganesh Medicals, STR-04) from the frontend fixtures. Idempotent. */
export async function seedDemoData(): Promise<boolean> {
  const storeId = seed.INITIAL_STORE_CONFIG.storeId;
  if (await db().collection('stores').findOne({ storeId })) return false;

  const passwordHash = env.SEED_DEMO_PASSWORD ? await hashPassword(env.SEED_DEMO_PASSWORD) : undefined;
  const scoped = <T extends object>(docs: T[], extra: (d: T) => object = () => ({})) =>
    docs.map((d) => ({ ...toUtc(d), storeId, ...extra(d) }));
  const insert = async (name: string, docs: object[]) => {
    if (docs.length) await db().collection(name).insertMany(docs.map((d) => ({ ...d })));
  };

  await insert('stores', [{ ...seed.INITIAL_STORE_CONFIG }]);
  await insert('users', seed.INITIAL_STAFF.map((u) => ({
    ...toUtc(u),
    email: u.email.toLowerCase(),
    storeId: u.role === 'PLATFORM_OPS' ? PLATFORM_STORE_ID : storeId,
    ...(passwordHash ? { passwordHash } : {}),
  })));
  await insert('staff_invitations', seed.INITIAL_INVITATIONS.map(({ token, ...i }) => ({ ...toUtc(i), storeId, tokenHash: sha256(token) })));
  await insert('medicines', scoped(seed.INITIAL_MEDICINES, (m) => ({ identityKey: medicineIdentityKey(m) })));
  await insert('batches', scoped(seed.INITIAL_BATCHES));
  await insert('stock_movements', scoped(seed.INITIAL_MOVEMENTS));
  await insert('physical_counts', scoped(seed.INITIAL_COUNTS));
  await insert('suppliers', scoped(seed.INITIAL_SUPPLIERS));
  await insert('purchase_orders', scoped(seed.INITIAL_PURCHASE_ORDERS));
  await insert('purchase_receipts', scoped(seed.INITIAL_RECEIPTS));
  await insert('supplier_payments', scoped(seed.INITIAL_SUPPLIER_PAYMENTS, (p) => ({ referenceKey: p.reference.toLowerCase() })));
  await insert('sales', scoped(seed.INITIAL_SALES));
  await insert('returns', scoped(seed.INITIAL_RETURNS));
  await insert('alerts', scoped(seed.INITIAL_ALERTS, (a) => ({ key: alertKey(a.kind, a.medicineId, a.batchId) })));
  await insert('monthly_metrics', scoped(seed.INITIAL_MONTHLY_METRICS));
  await insert('audit_events', seed.INITIAL_AUDIT_EVENTS.map(toUtc));
  await insert('store_entitlements', seed.INITIAL_ENTITLEMENTS.map((e) => ({ ...toUtc(e), paymentRefKey: e.paymentRef.toLowerCase() })));
  await insert('support_requests', seed.INITIAL_SUPPORT_REQUESTS.map(toUtc));
  await insert('sale_drafts', [{ ...toUtc(seed.INITIAL_SALE_DRAFT), storeId, userId: seed.INITIAL_STAFF[0].id }]);

  const counters: Record<string, number> = {
    SAL: maxSuffix(seed.INITIAL_SALES.map((s) => s.receiptNumber)),
    PUR: maxSuffix(seed.INITIAL_RECEIPTS.map((r) => r.receiptNumber)),
    RET: maxSuffix(seed.INITIAL_RETURNS.map((r) => r.returnNumber)),
    PO: maxSuffix(seed.INITIAL_PURCHASE_ORDERS.map((p) => p.poNumber)),
    CNT: maxSuffix(seed.INITIAL_COUNTS.map((c) => c.id)),
    SUP: maxSuffix(seed.INITIAL_SUPPORT_REQUESTS.map((s) => s.reference)),
  };
  await insert('counters', Object.entries(counters).map(([prefix, seq]) => ({ _id: `${storeId}:${prefix}`, seq })));

  logger.info('Seeded demo store', { storeId, demoPasswordSet: Boolean(passwordHash) });
  return true;
}
