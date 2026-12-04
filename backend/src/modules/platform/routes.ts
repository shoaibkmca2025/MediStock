import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zText } from '../../utils/schemas.ts';
import * as platform from './service.ts';

const S = {
  verify: z.object({ paymentRef: zText(80) }),
  suspension: z.object({ suspend: z.boolean(), reason: zText(300) }),
  resolve: z.object({ note: zText(1000) }),
};

export const platformRouter = Router();
platformRouter.use(authenticate, allow('PLATFORM_OPS'));

platformRouter.get('/overview', ah(async (_req, res) => send(res, await platform.overview())));

platformRouter.post('/entitlements/:storeId/verify', ah(async (req, res) => {
  const ent = await platform.verifyLicense(req.ctx!, req.params.storeId, parse(S.verify, req.body).paymentRef);
  send(res, ent, { message: `Store ${ent.storeId} license verified and activated.`, reference: ent.licenseRef });
}));

platformRouter.post('/entitlements/:storeId/suspension', ah(async (req, res) => {
  const body = parse(S.suspension, req.body);
  const ent = await platform.setSuspension(req.ctx!, req.params.storeId, body.suspend, body.reason);
  send(res, ent, { message: body.suspend ? `Store ${ent.storeId} suspended.` : `Store ${ent.storeId} reactivated.` });
}));

platformRouter.get('/support-requests/:id/inspect', ah(async (req, res) => send(res, await platform.inspectSupportRequest(req.ctx!, req.params.id))));

platformRouter.post('/support-requests/:id/resolve', ah(async (req, res) => {
  send(res, await platform.resolveSupportRequest(req.ctx!, req.params.id, parse(S.resolve, req.body).note), {
    message: 'Support request resolved; scoped access revoked.',
  });
}));
