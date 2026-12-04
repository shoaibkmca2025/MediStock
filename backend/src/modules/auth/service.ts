import type { ClientSession } from 'mongodb';
import type { StaffMember, StoreConfig, StoreEntitlement, UserRole } from '../../../../src/types/medistock.ts';
import { db, withTransaction } from '../../config/database.ts';
import { env } from '../../config/env.ts';
import { logger } from '../../config/logger.ts';
import { ROLE_PERMISSIONS } from '../../constants/permissions.ts';
import { newId, nowIso } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { AppError, conflict, notFound, sessionExpired, unauthorized } from '../../utils/errors.ts';
import { hashPassword, maskEmail, randomToken, sha256, verifyPassword } from '../../utils/security.ts';
import { recordAudit } from '../audit/service.ts';

export interface UserDoc extends StaffMember {
  storeId: string;
  passwordHash?: string;
  createdAt?: string;
}

interface SessionDoc {
  sessionHash: string;
  userId: string;
  storeId: string;
  csrfToken: string;
  createdAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

const users = () => db().collection<UserDoc>('users');
const sessions = () => db().collection<SessionDoc>('sessions');
const IDLE_MS = () => env.SESSION_IDLE_MINUTES * 60_000;
const invalidToken = (what: string) => new AppError(400, 'BAD_REQUEST', `Invalid, already used, or expired ${what}.`);

/** Never serialize credentials or internal fields. */
export function publicUser(user: UserDoc): StaffMember {
  const { passwordHash, storeId, createdAt, _id, ...rest } = user as UserDoc & { _id?: unknown };
  return rest;
}

const actorOf = (user: UserDoc, correlationId: string) => ({
  userName: user.name,
  role: user.role,
  storeId: user.storeId,
  correlationId,
});
const scopeOf = (role: UserRole) => (role === 'PLATFORM_OPS' ? 'PLATFORM' : 'TENANT') as 'PLATFORM' | 'TENANT';

async function buildSessionView(user: UserDoc, csrfToken: string) {
  const isOps = user.role === 'PLATFORM_OPS';
  const [storeConfig, entitlement] = isOps
    ? [null, null]
    : await Promise.all([
        db().collection<StoreConfig>('stores').findOne({ storeId: user.storeId }, { projection: { _id: 0 } }),
        db().collection<StoreEntitlement>('store_entitlements').findOne({ storeId: user.storeId }, { projection: { _id: 0, paymentRefKey: 0 } }),
      ]);
  return { user: publicUser(user), storeConfig, entitlement, permissions: ROLE_PERMISSIONS[user.role], csrfToken };
}

async function startSession(user: UserDoc, correlationId: string, action: string) {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const now = new Date();
  await sessions().insertOne({
    sessionHash: sha256(token),
    userId: user.id,
    storeId: user.storeId,
    csrfToken,
    createdAt: now,
    lastActivityAt: now,
    expiresAt: new Date(now.getTime() + env.SESSION_TTL_HOURS * 3_600_000),
    revokedAt: null,
  });
  await users().updateOne({ id: user.id }, { $set: { lastActiveAt: now.toISOString() } });
  await recordAudit(actorOf(user, correlationId), { action, entity: user.email, scope: scopeOf(user.role) });
  return { token, view: await buildSessionView(user, csrfToken) };
}

export async function login(email: string, password: string, correlationId: string) {
  const user = await users().findOne({ email: email.toLowerCase() });
  const valid = await verifyPassword(password, user?.passwordHash);
  if (!user || !valid || !user.active) {
    if (user) {
      await recordAudit(
        { userName: maskEmail(user.email), role: user.role, storeId: user.storeId, correlationId },
        { action: 'LOGIN_FAILED', entity: maskEmail(user.email), outcome: 'DENIED', scope: scopeOf(user.role) }
      );
    } else {
      logger.warn('Login failed for unknown account', { email: maskEmail(email), correlationId });
    }
    throw unauthorized('Invalid credentials.');
  }
  return startSession(user, correlationId, 'USER_SIGN_IN');
}

/** Passwordless persona login for local demos only (DEC-004). */
export async function demoLogin(userId: string, correlationId: string) {
  if (!env.ALLOW_DEMO_AUTH) throw notFound('Route');
  const user = await users().findOne({ id: userId, active: true });
  if (!user) throw unauthorized('Invalid credentials.');
  return startSession(user, correlationId, 'USER_SIGN_IN');
}

export async function resolveSession(token: string, correlationId: string): Promise<VerifiedContext> {
  const sessionHash = sha256(token);
  const session = await sessions().findOne({ sessionHash, revokedAt: null });
  const now = Date.now();
  if (!session || session.expiresAt.getTime() <= now) throw unauthorized();
  if (now - session.lastActivityAt.getTime() > IDLE_MS()) throw sessionExpired();

  const user = await users().findOne({ id: session.userId, storeId: session.storeId });
  if (!user || !user.active) throw unauthorized();

  const entitlement =
    user.role === 'PLATFORM_OPS'
      ? null
      : await db().collection<StoreEntitlement>('store_entitlements').findOne({ storeId: user.storeId });

  // Throttle activity writes to once a minute per session.
  if (now - session.lastActivityAt.getTime() > 60_000) {
    await sessions().updateOne({ sessionHash }, { $set: { lastActivityAt: new Date(now) } });
  }

  return {
    userId: user.id,
    userName: user.name,
    email: user.email,
    role: user.role, // read from the user record so role changes apply on the next request
    storeId: user.storeId,
    permissions: ROLE_PERMISSIONS[user.role],
    entitlementStatus: entitlement?.status ?? 'NONE',
    sessionHash,
    csrfToken: session.csrfToken,
    correlationId,
  };
}

export async function me(ctx: VerifiedContext) {
  const user = await users().findOne({ id: ctx.userId });
  if (!user) throw unauthorized();
  return buildSessionView(user, ctx.csrfToken);
}

/** Re-validates an idle-expired (but not revoked/absolute-expired) session; drafts stay intact client-side. */
export async function reauthenticate(token: string, password: string | undefined, correlationId: string) {
  const sessionHash = sha256(token);
  const session = await sessions().findOne({ sessionHash, revokedAt: null, expiresAt: { $gt: new Date() } });
  const user = session ? await users().findOne({ id: session.userId, active: true }) : null;
  const passwordOk = env.ALLOW_DEMO_AUTH && !password ? true : await verifyPassword(password ?? '', user?.passwordHash);
  if (!session || !user || !passwordOk) throw unauthorized('Invalid credentials.');
  const csrfToken = randomToken(24);
  await sessions().updateOne({ sessionHash }, { $set: { lastActivityAt: new Date(), csrfToken } });
  await recordAudit(actorOf(user, correlationId), { action: 'SESSION_REAUTHENTICATED', entity: user.id, scope: scopeOf(user.role) });
  return buildSessionView(user, csrfToken);
}

export async function logout(ctx: VerifiedContext) {
  await sessions().updateOne({ sessionHash: ctx.sessionHash }, { $set: { revokedAt: new Date() } });
}

export async function revokeUserSessions(userId: string, session?: ClientSession) {
  await sessions().updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
}

export async function requestRecovery(email: string, correlationId: string) {
  const user = await users().findOne({ email: email.toLowerCase(), active: true });
  if (!user) return {};
  const token = randomToken(32);
  const recoveries = db().collection('password_recoveries');
  await recoveries.updateMany({ userId: user.id, usedAt: null }, { $set: { usedAt: new Date(), superseded: true } });
  await recoveries.insertOne({
    id: newId('RCV'),
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 60 * 60_000),
    usedAt: null,
    createdAt: new Date(),
  });
  await recordAudit(actorOf(user, correlationId), { action: 'PASSWORD_RECOVERY_REQUESTED', entity: maskEmail(user.email), scope: scopeOf(user.role) });
  // TODO(email): deliver the link via the email provider once configured (docs/TODO.md, blocked).
  return env.EXPOSE_DEV_TOKENS ? { devToken: token } : {};
}

export async function resetPassword(token: string, newPassword: string, correlationId: string) {
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (session) => {
    const rec = await db()
      .collection('password_recoveries')
      .findOneAndUpdate(
        { tokenHash: sha256(token), usedAt: null, expiresAt: { $gt: new Date() } },
        { $set: { usedAt: new Date() } },
        { session }
      );
    if (!rec) throw invalidToken('recovery token');
    const user = await users().findOneAndUpdate(
      { id: rec.userId, active: true },
      { $set: { passwordHash } },
      { session, returnDocument: 'after' }
    );
    if (!user) throw invalidToken('recovery token');
    await revokeUserSessions(user.id, session);
    await recordAudit(actorOf(user, correlationId), { action: 'PASSWORD_RESET', entity: maskEmail(user.email), scope: scopeOf(user.role) }, session);
  });
}

export async function acceptInvitation(token: string, password: string, correlationId: string) {
  const passwordHash = await hashPassword(password);
  return withTransaction(async (session) => {
    const invitation = await db()
      .collection('staff_invitations')
      .findOneAndUpdate(
        { tokenHash: sha256(token.trim()), status: 'PENDING', expiresAt: { $gt: nowIso() } },
        { $set: { status: 'ACCEPTED', acceptedAt: nowIso() } },
        { session, returnDocument: 'after' }
      );
    if (!invitation) throw invalidToken('invitation token');
    if (await users().findOne({ email: invitation.email }, { session })) {
      throw conflict('An account with this email already exists.');
    }
    const user: UserDoc = {
      id: newId('USR'),
      storeId: invitation.storeId,
      name: invitation.name,
      email: invitation.email,
      role: invitation.role,
      active: true,
      lastActiveAt: nowIso(),
      createdAt: nowIso(),
      passwordHash,
    };
    await users().insertOne({ ...user }, { session });
    await recordAudit(actorOf(user, correlationId), { action: 'INVITATION_ACCEPTED', entity: `${user.email} (${user.role})` }, session);
    return publicUser(user);
  });
}
