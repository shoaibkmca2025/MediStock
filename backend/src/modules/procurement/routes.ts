import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zActionKey, zId, zMoney, zOptText, zPct, zQty, zText } from '../../utils/schemas.ts';
import * as procurement from './service.ts';

const zCount = z.number().int().min(0);

const S = {
  supplier: z.object({
    name: zText(120),
    contactName: zText(120),
    phone: zText(30),
    email: z.union([z.literal(''), z.email()]).optional(),
    gstin: z.string().trim().max(15).optional(),
    city: zOptText(60),
  }),
  active: z.object({ active: z.boolean() }),
  payment: z.object({
    amount: z.number().finite().positive(),
    reference: zText(60),
    type: z.enum(['PAYMENT', 'CREDIT_ADJUSTMENT']),
    notes: zOptText(300),
  }),
  order: z.object({
    supplierId: zId,
    expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: zOptText(500),
    lines: z
      .array(z.object({ medicineId: zId, orderedQty: zQty, unitCostEstimate: zMoney }))
      .min(1)
      .max(200)
      .refine((lines) => new Set(lines.map((l) => l.medicineId)).size === lines.length, 'Each medicine may appear only once'),
  }),
  receipt: z.object({
    poId: zId.optional(),
    supplierId: zId,
    supplierInvoiceRef: zText(60),
    actionKey: zActionKey,
    lines: z
      .array(
        z.object({
          medicineId: zId,
          batchNumber: zText(40),
          expiryLabel: zText(20),
          acceptedQty: zCount,
          quarantinedQty: zCount,
          rejectedQty: zCount,
          unitCost: zMoney,
          discountPct: zPct(100).default(0),
          taxPct: zPct(28).default(0),
        })
      )
      .min(1)
      .max(200)
      .refine((lines) => lines.some((l) => l.acceptedQty + l.quarantinedQty > 0), 'At least one line must receive a positive quantity'),
  }),
};

export const suppliersRouter = Router();
suppliersRouter.use(authenticate);

suppliersRouter.get('/', allow('VIEW_PURCHASES'), ah(async (req, res) => send(res, await procurement.listSuppliers(req.ctx!))));

suppliersRouter.post('/', allow('EDIT_PO'), ah(async (req, res) => {
  const supplier = await procurement.createSupplier(req.ctx!, parse(S.supplier, req.body));
  send(res, supplier, { status: 201, message: `Added supplier "${supplier.name}".`, reference: supplier.id });
}));

suppliersRouter.patch('/:id/active', allow('EDIT_PO'), ah(async (req, res) => {
  send(res, await procurement.setSupplierActive(req.ctx!, req.params.id, parse(S.active, req.body).active), { message: 'Supplier status updated.' });
}));

suppliersRouter.get('/payments', allow('VIEW_PURCHASES'), ah(async (req, res) => send(res, await procurement.listPayments(req.ctx!))));

suppliersRouter.post('/:id/payments', allow('RECORD_SUPPLIER_PAYMENT'), ah(async (req, res) => {
  const payment = await procurement.recordPayment(req.ctx!, req.params.id, parse(S.payment, req.body));
  send(res, payment, { status: 201, message: `Payment ${payment.reference} recorded for ${payment.supplierName}.`, reference: payment.id });
}));

export const purchasesRouter = Router();
purchasesRouter.use(authenticate);

purchasesRouter.get('/orders', allow('VIEW_PURCHASES'), ah(async (req, res) => send(res, await procurement.listOrders(req.ctx!))));

purchasesRouter.post('/orders', allow('EDIT_PO'), ah(async (req, res) => {
  const order = await procurement.createOrder(req.ctx!, parse(S.order, req.body));
  send(res, order, { status: 201, message: `Draft ${order.poNumber} created.`, reference: order.poNumber });
}));

purchasesRouter.post('/orders/:id/mark-sent', allow('EDIT_PO'), ah(async (req, res) => {
  const order = await procurement.markOrderSent(req.ctx!, req.params.id);
  send(res, order, { message: `${order.poNumber} marked as sent externally.` });
}));

purchasesRouter.post('/orders/:id/cancel-remainder', allow('EDIT_PO'), ah(async (req, res) => {
  const order = await procurement.cancelOrderRemainder(req.ctx!, req.params.id);
  send(res, order, { message: `${order.poNumber} remainder closed (${order.status}). Received stock preserved.` });
}));

purchasesRouter.get('/receipts', allow('VIEW_PURCHASES'), ah(async (req, res) => send(res, await procurement.listReceipts(req.ctx!))));

purchasesRouter.post('/receipts', allow('POST_RECEIPT'), ah(async (req, res) => {
  const { receipt, replayed } = await procurement.commitReceipt(req.ctx!, parse(S.receipt, req.body));
  send(res, { receipt, replayed }, {
    status: replayed ? 200 : 201,
    message: replayed ? `Idempotent retry: returned existing receipt ${receipt.receiptNumber}.` : `Receipt ${receipt.receiptNumber} committed.`,
    reference: receipt.receiptNumber,
  });
}));
