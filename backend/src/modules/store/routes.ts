import { Router } from 'express';
import { z } from 'zod';
import { allow, authenticate } from '../../middlewares/auth.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zEmail, zStoreRole, zText } from '../../utils/schemas.ts';
import { getStoreConfig } from '../inventory/domain.ts';
import * as store from './service.ts';

const isTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const S = {
  config: z
    .object({
      storeCode: zText(60),
      storeName: zText(120),
      city: zText(60),
      address: zText(300),
      gstin: zText(15),
      dlNumber: zText(60),
      phone: zText(30),
      timezone: z.string().refine(isTimezone, 'Unknown timezone'),
      currency: z.literal('INR'),
      nearExpiryDays: z.number().int().min(1).max(365),
      defaultLeadDays: z.number().int().min(1).max(90),
      defaultSafetyDays: z.number().int().min(0).max(90),
      maxCounterDiscountPct: z.number().min(0).max(25),
      taxRatePct: z.number().min(0).max(28),
      expiryInterpretation: z.enum(['END_OF_MONTH', 'FIRST_OF_MONTH']),
      receiptFooter: z.string().trim().max(300),
      emailDigestEnabled: z.boolean(),
      digestRecipient: z.union([z.literal(''), zEmail]),
    })
    .partial(),
  invite: z.object({ name: zText(120), email: zEmail, role: zStoreRole }),
  active: z.object({ active: z.boolean() }),
  role: z.object({ role: zStoreRole }),
  support: z.object({
    type: z.enum(['DATA_CORRECTION', 'EXPORT_ARCHIVE', 'BACKUP_RESTORE', 'ACCOUNT_CLOSURE', 'INCIDENT']),
    description: zText(1000),
  }),
  consent: z.object({ grant: z.boolean() }),
};

export const storeRouter = Router();
storeRouter.use(authenticate);

// Any store member; content is filtered by the caller's permissions inside the service.
storeRouter.get('/workspace', allow(['VIEW_DASHBOARD', 'VIEW_INVENTORY', 'MAKE_SALE']), ah(async (req, res) => {
  send(res, await store.getWorkspace(req.ctx!));
}));

storeRouter.get('/config', allow(['VIEW_DASHBOARD', 'MANAGE_SETTINGS']), ah(async (req, res) => {
  send(res, await getStoreConfig(req.ctx!.storeId));
}));

storeRouter.patch('/config', allow('MANAGE_SETTINGS'), ah(async (req, res) => {
  send(res, await store.updateStoreConfig(req.ctx!, parse(S.config, req.body)), { message: 'Store configuration saved.' });
}));

storeRouter.get('/staff', allow('MANAGE_SETTINGS'), ah(async (req, res) => send(res, await store.listStaff(req.ctx!))));

storeRouter.post('/invitations', allow('MANAGE_SETTINGS'), ah(async (req, res) => {
  const result = await store.inviteStaff(req.ctx!, parse(S.invite, req.body));
  send(res, result, { status: 201, message: `Single-use invitation created for ${result.invitation.name}.` });
}));

storeRouter.patch('/staff/:staffId/active', allow('MANAGE_SETTINGS'), ah(async (req, res) => {
  const { active } = parse(S.active, req.body);
  const user = await store.setStaffActive(req.ctx!, req.params.staffId, active);
  send(res, user, { message: active ? `${user.name} re-enabled.` : `${user.name} disabled; active sessions revoked.` });
}));

storeRouter.patch('/staff/:staffId/role', allow('MANAGE_SETTINGS'), ah(async (req, res) => {
  const user = await store.changeStaffRole(req.ctx!, req.params.staffId, parse(S.role, req.body).role);
  send(res, user, { message: `${user.name} is now ${user.role}.` });
}));

storeRouter.get('/support-requests', allow('MANAGE_SETTINGS'), ah(async (req, res) => send(res, await store.listSupportRequests(req.ctx!))));

storeRouter.post('/support-requests', allow('MANAGE_SETTINGS', { whenSuspended: true }), ah(async (req, res) => {
  const request = await store.createSupportRequest(req.ctx!, parse(S.support, req.body));
  send(res, request, { status: 201, message: `Support request ${request.reference} logged.`, reference: request.reference });
}));

storeRouter.patch('/support-requests/:id/consent', allow('MANAGE_SETTINGS', { whenSuspended: true }), ah(async (req, res) => {
  const { grant } = parse(S.consent, req.body);
  send(res, await store.setSupportConsent(req.ctx!, req.params.id, grant), {
    message: grant ? 'Time-limited (4h) scoped read access granted to Platform Ops.' : 'Support access revoked.',
  });
}));
