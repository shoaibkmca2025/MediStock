import type {
  Batch,
  Medicine,
  PurchaseReceipt,
  ReturnRecord,
  SaleDraft,
  SaleDraftLine,
  SaleRecord,
  StockMovement,
  Supplier,
} from '../../../../src/types/medistock.ts';
import { withTransaction } from '../../config/database.ts';
import { escapeRegex, newId, nextNumber, nowIso, round2, tenant, type TenantRepo } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { daysInMonth, monthKeyOf, monthLabel } from '../../utils/dates.ts';
import { conflict, forbidden, isDuplicateKeyError, notFound, rejected } from '../../utils/errors.ts';
import { recordAudit } from '../audit/service.ts';
import { refreshAlerts } from '../alerts/service.ts';
import { getStoreConfig, isExpired, isSellable, movementFor, todayFor } from '../inventory/domain.ts';
import { adjustPayable } from '../procurement/service.ts';

type PaymentMode = SaleRecord['paymentMode'];

// ---------- Monthly metrics (FR-ANA-01) ----------

const categoryKey = (c: string) => c.replace(/[.$]/g, '_');

/** Incremental month rollup maintained inside the committing transaction. */
async function bumpMonth(
  t: TenantRepo,
  monthKey: string,
  d: { gross?: number; returns?: number; net: number; units: number; byCategory: Map<string, { sales: number; units: number }> }
) {
  const inc: Record<string, number> = {
    grossSales: round2(d.gross ?? 0),
    returnsAmount: round2(d.returns ?? 0),
    netSales: round2(d.net),
    netUnits: d.units,
  };
  for (const [cat, v] of d.byCategory) {
    inc[`categoryBreakdown.${categoryKey(cat)}.netSales`] = round2(v.sales);
    inc[`categoryBreakdown.${categoryKey(cat)}.netUnits`] = v.units;
  }
  await t('monthly_metrics').findOneAndUpdate(
    { monthKey },
    {
      $inc: inc,
      $setOnInsert: { label: monthLabel(monthKey), totalDays: daysInMonth(monthKey), observedDays: 0, stockoutDays: 0, priorYearAvailable: false },
    },
    true
  );
}

function addCat(map: Map<string, { sales: number; units: number }>, cat: string, sales: number, units: number) {
  const cur = map.get(cat) ?? { sales: 0, units: 0 };
  map.set(cat, { sales: cur.sales + sales, units: cur.units + units });
}

// ---------- Drafts ----------

const emptyDraft = (paymentMode: PaymentMode = 'Cash'): SaleDraft => ({ draftId: newId('DFT'), paymentMode, lines: [], updatedAt: nowIso() });

export async function getDraft(ctx: VerifiedContext): Promise<SaleDraft> {
  return (await tenant(ctx.storeId)<SaleDraft>('sale_drafts').findOne({ userId: ctx.userId })) ?? emptyDraft();
}

/** Drafts persist server-side per user so an expired session or reload never loses counter work. */
export async function saveDraft(ctx: VerifiedContext, draft: Omit<SaleDraft, 'updatedAt'>) {
  return tenant(ctx.storeId)<SaleDraft>('sale_drafts').findOneAndUpdate(
    { userId: ctx.userId },
    { $set: { ...draft, updatedAt: nowIso() } },
    true
  );
}

// ---------- Sales ----------

export function listSales(ctx: VerifiedContext, q?: string) {
  const filter = q ? { receiptNumber: { $regex: escapeRegex(q), $options: 'i' } } : {};
  return tenant(ctx.storeId)<SaleRecord>('sales').find(filter, { committedAt: -1 }, 300);
}

/**
 * FR-SAL-02..06 / BR-015: revalidates every line at commit, decrements stock with a conditional update
 * (no negative stock under concurrency), snapshots receipt details, and is idempotent per actionKey.
 */
export async function commitSale(
  ctx: VerifiedContext,
  input: { actionKey: string; paymentMode?: PaymentMode; lines?: SaleDraftLine[] }
): Promise<{ sale: SaleRecord; replayed: boolean }> {
  const config = await getStoreConfig(ctx.storeId);
  const today = todayFor(config);
  const replay = () => tenant(ctx.storeId)<SaleRecord>('sales').findOne({ actionKey: input.actionKey });

  try {
    const result = await withTransaction(async (session) => {
      const t = tenant(ctx.storeId, session);
      const existing = await t<SaleRecord>('sales').findOne({ actionKey: input.actionKey });
      if (existing) return { sale: existing, replayed: true };

      const draft = input.lines ? null : await t<SaleDraft>('sale_drafts').findOne({ userId: ctx.userId });
      const lines = input.lines ?? draft?.lines ?? [];
      const paymentMode = input.paymentMode ?? draft?.paymentMode ?? 'Cash';
      if (!lines.length) throw rejected('Add at least one medicine line to commit a sale.', 'lines');

      const medicineIds = [...new Set(lines.map((l) => l.medicineId))];
      const medicines = new Map((await t<Medicine>('medicines').find({ id: { $in: medicineIds } })).map((m) => [m.id, m]));
      const batches = await t<Batch>('batches').find({ medicineId: { $in: medicineIds } });
      const batchById = new Map(batches.map((b) => [b.id, b]));
      const taken = new Map<string, number>();
      for (const l of lines) taken.set(l.batchId, (taken.get(l.batchId) ?? 0) + l.qty);

      const receiptNumber = await nextNumber(ctx.storeId, 'SAL', session);
      const saleLines: SaleRecord['lines'] = [];
      const movements: StockMovement[] = [];
      const byCategory = new Map<string, { sales: number; units: number }>();
      let subtotal = 0;
      let discountAmount = 0;
      let taxAmount = 0;

      for (const [i, line] of lines.entries()) {
        const medicine = medicines.get(line.medicineId);
        const batch = batchById.get(line.batchId);
        if (!medicine || !batch || batch.medicineId !== medicine.id) throw rejected('Selected medicine or batch no longer exists.', `lines.${i}`);
        if (line.discountPct > config.maxCounterDiscountPct) {
          throw rejected(`Unauthorized discount (${line.discountPct}%) on ${medicine.brandName}. Store limit is ${config.maxCounterDiscountPct}% (FR-SAL-04).`, `lines.${i}.discountPct`);
        }
        if (!isSellable(batch, today)) {
          throw conflict(`Commit blocked: batch ${batch.batchNumber} (${medicine.brandName}) is expired, quarantined, recalled, or out of stock (FR-SAL-03).`);
        }
        const earlier = batches.find(
          (e) => e.id !== batch.id && isSellable(e, today) && e.expiryDate < batch.expiryDate && e.sellableQty - (taken.get(e.id) ?? 0) > 0
        );
        if (earlier && !line.overrideReason) {
          throw rejected(`FEFO: batch ${earlier.batchNumber} of ${medicine.brandName} expires earlier. Provide an override reason (FR-SAL-02).`, `lines.${i}.overrideReason`);
        }

        const decremented = await t('batches').update(
          { id: batch.id, sellableQty: { $gte: line.qty }, quarantined: false, recalled: false, disposed: false, expiryDate: { $gte: today } },
          { $inc: { onHandQty: -line.qty, sellableQty: -line.qty } }
        );
        if (decremented.matchedCount === 0) {
          const current = await t<Batch>('batches').findOne({ id: batch.id });
          throw conflict(`Insufficient sellable stock for ${medicine.brandName} batch ${batch.batchNumber} (available ${current?.sellableQty ?? 0}, requested ${line.qty}).`);
        }
        const after = (await t<Batch>('batches').findOne({ id: batch.id }))!;

        const gross = round2(medicine.salePrice * line.qty);
        const discount = round2((gross * line.discountPct) / 100);
        const tax = round2(((gross - discount) * config.taxRatePct) / 100);
        const lineTotal = round2(gross - discount + tax);
        subtotal += gross;
        discountAmount += discount;
        taxAmount += tax;
        addCat(byCategory, medicine.category, lineTotal, line.qty);

        saleLines.push({
          id: newId('SL'),
          medicineId: medicine.id,
          medicineName: medicine.brandName,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          expiryDate: batch.expiryDate,
          qty: line.qty,
          returnedQty: 0,
          unitPrice: medicine.salePrice,
          discountPct: line.discountPct,
          taxPct: config.taxRatePct,
          lineTotal,
          fefoOverridden: Boolean(earlier),
          ...(earlier ? { overrideReason: line.overrideReason } : {}),
        });
        movements.push(
          movementFor(ctx, after, 'SALE', -line.qty, receiptNumber, earlier ? `FEFO override: ${line.overrideReason}` : 'Counter sale FEFO allocation')
        );
      }

      const netTotal = round2(subtotal - discountAmount + taxAmount);
      const sale: SaleRecord & Record<string, unknown> = {
        id: newId('SAL'),
        receiptNumber,
        storeNameSnapshot: config.storeName,
        storeGstinSnapshot: config.gstin,
        // DEC-006: full receipt snapshot so historical receipts never change with settings.
        storeAddressSnapshot: config.address,
        storeDlSnapshot: config.dlNumber,
        receiptFooterSnapshot: config.receiptFooter,
        paymentMode,
        subtotal: round2(subtotal),
        discountAmount: round2(discountAmount),
        taxAmount: round2(taxAmount),
        netTotal,
        status: 'POSTED',
        actionKey: input.actionKey,
        committedAt: nowIso(),
        committedBy: ctx.userName,
        lines: saleLines,
      };
      await t('sales').insert(sale);
      await t('stock_movements').insertMany(movements);
      await t('sale_drafts').findOneAndUpdate({ userId: ctx.userId }, { $set: emptyDraft(paymentMode) }, true);
      await bumpMonth(t, monthKeyOf(today), { gross: subtotal, net: netTotal, units: lines.reduce((s, l) => s + l.qty, 0), byCategory });
      await recordAudit(ctx, { action: 'SALE_COMMITTED', entity: `${receiptNumber} (${saleLines.length} lines · ₹${netTotal})` }, session);
      return { sale, replayed: false };
    });
    if (!result.replayed) await refreshAlerts(ctx.storeId);
    return result;
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const existing = await replay();
      if (existing) return { sale: existing, replayed: true };
    }
    throw err;
  }
}

/** Returned units re-enter the batch as quarantined, never directly sellable (FR-SAL-07, FR-RET-02). */
async function returnUnitsToQuarantine(t: TenantRepo, batchId: string, qty: number) {
  const after = await t<Batch>('batches').findOneAndUpdate(
    { id: batchId },
    { $inc: { onHandQty: qty, quarantinedQty: qty }, $set: { disposed: false } }
  );
  if (!after) throw notFound('Batch');
  return after;
}

/** FR-SAL-07 / BR-016: owner void via linked reversal; nothing is deleted. */
export async function voidSale(ctx: VerifiedContext, saleId: string, reason: string) {
  const sale = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const existing = await t<SaleRecord>('sales').findOne({ id: saleId });
    if (!existing) throw notFound('Sale');
    if (existing.status === 'VOIDED') throw conflict(`Sale ${existing.receiptNumber} is already voided.`);
    const open = existing.lines.filter((l) => l.qty - l.returnedQty > 0);
    if (!open.length) throw conflict(`Sale ${existing.receiptNumber} is fully returned; nothing to void.`);

    const medicines = new Map((await t<Medicine>('medicines').find({ id: { $in: open.map((l) => l.medicineId) } })).map((m) => [m.id, m]));
    const byCategory = new Map<string, { sales: number; units: number }>();
    let value = 0;
    let units = 0;
    for (const line of open) {
      const qty = line.qty - line.returnedQty;
      const after = await returnUnitsToQuarantine(t, line.batchId, qty);
      await t('stock_movements').insert(
        movementFor(ctx, after, 'SALE_VOID', qty, `${existing.receiptNumber}-VOID`, `Void reversal (quarantined for inspection): ${reason}`)
      );
      const lineValue = (line.lineTotal / line.qty) * qty;
      value += lineValue;
      units += qty;
      addCat(byCategory, medicines.get(line.medicineId)?.category ?? 'Uncategorized', -lineValue, -qty);
    }
    const voided = await t<SaleRecord>('sales').findOneAndUpdate(
      { id: saleId, status: existing.status },
      { $set: { status: 'VOIDED', voidReason: reason, voidedBy: ctx.userName, voidedAt: nowIso() } }
    );
    await bumpMonth(t, monthKeyOf(existing.committedAt), { gross: -value, net: -value, units: -units, byCategory });
    await recordAudit(ctx, { action: 'SALE_VOIDED', entity: existing.receiptNumber, reason }, session);
    return voided!;
  });
  await refreshAlerts(ctx.storeId);
  return sale;
}

export async function actionStatus(ctx: VerifiedContext, actionKey: string, kind: 'SALE' | 'RECEIPT') {
  const needed = kind === 'SALE' ? 'MAKE_SALE' : 'POST_RECEIPT';
  if (!ctx.permissions.includes(needed)) throw forbidden();
  const t = tenant(ctx.storeId);
  const record =
    kind === 'SALE'
      ? await t<SaleRecord>('sales').findOne({ actionKey })
      : await t<PurchaseReceipt>('purchase_receipts').findOne({ actionKey });
  return { committed: Boolean(record), reference: record?.receiptNumber, record };
}

// ---------- Returns ----------

export const listReturns = (ctx: VerifiedContext) =>
  tenant(ctx.storeId)<ReturnRecord>('returns').find({}, { createdAt: -1 }, 300);

/** FR-RET-01/02: quantity bounded by sold − returned; units default to quarantine pending review. */
export async function createCustomerReturn(
  ctx: VerifiedContext,
  input: { saleId: string; saleLineId: string; qty: number; reason: string; condition: ReturnRecord['condition'] }
) {
  const config = await getStoreConfig(ctx.storeId);
  const record = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const sale = await t<SaleRecord>('sales').findOne({ id: input.saleId });
    if (!sale) throw notFound('Sale');
    if (sale.status === 'VOIDED') throw conflict('Voided sales cannot be returned.');
    const line = sale.lines.find((l) => l.id === input.saleLineId);
    if (!line) throw notFound('Sale line');
    const returnable = line.qty - line.returnedQty;
    if (input.qty > returnable) {
      throw rejected(`Return quantity (${input.qty}) exceeds the returnable quantity (${returnable}) (FR-RET-01).`, 'qty');
    }

    const returnNumber = await nextNumber(ctx.storeId, 'RET', session);
    const amount = round2((line.lineTotal / line.qty) * input.qty);
    const after = await returnUnitsToQuarantine(t, line.batchId, input.qty);
    await t('stock_movements').insert(
      movementFor(ctx, after, 'CUSTOMER_RETURN', input.qty, returnNumber, `Customer return (${input.condition}) — quarantined pending owner disposition`)
    );

    const lines = sale.lines.map((l) => (l.id === line.id ? { ...l, returnedQty: l.returnedQty + input.qty } : l));
    const status = lines.every((l) => l.returnedQty >= l.qty) ? 'RETURNED' : 'PARTIALLY_RETURNED';
    await t('sales').update({ id: sale.id, status: sale.status }, { $set: { lines, status } });

    const ret: ReturnRecord = {
      id: newId('RET'),
      returnNumber,
      kind: 'CUSTOMER_RETURN',
      saleId: sale.id,
      receiptNumber: sale.receiptNumber,
      medicineId: line.medicineId,
      medicineName: line.medicineName,
      batchId: line.batchId,
      batchNumber: line.batchNumber,
      qty: input.qty,
      amount,
      reason: input.reason,
      condition: input.condition,
      disposition: 'PENDING_REVIEW',
      refundRef: `RFND-${returnNumber}`,
      createdBy: ctx.userName,
      createdAt: nowIso(),
    };
    await t('returns').insert(ret);
    const medicine = await t<Medicine>('medicines').findOne({ id: line.medicineId });
    await bumpMonth(t, monthKeyOf(todayFor(config)), {
      returns: amount,
      net: -amount,
      units: -input.qty,
      byCategory: new Map([[medicine?.category ?? 'Uncategorized', { sales: -amount, units: -input.qty }]]),
    });
    await recordAudit(ctx, { action: 'CUSTOMER_RETURN_CREATED', entity: `${returnNumber} (${sale.receiptNumber})`, reason: 'Placed in quarantine pending review' }, session);
    return ret;
  });
  await refreshAlerts(ctx.storeId);
  return record;
}

export async function reviewCustomerReturn(
  ctx: VerifiedContext,
  returnId: string,
  disposition: 'RELEASED_SELLABLE' | 'QUARANTINED' | 'DISPOSED',
  refundRef?: string
) {
  const config = await getStoreConfig(ctx.storeId);
  const today = todayFor(config);
  const record = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const ret = await t<ReturnRecord>('returns').findOne({ id: returnId, kind: 'CUSTOMER_RETURN' });
    if (!ret) throw notFound('Return');
    if (!['PENDING_REVIEW', 'QUARANTINED'].includes(ret.disposition) || ret.disposition === disposition) {
      throw conflict(`Return ${ret.returnNumber} is already ${ret.disposition}.`);
    }
    const batch = await t<Batch>('batches').findOne({ id: ret.batchId });
    if (!batch) throw notFound('Batch');

    if (disposition === 'RELEASED_SELLABLE') {
      if (isExpired(batch, today) || batch.recalled || ret.condition === 'EXPIRED' || ret.condition === 'RECALLED') {
        throw rejected('Safety block: expired or recalled returned stock cannot be released to sellable stock (FR-RET-02).');
      }
      if (batch.quarantined) throw rejected(`Batch ${batch.batchNumber} is quarantined as a whole; release the batch instead.`);
    }
    if (disposition !== 'QUARANTINED') {
      const release = disposition === 'RELEASED_SELLABLE';
      const after = await t<Batch>('batches').findOneAndUpdate(
        { id: batch.id, quarantinedQty: { $gte: ret.qty }, onHandQty: { $gte: ret.qty } },
        release
          ? { $inc: { quarantinedQty: -ret.qty, sellableQty: ret.qty } }
          : { $inc: { quarantinedQty: -ret.qty, onHandQty: -ret.qty, disposedQty: ret.qty } }
      );
      if (!after) throw conflict('Returned units are no longer in quarantine for this batch.');
      await t('stock_movements').insert(
        release
          ? movementFor(ctx, after, 'RELEASE', 0, ret.returnNumber, 'Owner approved return release to sellable stock')
          : movementFor(ctx, after, 'DISPOSAL', -ret.qty, ret.returnNumber, 'Owner approved disposal of customer return')
      );
    }
    const updated = await t<ReturnRecord>('returns').findOneAndUpdate(
      { id: returnId, disposition: ret.disposition },
      { $set: { disposition, reviewedBy: ctx.userName, reviewedAt: nowIso(), ...(refundRef ? { refundRef } : {}) } }
    );
    await recordAudit(ctx, { action: 'CUSTOMER_RETURN_DISPOSITION', entity: `${ret.returnNumber} → ${disposition}`, reason: refundRef }, session);
    return updated!;
  });
  await refreshAlerts(ctx.storeId);
  return record;
}

/** FR-RET-03: owner-approved dispatch; reduces on-hand (quarantined units first) and the supplier payable. */
export async function createSupplierReturn(ctx: VerifiedContext, input: { supplierId: string; batchId: string; qty: number; reason: string }) {
  const config = await getStoreConfig(ctx.storeId);
  const record = await withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const supplier = await t<Supplier>('suppliers').findOne({ id: input.supplierId });
    if (!supplier) throw notFound('Supplier');
    const batch = await t<Batch>('batches').findOne({ id: input.batchId });
    if (!batch) throw notFound('Batch');
    if (input.qty > batch.onHandQty) throw rejected(`Return quantity exceeds batch on-hand (${batch.onHandQty}).`, 'qty');
    const medicine = await t<Medicine>('medicines').findOne({ id: batch.medicineId });

    const fromQuarantine = Math.min(batch.quarantinedQty, input.qty);
    const fromSellable = input.qty - fromQuarantine;
    const after = await t<Batch>('batches').findOneAndUpdate(
      { id: batch.id, onHandQty: { $gte: input.qty }, quarantinedQty: { $gte: fromQuarantine }, sellableQty: { $gte: fromSellable } },
      { $inc: { onHandQty: -input.qty, quarantinedQty: -fromQuarantine, sellableQty: -fromSellable } }
    );
    if (!after) throw conflict('Batch stock changed; reload and retry.');

    const returnNumber = await nextNumber(ctx.storeId, 'SRET', session);
    const amount = round2(batch.unitCost * input.qty);
    const ret: ReturnRecord = {
      id: newId('RET'),
      returnNumber,
      kind: 'SUPPLIER_RETURN',
      supplierId: supplier.id,
      supplierName: supplier.name,
      medicineId: batch.medicineId,
      medicineName: medicine?.brandName ?? batch.medicineId,
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      qty: input.qty,
      amount,
      reason: input.reason,
      condition: batch.recalled ? 'RECALLED' : isExpired(batch, todayFor(config)) ? 'EXPIRED' : 'DAMAGED_PACK',
      disposition: 'DISPATCHED_SUPPLIER',
      createdBy: ctx.userName,
      createdAt: nowIso(),
      reviewedBy: ctx.userName,
      reviewedAt: nowIso(),
    };
    await t('returns').insert(ret);
    await t('stock_movements').insert(movementFor(ctx, after, 'SUPPLIER_RETURN', -input.qty, returnNumber, `Dispatched to ${supplier.name}: ${input.reason}`));
    await t('suppliers').update({ id: supplier.id }, adjustPayable(-amount));
    await recordAudit(ctx, { action: 'SUPPLIER_RETURN_DISPATCHED', entity: `${returnNumber} → ${supplier.name}`, reason: input.reason }, session);
    return ret;
  });
  await refreshAlerts(ctx.storeId);
  return record;
}
