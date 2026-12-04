import type { Request, Response } from 'express';
import { env, isProduction } from '../config/env.ts';
import type { Permission } from '../constants/permissions.ts';
import { recordAudit } from '../modules/audit/service.ts';
import { resolveSession } from '../modules/auth/service.ts';
import { AppError, forbidden, unauthorized } from '../utils/errors.ts';
import { ah } from '../utils/http.ts';
import { safeEqual } from '../utils/security.ts';

export const SESSION_COOKIE = 'medistock_sid';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function readSessionToken(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === SESSION_COOKIE) return decodeURIComponent(value.join('='));
  }
  return undefined;
}

const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: isProduction, path: '/' });

export const setSessionCookie = (res: Response, token: string) =>
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: env.SESSION_TTL_HOURS * 3_600_000 });
export const clearSessionCookie = (res: Response) => res.clearCookie(SESSION_COOKIE, cookieOptions());

/** Session cookie -> VerifiedContext; state-changing requests must echo the session-bound CSRF token. */
export const authenticate = ah(async (req, _res, next) => {
  const token = readSessionToken(req);
  if (!token) throw unauthorized();
  const ctx = await resolveSession(token, req.correlationId);
  if (!SAFE_METHODS.has(req.method) && !safeEqual(req.get('x-csrf-token') ?? '', ctx.csrfToken)) {
    throw forbidden('Invalid or missing CSRF token.');
  }
  req.ctx = ctx;
  next();
});

/**
 * Deny-by-default permission guard (any-of). Writes on a SUSPENDED store are blocked (BR-004)
 * unless the route explicitly allows them (support requests, export audit).
 */
export function allow(permissions: Permission | Permission[], opts: { whenSuspended?: boolean } = {}) {
  const required = [permissions].flat();
  return ah(async (req, _res, next) => {
    const ctx = req.ctx;
    if (!ctx) throw unauthorized();
    if (!required.some((p) => ctx.permissions.includes(p))) {
      await recordAudit(ctx, {
        action: 'PERMISSION_DENIED',
        entity: `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`,
        outcome: 'DENIED',
        reason: required.join(' | '),
        scope: ctx.role === 'PLATFORM_OPS' ? 'PLATFORM' : 'TENANT',
      });
      throw forbidden();
    }
    if (!SAFE_METHODS.has(req.method) && ctx.entitlementStatus === 'SUSPENDED' && !opts.whenSuspended) {
      throw new AppError(
        403,
        'STORE_SUSPENDED',
        'Store license is suspended. Transactions are blocked; historical reads and exports remain available.'
      );
    }
    next();
  });
}
