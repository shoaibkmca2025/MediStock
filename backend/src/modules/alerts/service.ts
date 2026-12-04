import type { AlertItem, Batch, Medicine } from '../../../../src/types/medistock.ts';
import { logger } from '../../config/logger.ts';
import { newId, nowIso, tenant } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { daysUntil } from '../../utils/dates.ts';
import { isDuplicateKeyError, notFound } from '../../utils/errors.ts';
import { recordAudit } from '../audit/service.ts';
import { getStoreConfig, isSellable, todayFor } from '../inventory/domain.ts';

export const alertKey = (kind: AlertItem['kind'], medicineId: string, batchId?: string) =>
  `${kind}:${medicineId}:${batchId ?? ''}`;

type DesiredAlert = Omit<AlertItem, 'id' | 'createdAt' | 'resolved'>;

/**
 * Derives the open alert set from current stock and reconciles it (FR-ALT-01..03):
 * new conditions open alerts, cleared conditions resolve them, ongoing ones keep their acknowledgment.
 */
export async function evaluateAlerts(storeId: string) {
  const t = tenant(storeId);
  const [config, medicines, batches, open] = await Promise.all([
    getStoreConfig(storeId),
    t<Medicine>('medicines').find({ archived: false }),
    t<Batch>('batches').find({ disposed: { $ne: true }, onHandQty: { $gt: 0 } }),
    t<AlertItem & { key: string }>('alerts').find({ resolved: false }),
  ]);
  const today = todayFor(config);
  const names = new Map(medicines.map((m) => [m.id, m.brandName]));
  const desired = new Map<string, DesiredAlert>();
  const add = (a: DesiredAlert) => desired.set(alertKey(a.kind, a.medicineId, a.batchId), a);

  for (const b of batches) {
    const name = names.get(b.medicineId) ?? b.medicineId;
    const days = daysUntil(b.expiryDate, today);
    const base = { medicineId: b.medicineId, batchId: b.id };
    if (b.recalled) {
      add({ ...base, kind: 'RECALL', severity: 'CRITICAL', title: `Batch ${b.batchNumber} Recalled`, detail: `${b.onHandQty} units of ${name} blocked from sale${b.recallReference ? ` · ${b.recallReference}` : ''}` });
    } else if (days < 0) {
      add({ ...base, kind: 'EXPIRED', severity: 'CRITICAL', title: `${name} · Batch ${b.batchNumber} Expired`, detail: `${b.onHandQty} units expired on ${b.expiryDate}; blocked from sale` });
    } else if (b.quarantined || b.quarantinedQty > 0) {
      add({ ...base, kind: 'QUARANTINE', severity: 'WARNING', title: `${name} · Batch ${b.batchNumber} in Quarantine`, detail: `${b.quarantined ? b.onHandQty : b.quarantinedQty} units awaiting review${b.quarantineReason ? ` · ${b.quarantineReason}` : ''}` });
    }
    if (!b.recalled && days >= 0 && days <= config.nearExpiryDays && b.sellableQty > 0) {
      add({ ...base, kind: 'NEAR_EXPIRY', severity: 'WARNING', title: `${name} · Batch ${b.batchNumber} Near Expiry`, detail: `${b.sellableQty} sellable units expire in ${days} days (${b.expiryDate})` });
    }
  }

  for (const m of medicines) {
    const sellable = batches.filter((b) => b.medicineId === m.id && isSellable(b, today)).reduce((s, b) => s + b.sellableQty, 0);
    if (sellable === 0) {
      add({ medicineId: m.id, kind: 'STOCKOUT', severity: 'CRITICAL', title: `${m.brandName} · Zero Sellable Stock`, detail: `No sellable stock on hand (minimum ${m.minThreshold})` });
    } else if (sellable <= m.minThreshold) {
      add({ medicineId: m.id, kind: 'LOW_STOCK', severity: 'WARNING', title: `${m.brandName} · Below Min (${sellable}/${m.minThreshold})`, detail: `Sellable stock ${sellable} at or below minimum threshold ${m.minThreshold}` });
    }
  }

  const now = nowIso();
  const cleared = open.filter((a) => !desired.has(a.key)).map((a) => a.key);
  if (cleared.length) {
    await t('alerts').updateMany({ resolved: false, key: { $in: cleared } }, { $set: { resolved: true, resolvedAt: now } });
  }
  const openKeys = new Set(open.map((a) => a.key));
  for (const [key, alert] of desired) {
    if (openKeys.has(key)) continue;
    try {
      await t('alerts').insert({ id: newId('ALT'), key, ...alert, createdAt: now, resolved: false });
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err; // a concurrent evaluation already opened it
    }
  }
}

/** Post-commit hook: alert refresh must never fail or roll back a committed transaction. */
export async function refreshAlerts(storeId: string) {
  try {
    await evaluateAlerts(storeId);
  } catch (err) {
    logger.error('Alert evaluation failed', { storeId, error: err instanceof Error ? err.message : String(err) });
  }
}

export async function listAlerts(ctx: VerifiedContext, kind?: AlertItem['kind']) {
  await refreshAlerts(ctx.storeId);
  return tenant(ctx.storeId)<AlertItem>('alerts').find(kind ? { kind } : {}, { resolved: 1, createdAt: -1 }, 300);
}

/** BR-018: acknowledgment records actor/time only; the underlying sale block stays. */
export async function acknowledgeAlert(ctx: VerifiedContext, alertId: string) {
  const alert = await tenant(ctx.storeId)<AlertItem>('alerts').findOneAndUpdate(
    { id: alertId },
    { $set: { acknowledgedBy: ctx.userName, acknowledgedAt: nowIso() } }
  );
  if (!alert) throw notFound('Alert');
  await recordAudit(ctx, { action: 'ALERT_ACKNOWLEDGED', entity: alertId, reason: 'Sale blocks remain active for expired/recalled stock' });
  return alert;
}
