import type { ClientSession } from 'mongodb';
import type { Batch, BatchState, Medicine, PhysicalCount, StockMovement } from '../../../../src/types/medistock.ts';
import { withTransaction } from '../../config/database.ts';
import { escapeRegex, newId, nextNumber, nowIso, tenant } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { addDays, parseExpiry } from '../../utils/dates.ts';
import { conflict, notFound, rejected } from '../../utils/errors.ts';
import { recordAudit } from '../audit/service.ts';
import { refreshAlerts } from '../alerts/service.ts';
import { batchState, getStoreConfig, isExpired, movementFor, normalizeBatchNumber, todayFor } from './domain.ts';

export async function listBatches(ctx: VerifiedContext, opts: { q?: string; state?: BatchState }) {
  const config = await getStoreConfig(ctx.storeId);
  const today = todayFor(config);
  const filter = opts.q ? { batchNumber: { $regex: escapeRegex(opts.q), $options: 'i' } } : {};
  const batches = await tenant(ctx.storeId)<Batch>('batches').find(filter, { expiryDate: 1 });
  const withState = batches.map((b) => ({ ...b, state: batchState(b, config.nearExpiryDays, today) }));
  return opts.state ? withState.filter((b) => b.state === opts.state) : withState;
}

export async function recordOpeningStock(
  ctx: VerifiedContext,
  input: { medicineId: string; batchNumber: string; expiryRaw: string; qty: number; unitCost: number; mrp: number }
) {
  const config = await getStoreConfig(ctx.storeId);
  const expiry = parseExpiry(input.expiryRaw, config.expiryInterpretation);
  if (!expiry) throw rejected('Invalid expiry format. Use YYYY-MM-DD or MM/YYYY.', 'expiryRaw');
  const batchNumber = normalizeBatchNumber(input.batchNumber);
  const expired = isExpired({ expiryDate: expiry.isoDate }, todayFor(config));

  const batch = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    if (!(await t<Medicine>('medicines').findOne({ id: input.medicineId, archived: false }))) throw notFound('Medicine');
    const existing = await t<Batch>('batches').findOne({ medicineId: input.medicineId, batchNumber });
    if (existing) {
      throw conflict(
        existing.expiryDate !== expiry.isoDate
          ? `Conflicting expiry for existing batch ${batchNumber} (${existing.expiryDate} vs ${expiry.isoDate}). Blocked for review (FR-INV-01).`
          : `Opening stock for batch ${batchNumber} is already recorded (FR-INV-02).`
      );
    }
    const sourceRef = newId('OPN');
    const created: Batch = {
      id: newId('BAT'),
      medicineId: input.medicineId,
      batchNumber,
      expiryDate: expiry.isoDate,
      expiryInputLabel: expiry.label,
      onHandQty: input.qty,
      sellableQty: expired ? 0 : input.qty,
      quarantinedQty: expired ? input.qty : 0,
      disposedQty: 0,
      unitCost: input.unitCost,
      mrp: input.mrp,
      quarantined: false,
      recalled: false,
      disposed: false,
      sourceRef,
      createdAt: nowIso(),
    };
    await t('batches').insert(created);
    await t('stock_movements').insert(movementFor(ctx, created, 'OPENING', input.qty, sourceRef, 'Controlled opening stock entry'));
    await recordAudit(ctx, { action: 'OPENING_STOCK_RECORDED', entity: `${batchNumber} (+${input.qty})` }, session);
    return created;
  });
  await refreshAlerts(ctx.storeId);
  return batch;
}

/** Shared shape for batch state transitions: load, validate, update, ledger, audit — one transaction. */
async function transitionBatch(
  ctx: VerifiedContext,
  batchId: string,
  plan: (b: Batch, today: string, session: ClientSession) => Promise<{
    set: Partial<Batch>;
    unset?: (keyof Batch)[];
    movement: { type: StockMovement['type']; delta: number; ref: string; reason: string };
    audit: { action: string; reason: string };
  }>
) {
  const config = await getStoreConfig(ctx.storeId);
  const updated = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const batch = await t<Batch>('batches').findOne({ id: batchId });
    if (!batch) throw notFound('Batch');
    const p = await plan(batch, todayFor(config), session);
    const after = await t<Batch>('batches').findOneAndUpdate(
      { id: batchId },
      { $set: p.set, ...(p.unset?.length ? { $unset: Object.fromEntries(p.unset.map((k) => [k, ''])) } : {}) }
    );
    await t('stock_movements').insert(movementFor(ctx, after!, p.movement.type, p.movement.delta, p.movement.ref, p.movement.reason));
    await recordAudit(ctx, { action: p.audit.action, entity: batch.batchNumber, reason: p.audit.reason }, session);
    return after!;
  });
  await refreshAlerts(ctx.storeId);
  return updated;
}

export const quarantineBatch = (ctx: VerifiedContext, batchId: string, reason: string) =>
  transitionBatch(ctx, batchId, async (b) => {
    if (b.disposed || b.onHandQty <= 0) throw rejected('Batch has no on-hand stock to quarantine.');
    if (b.quarantined) throw conflict(`Batch ${b.batchNumber} is already quarantined.`);
    return {
      set: { quarantined: true, quarantineReason: reason, quarantinedQty: b.onHandQty, sellableQty: 0 },
      movement: { type: 'QUARANTINE', delta: 0, ref: newId('QRT'), reason },
      audit: { action: 'BATCH_QUARANTINED', reason },
    };
  });

export const releaseBatch = (ctx: VerifiedContext, batchId: string, reason: string) =>
  transitionBatch(ctx, batchId, async (b, today) => {
    if (!b.quarantined && b.quarantinedQty <= 0) throw conflict(`Batch ${b.batchNumber} has no quarantined units.`);
    if (b.disposed) throw rejected('Disposed stock cannot be released.');
    if (isExpired(b, today)) throw rejected('Safety block: expired stock cannot be released to sellable inventory (FR-INV-05).');
    if (b.recalled) throw rejected('Safety block: recalled stock cannot be released while the recall is active (FR-INV-08).');
    return {
      set: { quarantined: false, quarantinedQty: 0, sellableQty: b.onHandQty },
      unset: ['quarantineReason'],
      movement: { type: 'RELEASE', delta: 0, ref: newId('QRT'), reason },
      audit: { action: 'BATCH_RELEASED', reason },
    };
  });

/** FR-INV-06: disposes only non-sellable units (whole batch if blocked, else its quarantined units). */
export const disposeBatch = (ctx: VerifiedContext, batchId: string, reason: string) =>
  transitionBatch(ctx, batchId, async (b, today) => {
    if (b.disposed || b.onHandQty <= 0) throw conflict('Batch is already disposed or has zero on-hand stock.');
    const blocked = b.quarantined || b.recalled || isExpired(b, today);
    const qty = blocked ? b.onHandQty : b.quarantinedQty;
    if (qty <= 0) throw rejected('Only non-sellable stock can be disposed. Quarantine the batch first (FR-INV-06).');
    const onHandQty = b.onHandQty - qty;
    return {
      set: {
        onHandQty,
        sellableQty: blocked ? 0 : b.sellableQty,
        quarantinedQty: 0,
        disposedQty: b.disposedQty + qty,
        disposed: onHandQty === 0,
      },
      movement: { type: 'DISPOSAL', delta: -qty, ref: newId('DSP'), reason },
      audit: { action: 'BATCH_DISPOSED', reason: `${reason} (-${qty})` },
    };
  });

export const setRecall = (ctx: VerifiedContext, batchId: string, recall: boolean, reason: string) =>
  transitionBatch(ctx, batchId, async (b, today) => {
    if (recall === b.recalled) throw conflict(`Batch ${b.batchNumber} is ${recall ? 'already' : 'not'} recalled.`);
    if (recall) {
      return {
        set: { recalled: true, recallReference: reason, sellableQty: 0, quarantinedQty: b.onHandQty },
        movement: { type: 'QUARANTINE', delta: 0, ref: newId('RCL'), reason: `Recall: ${reason}` },
        audit: { action: 'BATCH_RECALLED', reason },
      };
    }
    const blocked = b.quarantined || isExpired(b, today);
    return {
      set: { recalled: false, sellableQty: blocked ? 0 : b.onHandQty, quarantinedQty: blocked ? b.onHandQty : 0 },
      unset: ['recallReference'],
      movement: { type: 'RELEASE', delta: 0, ref: newId('RCL'), reason: `Recall resolved: ${reason}` },
      audit: { action: 'RECALL_RESOLVED', reason },
    };
  });

export async function listMovements(
  ctx: VerifiedContext,
  opts: { q?: string; type?: string; batchId?: string; from?: string; to?: string; page: number; limit: number }
) {
  const filter: Record<string, unknown> = {};
  if (opts.type) filter.type = opts.type;
  if (opts.batchId) filter.batchId = opts.batchId;
  if (opts.q) {
    const rx = { $regex: escapeRegex(opts.q), $options: 'i' };
    filter.$or = [{ batchNumber: rx }, { sourceRef: rx }];
  }
  if (opts.from || opts.to) {
    filter.timestamp = {
      ...(opts.from ? { $gte: opts.from } : {}),
      ...(opts.to ? { $lt: addDays(opts.to, 1) } : {}),
    };
  }
  const t = tenant(ctx.storeId)<StockMovement>('stock_movements');
  const [items, total] = await Promise.all([
    t.find(filter, { timestamp: -1 }, opts.limit, (opts.page - 1) * opts.limit),
    t.count(filter),
  ]);
  return { items, page: opts.page, limit: opts.limit, total };
}

export const listCounts = (ctx: VerifiedContext) =>
  tenant(ctx.storeId)<PhysicalCount>('physical_counts').find({}, { submittedAt: -1 }, 200);

export async function submitCount(ctx: VerifiedContext, input: { batchId: string; actualCountQty: number; reason: string }) {
  return withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const batch = await t<Batch>('batches').findOne({ id: input.batchId });
    if (!batch) throw notFound('Batch');
    const count: PhysicalCount = {
      id: await nextNumber(ctx.storeId, 'CNT', session),
      medicineId: batch.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expectedSnapshotQty: batch.onHandQty,
      actualCountQty: input.actualCountQty,
      varianceQty: input.actualCountQty - batch.onHandQty,
      reason: input.reason,
      submittedBy: ctx.userName,
      submittedAt: nowIso(),
      status: 'PENDING',
    };
    await t('physical_counts').insert(count);
    await recordAudit(ctx, { action: 'COUNT_VARIANCE_SUBMITTED', entity: `${count.id} (${batch.batchNumber}: ${count.varianceQty})`, reason: input.reason }, session);
    return count;
  });
}

/** FR-INV-04 / BR-013: approval applies only if on-hand still equals the submitted snapshot. */
export async function reviewCount(ctx: VerifiedContext, countId: string, decision: 'APPROVE' | 'REJECT' | 'RECOUNT') {
  const config = await getStoreConfig(ctx.storeId);
  const result = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const count = await t<PhysicalCount>('physical_counts').findOne({ id: countId });
    if (!count) throw notFound('Count');
    if (count.status !== 'PENDING') throw conflict(`Count ${countId} is ${count.status}, not pending review.`);
    const review = { reviewedBy: ctx.userName, reviewedAt: nowIso() };

    if (decision !== 'APPROVE') {
      const status = decision === 'RECOUNT' ? 'STALE' : 'REJECTED';
      const updated = await t<PhysicalCount>('physical_counts').findOneAndUpdate({ id: countId }, { $set: { status, ...review } });
      await recordAudit(ctx, { action: 'COUNT_VARIANCE_REJECTED', entity: countId, reason: decision === 'RECOUNT' ? 'Recount requested' : 'Rejected by owner' }, session);
      return { count: updated!, stale: false };
    }

    const batch = await t<Batch>('batches').findOne({ id: count.batchId });
    if (!batch) throw notFound('Batch');
    if (batch.onHandQty !== count.expectedSnapshotQty) {
      const updated = await t<PhysicalCount>('physical_counts').findOneAndUpdate({ id: countId }, { $set: { status: 'STALE', ...review } });
      await recordAudit(ctx, { action: 'COUNT_SNAPSHOT_STALE', entity: countId, outcome: 'FAILED', reason: `Expected ${count.expectedSnapshotQty}, current on-hand ${batch.onHandQty}` }, session);
      return { count: updated!, stale: true, current: batch.onHandQty };
    }

    const actual = count.actualCountQty;
    const blocked = batch.quarantined || batch.recalled || isExpired(batch, todayFor(config));
    const quarantinedQty = blocked ? actual : Math.min(batch.quarantinedQty, actual);
    const after = await t<Batch>('batches').findOneAndUpdate(
      { id: batch.id, onHandQty: count.expectedSnapshotQty },
      { $set: { onHandQty: actual, quarantinedQty, sellableQty: blocked ? 0 : actual - quarantinedQty } }
    );
    await t('stock_movements').insert(
      movementFor(ctx, after!, 'COUNT_ADJ', actual - batch.onHandQty, count.id, `${count.reason} (Approved by ${ctx.userName})`)
    );
    const updated = await t<PhysicalCount>('physical_counts').findOneAndUpdate({ id: countId }, { $set: { status: 'APPROVED', ...review } });
    const selfApproved = count.submittedBy === ctx.userName ? 'Self-approved by store owner' : count.reason;
    await recordAudit(ctx, { action: 'COUNT_VARIANCE_APPROVED', entity: `${count.id} (delta ${actual - batch.onHandQty})`, reason: selfApproved }, session);
    return { count: updated!, stale: false };
  });

  if (result.stale) {
    throw conflict(
      `Stale snapshot: stock changed from ${result.count.expectedSnapshotQty} to ${result.current} since the count. Recount required (FR-INV-04).`
    );
  }
  await refreshAlerts(ctx.storeId);
  return result.count;
}
