import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zId, zMoney, zPage, zQty, zText } from '../../utils/schemas.ts';
import * as inventory from './service.ts';

const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const reason = z.object({ reason: zText(300) });

const S = {
  batches: z.object({
    q: z.string().trim().max(60).optional(),
    state: z.enum(['SELLABLE', 'NEAR_EXPIRY', 'QUARANTINED', 'EXPIRED', 'RECALLED', 'DISPOSED']).optional(),
  }),
  opening: z.object({
    medicineId: zId,
    batchNumber: zText(40),
    expiryRaw: zText(20),
    qty: zQty,
    unitCost: zMoney,
    mrp: zMoney,
  }),
  recall: z.object({ recall: z.boolean(), reason: zText(300) }),
  movements: zPage.extend({
    q: z.string().trim().max(60).optional(),
    type: z.enum(['OPENING', 'RECEIPT', 'SALE', 'SALE_VOID', 'CUSTOMER_RETURN', 'SUPPLIER_RETURN', 'COUNT_ADJ', 'QUARANTINE', 'RELEASE', 'DISPOSAL']).optional(),
    batchId: zId.optional(),
    from: zDate.optional(),
    to: zDate.optional(),
  }),
  count: z.object({ batchId: zId, actualCountQty: z.number().int().min(0), reason: zText(300) }),
  review: z.object({ decision: z.enum(['APPROVE', 'REJECT', 'RECOUNT']) }),
};

export const inventoryRouter = Router();
inventoryRouter.use(authenticate);

inventoryRouter.get('/batches', allow('VIEW_INVENTORY'), ah(async (req, res) => {
  send(res, await inventory.listBatches(req.ctx!, parse(S.batches, req.query)));
}));

inventoryRouter.post('/opening-stock', allow('EDIT_CATALOG'), ah(async (req, res) => {
  const batch = await inventory.recordOpeningStock(req.ctx!, parse(S.opening, req.body));
  send(res, batch, { status: 201, message: `Opening batch ${batch.batchNumber} recorded.`, reference: batch.sourceRef });
}));

inventoryRouter.post('/batches/:id/quarantine', allow('QUARANTINE_SUBMIT'), ah(async (req, res) => {
  const batch = await inventory.quarantineBatch(req.ctx!, req.params.id, parse(reason, req.body).reason);
  send(res, batch, { message: `Batch ${batch.batchNumber} quarantined and removed from sellable stock.` });
}));

inventoryRouter.post('/batches/:id/release', allow('QUARANTINE_RELEASE'), ah(async (req, res) => {
  const batch = await inventory.releaseBatch(req.ctx!, req.params.id, parse(reason, req.body).reason);
  send(res, batch, { message: `Batch ${batch.batchNumber} released to sellable stock.` });
}));

inventoryRouter.post('/batches/:id/dispose', allow('DISPOSE_STOCK'), ah(async (req, res) => {
  const batch = await inventory.disposeBatch(req.ctx!, req.params.id, parse(reason, req.body).reason);
  send(res, batch, { message: `Non-sellable stock of batch ${batch.batchNumber} disposed.` });
}));

inventoryRouter.post('/batches/:id/recall', allow('RECALL_MANAGE'), ah(async (req, res) => {
  const body = parse(S.recall, req.body);
  const batch = await inventory.setRecall(req.ctx!, req.params.id, body.recall, body.reason);
  send(res, batch, { message: body.recall ? `Batch ${batch.batchNumber} recalled and blocked from sale.` : `Recall resolved for batch ${batch.batchNumber}.` });
}));

inventoryRouter.get('/movements', allow('VIEW_INVENTORY'), ah(async (req, res) => {
  send(res, await inventory.listMovements(req.ctx!, parse(S.movements, req.query)));
}));

inventoryRouter.get('/counts', allow('VIEW_INVENTORY'), ah(async (req, res) => send(res, await inventory.listCounts(req.ctx!))));

inventoryRouter.post('/counts', allow('SUBMIT_COUNT'), ah(async (req, res) => {
  const count = await inventory.submitCount(req.ctx!, parse(S.count, req.body));
  send(res, count, { status: 201, message: `Count ${count.id} submitted for owner approval.`, reference: count.id });
}));

inventoryRouter.post('/counts/:id/review', allow('APPROVE_COUNT'), ah(async (req, res) => {
  const count = await inventory.reviewCount(req.ctx!, req.params.id, parse(S.review, req.body).decision);
  send(res, count, { message: `Count ${count.id} ${count.status.toLowerCase()}.` });
}));
