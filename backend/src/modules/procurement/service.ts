import type {
  Batch,
  Medicine,
  PurchaseOrder,
  PurchaseReceipt,
  PurchaseReceiptLine,
  Supplier,
  SupplierPayment,
} from '../../../../src/types/medistock.ts';
import { withTransaction } from '../../config/database.ts';
import { newId, nextNumber, nowIso, round2, tenant, type TenantRepo } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { parseExpiry } from '../../utils/dates.ts';
import { conflict, isDuplicateKeyError, notFound, rejected } from '../../utils/errors.ts';
import { recordAudit } from '../audit/service.ts';
import { refreshAlerts } from '../alerts/service.ts';
import { getStoreConfig, isExpired, movementFor, normalizeBatchNumber, todayFor } from '../inventory/domain.ts';

// Payable balances may go negative: that is a credit owed by the supplier (DEC-012).
export const adjustPayable = (delta: number) => [{ $set: { payableBalance: { $round: [{ $add: ['$payableBalance', delta] }, 2] } } }];

// ---------- Suppliers ----------

export const listSuppliers = (ctx: VerifiedContext) => tenant(ctx.storeId)<Supplier>('suppliers').find({}, { name: 1 });

export async function createSupplier(
  ctx: VerifiedContext,
  input: { name: string; contactName: string; phone: string; email?: string; gstin?: string; city?: string }
) {
  const supplier: Supplier = {
    id: newId('SUP'),
    name: input.name,
    contactName: input.contactName,
    phone: input.phone,
    email: input.email ?? '',
    gstin: input.gstin ?? '',
    city: input.city ?? '',
    active: true,
    payableBalance: 0,
  };
  await withTransaction(async (session) => {
    await tenant(ctx.storeId, session)('suppliers').insert(supplier);
    await recordAudit(ctx, { action: 'SUPPLIER_CREATED', entity: supplier.name }, session);
  });
  return supplier;
}

export async function setSupplierActive(ctx: VerifiedContext, id: string, active: boolean) {
  return withTransaction(async (session) => {
    const supplier = await tenant(ctx.storeId, session)<Supplier>('suppliers').findOneAndUpdate({ id }, { $set: { active } });
    if (!supplier) throw notFound('Supplier');
    await recordAudit(ctx, { action: 'SUPPLIER_STATUS_CHANGED', entity: `${supplier.name} → ${active ? 'ACTIVE' : 'INACTIVE'}` }, session);
    return supplier;
  });
}

export const listPayments = (ctx: VerifiedContext) =>
  tenant(ctx.storeId)<SupplierPayment>('supplier_payments').find({}, { recordedAt: -1 }, 300);

/** FR-SUP-03 / BR-008: positive amount, reference unique per store. */
export async function recordPayment(
  ctx: VerifiedContext,
  supplierId: string,
  input: { amount: number; reference: string; type: SupplierPayment['type']; notes?: string }
) {
  return withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const supplier = await t<Supplier>('suppliers').findOne({ id: supplierId });
    if (!supplier) throw notFound('Supplier');
    const referenceKey = input.reference.toLowerCase();
    if (await t('supplier_payments').findOne({ referenceKey })) {
      throw conflict(`Duplicate payment reference "${input.reference}" blocked.`);
    }
    const payment: SupplierPayment = {
      id: newId('PAY'),
      supplierId,
      supplierName: supplier.name,
      amount: round2(input.amount),
      reference: input.reference,
      type: input.type,
      recordedAt: nowIso(),
      recordedBy: ctx.userName,
      ...(input.notes ? { notes: input.notes } : {}),
    };
    await t('supplier_payments').insert({ ...payment, referenceKey });
    await t('suppliers').update({ id: supplierId }, adjustPayable(-payment.amount));
    await recordAudit(ctx, { action: 'SUPPLIER_PAYMENT_RECORDED', entity: `${supplier.name} (${input.reference})`, reason: `${input.type} ₹${payment.amount}` }, session);
    return payment;
  });
}

// ---------- Purchase orders ----------

export const listOrders = (ctx: VerifiedContext) =>
  tenant(ctx.storeId)<PurchaseOrder>('purchase_orders').find({}, { createdAt: -1 }, 300);

export async function createOrder(
  ctx: VerifiedContext,
  input: { supplierId: string; expectedDate: string; notes?: string; lines: { medicineId: string; orderedQty: number; unitCostEstimate: number }[] }
) {
  return withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const supplier = await t<Supplier>('suppliers').findOne({ id: input.supplierId, active: true });
    if (!supplier) throw rejected('An active supplier is required to create a purchase order (FR-PUR-01).', 'supplierId');
    const ids = input.lines.map((l) => l.medicineId);
    const found = await t<Medicine>('medicines').count({ id: { $in: ids }, archived: false });
    if (found !== new Set(ids).size) throw rejected('Every line must reference an active catalog medicine.', 'lines');
    const order: PurchaseOrder = {
      id: newId('PO'),
      poNumber: await nextNumber(ctx.storeId, 'PO', session),
      supplierId: supplier.id,
      supplierName: supplier.name,
      status: 'DRAFT',
      expectedDate: input.expectedDate,
      createdAt: nowIso(),
      lines: input.lines.map((l) => ({ ...l, receivedQty: 0 })),
      ...(input.notes ? { notes: input.notes } : {}),
    };
    await t('purchase_orders').insert(order);
    await recordAudit(ctx, { action: 'PO_DRAFT_CREATED', entity: `${order.poNumber} (${order.lines.length} lines)` }, session);
    return order;
  });
}

async function transitionOrder(ctx: VerifiedContext, id: string, from: PurchaseOrder['status'][], next: (po: PurchaseOrder) => Partial<PurchaseOrder>, action: string, reason: string) {
  return withTransaction(async (session) => {
    const t = tenant(ctx.storeId, session);
    const po = await t<PurchaseOrder>('purchase_orders').findOne({ id });
    if (!po) throw notFound('Purchase order');
    if (!from.includes(po.status)) throw conflict(`${po.poNumber} is ${po.status}; this action is not allowed.`);
    const set = next(po);
    const updated = await t<PurchaseOrder>('purchase_orders').findOneAndUpdate({ id, status: po.status }, { $set: set });
    await recordAudit(ctx, { action, entity: po.poNumber, reason }, session);
    return updated!;
  });
}

/** Records the external hand-off only; it does not imply supplier acceptance. */
export const markOrderSent = (ctx: VerifiedContext, id: string) =>
  transitionOrder(ctx, id, ['DRAFT'], () => ({ status: 'SENT', sentAt: nowIso(), sentBy: ctx.userName }), 'PO_MARKED_SENT', 'External hand-off recorded');

/** FR-PUR-04: closes the unreceived remainder; received stock is untouched. */
export const cancelOrderRemainder = (ctx: VerifiedContext, id: string) =>
  transitionOrder(
    ctx,
    id,
    ['DRAFT', 'SENT', 'PARTIAL'],
    (po) => ({ status: po.lines.some((l) => l.receivedQty > 0) ? 'CLOSED' : 'CANCELLED' }),
    'PO_REMAINDER_CLOSED',
    'Unreceived remainder closed; received stock preserved'
  );

// ---------- Receipts ----------

export const listReceipts = (ctx: VerifiedContext) =>
  tenant(ctx.storeId)<PurchaseReceipt>('purchase_receipts').find({}, { committedAt: -1 }, 300);

export interface ReceiptLineInput {
  medicineId: string;
  batchNumber: string;
  expiryLabel: string;
  acceptedQty: number;
  quarantinedQty: number;
  rejectedQty: number;
  unitCost: number;
  discountPct: number;
  taxPct: number;
}

export interface ReceiptInput {
  poId?: string;
  supplierId: string;
  supplierInvoiceRef: string;
  actionKey: string;
  lines: ReceiptLineInput[];
}

/** Adds received units to an existing batch (same expiry) or creates it; BR-010 blocks expiry conflicts. */
async function receiveIntoBatch(
  ctx: VerifiedContext,
  t: TenantRepo,
  args: { medicine: Medicine; batchNumber: string; expiry: { isoDate: string; label: string }; qty: number; sellable: boolean; unitCost: number; receiptNumber: string; reason: string }
) {
  const existing = await t<Batch>('batches').findOne({ medicineId: args.medicine.id, batchNumber: args.batchNumber });
  let after: Batch;
  if (existing) {
    if (existing.expiryDate !== args.expiry.isoDate) {
      throw conflict(`Conflicting expiry for batch ${args.batchNumber} (${existing.expiryDate} vs ${args.expiry.isoDate}). Blocked for review (FR-INV-01).`);
    }
    if (existing.disposed) throw conflict(`Batch ${args.batchNumber} was disposed; receive it under a distinct batch number.`);
    const toSellable = args.sellable && !existing.recalled && !existing.quarantined;
    after = (await t<Batch>('batches').findOneAndUpdate(
      { id: existing.id },
      { $inc: { onHandQty: args.qty, sellableQty: toSellable ? args.qty : 0, quarantinedQty: toSellable ? 0 : args.qty } }
    ))!;
  } else {
    after = {
      id: newId('BAT'),
      medicineId: args.medicine.id,
      batchNumber: args.batchNumber,
      expiryDate: args.expiry.isoDate,
      expiryInputLabel: args.expiry.label,
      onHandQty: args.qty,
      sellableQty: args.sellable ? args.qty : 0,
      quarantinedQty: args.sellable ? 0 : args.qty,
      disposedQty: 0,
      unitCost: args.unitCost,
      mrp: args.medicine.salePrice,
      quarantined: !args.sellable,
      ...(args.sellable ? {} : { quarantineReason: 'Damaged/expired at receiving' }),
      recalled: false,
      disposed: false,
      sourceRef: args.receiptNumber,
      createdAt: nowIso(),
    };
    await t('batches').insert(after);
  }
  await t('stock_movements').insert(movementFor(ctx, after, 'RECEIPT', args.qty, args.receiptNumber, args.reason));
}

/**
 * FR-PUR-03/05..08: one transaction posts receipt, batches, ledger, PO progress, payable and audit.
 * Retries with the same actionKey return the original receipt.
 */
export async function commitReceipt(ctx: VerifiedContext, input: ReceiptInput): Promise<{ receipt: PurchaseReceipt; replayed: boolean }> {
  const config = await getStoreConfig(ctx.storeId);
  const today = todayFor(config);
  const normalizedInvoiceRef = input.supplierInvoiceRef.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!normalizedInvoiceRef) throw rejected('Supplier invoice reference is required.', 'supplierInvoiceRef');
  const parsedLines = input.lines.map((line, i) => {
    const expiry = parseExpiry(line.expiryLabel, config.expiryInterpretation);
    if (!expiry) throw rejected(`Invalid expiry "${line.expiryLabel}" for batch ${line.batchNumber}.`, `lines.${i}.expiryLabel`);
    return { ...line, batchNumber: normalizeBatchNumber(line.batchNumber), expiry };
  });

  const replay = () => tenant(ctx.storeId)<PurchaseReceipt>('purchase_receipts').findOne({ actionKey: input.actionKey });

  try {
    const result = await withTransaction(async (session) => {
      const t = tenant(ctx.storeId, session);
      const existing = await t<PurchaseReceipt>('purchase_receipts').findOne({ actionKey: input.actionKey });
      if (existing) return { receipt: existing, replayed: true };

      const supplier = await t<Supplier>('suppliers').findOne({ id: input.supplierId });
      if (!supplier) throw notFound('Supplier');
      const po = input.poId ? await t<PurchaseOrder>('purchase_orders').findOne({ id: input.poId }) : null;
      if (input.poId && !po) throw notFound('Purchase order');
      if (po && po.supplierId !== supplier.id) throw rejected(`${po.poNumber} belongs to a different supplier.`, 'poId');
      if (po && !['SENT', 'PARTIAL'].includes(po.status)) {
        throw conflict(`${po.poNumber} is ${po.status}; only sent or partially received orders can be received.`);
      }
      const duplicate = await t<PurchaseReceipt>('purchase_receipts').findOne({ supplierId: supplier.id, normalizedInvoiceRef, status: 'POSTED' });
      if (duplicate) {
        throw conflict(`Duplicate supplier invoice: ${input.supplierInvoiceRef} was already posted as ${duplicate.receiptNumber} (FR-PUR-06).`);
      }
      const medicines = new Map(
        (await t<Medicine>('medicines').find({ id: { $in: parsedLines.map((l) => l.medicineId) }, archived: false })).map((m) => [m.id, m])
      );

      const receiptNumber = await nextNumber(ctx.storeId, 'PUR', session);
      const lines: PurchaseReceiptLine[] = [];
      let sellableTotal = 0;
      let quarantinedTotal = 0;
      for (const [i, line] of parsedLines.entries()) {
        const medicine = medicines.get(line.medicineId);
        if (!medicine) throw rejected('Line references an unknown or archived medicine.', `lines.${i}.medicineId`);
        const expired = isExpired({ expiryDate: line.expiry.isoDate }, today);
        const sellable = expired ? 0 : line.acceptedQty;
        const quarantined = line.quarantinedQty + (expired ? line.acceptedQty : 0);
        sellableTotal += sellable;
        quarantinedTotal += quarantined;
        const base = { medicine, expiry: line.expiry, unitCost: line.unitCost, receiptNumber };
        if (sellable > 0) {
          await receiveIntoBatch(ctx, t, { ...base, batchNumber: line.batchNumber, qty: sellable, sellable: true, reason: `${supplier.name} invoice ${input.supplierInvoiceRef}` });
        }
        if (quarantined > 0) {
          await receiveIntoBatch(ctx, t, { ...base, batchNumber: `${line.batchNumber}-DMG`, qty: quarantined, sellable: false, reason: 'Quarantined at receiving (damaged/expired, non-sellable)' });
        }
        lines.push({
          medicineId: line.medicineId,
          batchNumber: line.batchNumber,
          expiryDate: line.expiry.isoDate,
          expiryLabel: line.expiry.label,
          acceptedQty: line.acceptedQty,
          quarantinedQty: line.quarantinedQty,
          rejectedQty: line.rejectedQty,
          unitCost: line.unitCost,
          discountPct: line.discountPct,
          taxPct: line.taxPct,
          // Billed on accepted units; never trust a client-computed total.
          lineTotal: round2(line.acceptedQty * line.unitCost * (1 - line.discountPct / 100) * (1 + line.taxPct / 100)),
        });
      }

      const receipt: PurchaseReceipt = {
        id: newId('REC'),
        receiptNumber,
        ...(po ? { poId: po.id, poNumber: po.poNumber } : {}),
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierInvoiceRef: input.supplierInvoiceRef,
        normalizedInvoiceRef,
        invoiceTotal: round2(lines.reduce((s, l) => s + l.lineTotal, 0)),
        status: 'POSTED',
        actionKey: input.actionKey,
        committedAt: nowIso(),
        committedBy: ctx.userName,
        lines,
      };
      await t('purchase_receipts').insert(receipt);

      if (po) {
        const poLines = po.lines.map((pl) => ({
          ...pl,
          receivedQty: pl.receivedQty + lines.filter((l) => l.medicineId === pl.medicineId).reduce((s, l) => s + l.acceptedQty + l.quarantinedQty, 0),
        }));
        const status = poLines.every((l) => l.receivedQty >= l.orderedQty) ? 'CLOSED' : 'PARTIAL';
        await t('purchase_orders').update({ id: po.id }, { $set: { lines: poLines, status } });
      }
      await t('suppliers').update({ id: supplier.id }, adjustPayable(receipt.invoiceTotal));
      await recordAudit(ctx, {
        action: 'RECEIPT_COMMITTED',
        entity: `${receiptNumber} (Inv ${input.supplierInvoiceRef})`,
        reason: `${sellableTotal} sellable, ${quarantinedTotal} quarantined`,
      }, session);
      return { receipt, replayed: false };
    });
    if (!result.replayed) await refreshAlerts(ctx.storeId);
    return result;
  } catch (err) {
    // Concurrent retry with the same actionKey: the other request committed first.
    if (isDuplicateKeyError(err)) {
      const existing = await replay();
      if (existing) return { receipt: existing, replayed: true };
    }
    throw err;
  }
}
