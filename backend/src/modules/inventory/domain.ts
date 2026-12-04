import type { ClientSession } from 'mongodb';
import type { Batch, BatchState, StockMovement, StoreConfig } from '../../../../src/types/medistock.ts';
import { db } from '../../config/database.ts';
import { newId, nowIso } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { daysUntil, storeToday } from '../../utils/dates.ts';
import { notFound } from '../../utils/errors.ts';

export async function getStoreConfig(storeId: string, session?: ClientSession): Promise<StoreConfig> {
  const config = await db().collection<StoreConfig>('stores').findOne({ storeId }, { session, projection: { _id: 0 } });
  if (!config) throw notFound('Store');
  return config;
}

export const todayFor = (config: StoreConfig) => storeToday(config.timezone);

/** BR-012: sellable iff not disposed/recalled/quarantined, has sellable units, and not past expiry. */
export function isSellable(b: Batch, today: string): boolean {
  return !b.disposed && !b.recalled && !b.quarantined && b.sellableQty > 0 && daysUntil(b.expiryDate, today) >= 0;
}

export const isExpired = (b: Pick<Batch, 'expiryDate'>, today: string) => daysUntil(b.expiryDate, today) < 0;

export function batchState(b: Batch, nearExpiryDays: number, today: string): BatchState {
  if (b.disposed || (b.onHandQty === 0 && b.disposedQty > 0)) return 'DISPOSED';
  if (b.recalled) return 'RECALLED';
  const days = daysUntil(b.expiryDate, today);
  if (days < 0) return 'EXPIRED';
  if (b.quarantined) return 'QUARANTINED';
  if (days <= nearExpiryDays) return 'NEAR_EXPIRY';
  return 'SELLABLE';
}

/** Ledger entry describing a batch *after* its update (BR-014). */
export function movementFor(
  ctx: VerifiedContext,
  batch: Batch,
  type: StockMovement['type'],
  deltaQty: number,
  sourceRef: string,
  reason?: string
): StockMovement {
  return {
    id: newId('MOV'),
    timestamp: nowIso(),
    medicineId: batch.medicineId,
    batchId: batch.id,
    batchNumber: batch.batchNumber,
    type,
    deltaQty,
    resultingOnHand: batch.onHandQty,
    resultingSellable: batch.sellableQty,
    sourceRef,
    actorName: ctx.userName,
    ...(reason ? { reason } : {}),
  };
}

export const normalizeBatchNumber = (s: string) => s.trim().toUpperCase();
