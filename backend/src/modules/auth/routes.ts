import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.ts';
import { authenticate, clearSessionCookie, readSessionToken, setSessionCookie } from '../../middlewares/auth.ts';
import { rateLimit } from '../../middlewares/rateLimit.ts';
import { unauthorized } from '../../utils/errors.ts';
import { ah, parse, send } from '../../utils/http.ts';
import { zEmail, zId, zPassword } from '../../utils/schemas.ts';
import * as auth from './service.ts';

const S = {
  login: z.object({ email: zEmail, password: z.string().min(1).max(128) }),
  demoLogin: z.object({ userId: zId }),
  reauth: z.object({ password: z.string().max(128).optional() }),
  recovery: z.object({ email: zEmail }),
  reset: z.object({ token: z.string().min(10).max(200), newPassword: zPassword }),
  accept: z.object({ token: z.string().trim().min(4).max(200), password: zPassword }),
};

export const authRouter = Router();
const limiter = rateLimit(env.AUTH_RATE_LIMIT_MAX, 15 * 60_000);

authRouter.post('/login', limiter, ah(async (req, res) => {
  const body = parse(S.login, req.body);
  const { token, view } = await auth.login(body.email, body.password, req.correlationId);
  setSessionCookie(res, token);
  send(res, view, { message: 'Signed in.' });
}));

authRouter.post('/demo-login', limiter, ah(async (req, res) => {
  const body = parse(S.demoLogin, req.body);
  const { token, view } = await auth.demoLogin(body.userId, req.correlationId);
  setSessionCookie(res, token);
  send(res, view, { message: 'Signed in.' });
}));

authRouter.post('/logout', authenticate, ah(async (req, res) => {
  await auth.logout(req.ctx!);
  clearSessionCookie(res);
  send(res, null, { message: 'Signed out.' });
}));

authRouter.get('/me', authenticate, ah(async (req, res) => send(res, await auth.me(req.ctx!))));

authRouter.post('/reauthenticate', limiter, ah(async (req, res) => {
  const token = readSessionToken(req);
  if (!token) throw unauthorized();
  const body = parse(S.reauth, req.body);
  send(res, await auth.reauthenticate(token, body.password, req.correlationId), { message: 'Session verified.' });
}));

authRouter.post('/recovery/request', limiter, ah(async (req, res) => {
  const body = parse(S.recovery, req.body);
  const result = await auth.requestRecovery(body.email, req.correlationId);
  send(res, result, { message: 'If the account exists, a recovery link has been issued.' });
}));

authRouter.post('/recovery/reset', limiter, ah(async (req, res) => {
  const body = parse(S.reset, req.body);
  await auth.resetPassword(body.token, body.newPassword, req.correlationId);
  send(res, null, { message: 'Password updated. Sign in with your new password.' });
}));

authRouter.post('/invitations/accept', limiter, ah(async (req, res) => {
  const body = parse(S.accept, req.body);
  send(res, { user: await auth.acceptInvitation(body.token, body.password, req.correlationId) }, {
    status: 201,
    message: 'Invitation accepted. You can now sign in.',
  });
}));
