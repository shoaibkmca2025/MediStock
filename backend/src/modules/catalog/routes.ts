import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zText } from '../../utils/schemas.ts';
import * as catalog from './service.ts';

const fields = {
  brandName: zText(120),
  genericName: zText(160),
  strength: zText(60),
  form: z.enum(['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops']),
  category: zText(60),
  baseUnit: zText(30),
  packLabel: zText(60),
  packConversion: z.number().int().min(1).max(10_000),
  salePrice: z.number().finite().positive(),
  minThreshold: z.number().int().min(0).max(1_000_000),
  sku: zText(40),
  barcode: z.string().trim().max(40).default(''),
  leadDaysOverride: z.number().int().min(1).max(365).optional(),
};

const S = {
  list: z.object({ q: z.string().trim().max(100).optional(), includeArchived: z.enum(['true', 'false']).optional() }),
  create: z.object(fields),
  update: z.object(fields).partial(),
  archive: z.object({ archived: z.boolean().default(true) }),
  bulk: z.object({ rows: z.array(z.object({ ...fields, baseUnit: zText(30).default('unit') })).min(1).max(1000) }),
};

export const catalogRouter = Router();
catalogRouter.use(authenticate);

catalogRouter.get('/medicines', allow('VIEW_INVENTORY'), ah(async (req, res) => {
  const q = parse(S.list, req.query);
  send(res, await catalog.listMedicines(req.ctx!, { q: q.q, includeArchived: q.includeArchived === 'true' }));
}));

catalogRouter.post('/medicines', allow('EDIT_CATALOG'), ah(async (req, res) => {
  const medicine = await catalog.createMedicine(req.ctx!, parse(S.create, req.body));
  send(res, medicine, { status: 201, message: `Added "${medicine.brandName}" to catalog.`, reference: medicine.id });
}));

catalogRouter.patch('/medicines/:id', allow('EDIT_CATALOG'), ah(async (req, res) => {
  send(res, await catalog.updateMedicine(req.ctx!, req.params.id, parse(S.update, req.body)), { message: 'Catalog item updated.' });
}));

catalogRouter.post('/medicines/:id/archive', allow('ARCHIVE_CATALOG'), ah(async (req, res) => {
  const { archived } = parse(S.archive, req.body);
  send(res, await catalog.setArchived(req.ctx!, req.params.id, archived), { message: archived ? 'Medicine archived.' : 'Medicine restored.' });
}));

catalogRouter.post('/medicines/bulk-import', allow('EDIT_CATALOG'), ah(async (req, res) => {
  const result = await catalog.bulkImport(req.ctx!, parse(S.bulk, req.body).rows);
  send(res, result, { status: 201, message: `Imported ${result.imported} medicines; skipped ${result.skipped.length}.` });
}));
