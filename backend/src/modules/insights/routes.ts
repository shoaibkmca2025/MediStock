import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zId, zPage, zText } from '../../utils/schemas.ts';
import * as insights from './service.ts';

const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const S = {
  trends: z.object({ monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(), category: z.string().trim().max(60).optional() }),
  reorder: z.object({ category: z.string().trim().max(60).optional(), medicineId: zId.optional() }),
  range: z.object({ from: zDate, to: zDate }),
  exportAudit: z.object({ report: zText(80), rowCount: z.number().int().min(0) }),
  audit: zPage.extend({ actor: z.string().trim().max(80).optional(), action: z.string().trim().max(60).optional(), from: zDate.optional(), to: zDate.optional() }),
};

export const insightsRouter = Router();
insightsRouter.use(authenticate);

insightsRouter.get('/dashboard', allow('VIEW_DASHBOARD'), ah(async (req, res) => send(res, await insights.dashboard(req.ctx!))));
insightsRouter.get('/trends', allow('VIEW_INSIGHTS'), ah(async (req, res) => send(res, await insights.trends(req.ctx!, parse(S.trends, req.query)))));
insightsRouter.get('/reorder', allow('VIEW_INSIGHTS'), ah(async (req, res) => send(res, await insights.reorderSuggestions(req.ctx!, parse(S.reorder, req.query)))));

export const reportsRouter = Router();
reportsRouter.use(authenticate);

reportsRouter.get('/valuation', allow('VIEW_INSIGHTS'), ah(async (req, res) => send(res, await insights.valuation(req.ctx!))));
reportsRouter.get('/reconciliation', allow('VIEW_INSIGHTS'), ah(async (req, res) => send(res, await insights.reconciliation(req.ctx!, parse(S.range, req.query)))));
// Historical exports stay available on a suspended store (FR-LIC-03).
reportsRouter.post('/export-audit', allow('EXPORT_REPORTS', { whenSuspended: true }), ah(async (req, res) => {
  send(res, await insights.auditExport(req.ctx!, parse(S.exportAudit, req.body)), { status: 201, message: 'Export recorded in audit trail.' });
}));

export const auditRouter = Router();
auditRouter.use(authenticate);

auditRouter.get('/', allow('VIEW_STORE_AUDIT'), ah(async (req, res) => send(res, await insights.queryAudit(req.ctx!, parse(S.audit, req.query)))));
