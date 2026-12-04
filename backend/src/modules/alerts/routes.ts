import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import * as alerts from './service.ts';

const S = {
  list: z.object({ kind: z.enum(['EXPIRED', 'NEAR_EXPIRY', 'LOW_STOCK', 'STOCKOUT', 'RECALL', 'QUARANTINE']).optional() }),
};

export const alertsRouter = Router();
alertsRouter.use(authenticate);

alertsRouter.get('/', allow('VIEW_ALERTS'), ah(async (req, res) => {
  send(res, await alerts.listAlerts(req.ctx!, parse(S.list, req.query).kind));
}));

// Acknowledging is allowed on a suspended store: it changes no stock or money.
alertsRouter.post('/:id/acknowledge', allow('ACK_ALERT', { whenSuspended: true }), ah(async (req, res) => {
  send(res, await alerts.acknowledgeAlert(req.ctx!, req.params.id), { message: 'Alert acknowledged. Sale blocks remain active.' });
}));
