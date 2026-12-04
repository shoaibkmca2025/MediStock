import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zActionKey, zId, zOptText, zPct, zQty, zText } from '../../utils/schemas.ts';
import * as sales from './service.ts';

const zPaymentMode = z.enum(['Cash', 'UPI', 'Card']);
const zLines = z
  .array(z.object({ medicineId: zId, batchId: zId, qty: zQty.max(10_000), discountPct: zPct(100).default(0), overrideReason: zOptText(200) }))
  .max(100);

const S = {
  draft: z.object({ draftId: zId, paymentMode: zPaymentMode, lines: zLines }),
  list: z.object({ q: z.string().trim().max(40).optional() }),
  commit: z.object({ actionKey: zActionKey, paymentMode: zPaymentMode.optional(), lines: zLines.min(1).optional() }),
  reason: z.object({ reason: zText(300) }),
  customerReturn: z.object({
    saleId: zId,
    saleLineId: zId,
    qty: zQty,
    reason: zText(300),
    condition: z.enum(['INTACT', 'DAMAGED_PACK', 'EXPIRED', 'RECALLED']),
  }),
  review: z.object({ disposition: z.enum(['RELEASED_SELLABLE', 'QUARANTINED', 'DISPOSED']), refundRef: zOptText(60) }),
  supplierReturn: z.object({ supplierId: zId, batchId: zId, qty: zQty, reason: zText(300) }),
  action: z.object({ kind: z.enum(['SALE', 'RECEIPT']).default('SALE') }),
};

export const salesRouter = Router();
salesRouter.use(authenticate);

salesRouter.get('/draft', allow('MAKE_SALE'), ah(async (req, res) => send(res, await sales.getDraft(req.ctx!))));

// Saving a draft is not a commit, so it stays available on a suspended store.
salesRouter.put('/draft', allow('MAKE_SALE', { whenSuspended: true }), ah(async (req, res) => {
  send(res, await sales.saveDraft(req.ctx!, parse(S.draft, req.body)));
}));

salesRouter.get('/', allow('MAKE_SALE'), ah(async (req, res) => send(res, await sales.listSales(req.ctx!, parse(S.list, req.query).q))));

salesRouter.post('/', allow('MAKE_SALE'), ah(async (req, res) => {
  const { sale, replayed } = await sales.commitSale(req.ctx!, parse(S.commit, req.body));
  send(res, { sale, replayed }, {
    status: replayed ? 200 : 201,
    message: replayed ? `Idempotent retry: recovered existing receipt ${sale.receiptNumber}.` : `Sale ${sale.receiptNumber} committed.`,
    reference: sale.receiptNumber,
  });
}));

salesRouter.post('/:id/void', allow('VOID_SALE'), ah(async (req, res) => {
  const sale = await sales.voidSale(req.ctx!, req.params.id, parse(S.reason, req.body).reason);
  send(res, sale, { message: `Sale ${sale.receiptNumber} voided via linked reversal. Units placed in inspection quarantine.` });
}));

export const returnsRouter = Router();
returnsRouter.use(authenticate);

returnsRouter.get('/', allow(['MAKE_SALE', 'VIEW_PURCHASES', 'DRAFT_RETURN']), ah(async (req, res) => send(res, await sales.listReturns(req.ctx!))));

returnsRouter.post('/customer', allow('DRAFT_RETURN'), ah(async (req, res) => {
  const ret = await sales.createCustomerReturn(req.ctx!, parse(S.customerReturn, req.body));
  send(res, ret, { status: 201, message: `Customer return ${ret.returnNumber} recorded (quarantined pending owner review).`, reference: ret.returnNumber });
}));

returnsRouter.post('/customer/:id/review', allow('APPROVE_RETURN'), ah(async (req, res) => {
  const body = parse(S.review, req.body);
  const ret = await sales.reviewCustomerReturn(req.ctx!, req.params.id, body.disposition, body.refundRef);
  send(res, ret, { message: `Return ${ret.returnNumber} dispositioned as ${ret.disposition}.` });
}));

returnsRouter.post('/supplier', allow('APPROVE_RETURN'), ah(async (req, res) => {
  const ret = await sales.createSupplierReturn(req.ctx!, parse(S.supplierReturn, req.body));
  send(res, ret, { status: 201, message: `Supplier return ${ret.returnNumber} dispatched to ${ret.supplierName}.`, reference: ret.returnNumber });
}));

export const actionsRouter = Router();
actionsRouter.use(authenticate);

actionsRouter.get('/:actionKey', allow(['MAKE_SALE', 'POST_RECEIPT']), ah(async (req, res) => {
  send(res, await sales.actionStatus(req.ctx!, req.params.actionKey, parse(S.action, req.query).kind));
}));
