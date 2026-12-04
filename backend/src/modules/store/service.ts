import type { ClientSession } from 'mongodb';
import type { StaffInvitation, StoreConfig, StoreEntitlement, SupportRequest, UserRole } from '../../../../src/types/medistock.ts';
import { db, withTransaction } from '../../config/database.ts';
import type { Permission } from '../../constants/permissions.ts';
import { newId, nextNumber, nowIso, tenant } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { conflict, notFound, rejected } from '../../utils/errors.ts';
import { randomToken, sha256 } from '../../utils/security.ts';
import { recordAudit } from '../audit/service.ts';
import { refreshAlerts } from '../alerts/service.ts';
import { publicUser, revokeUserSessions, type UserDoc } from '../auth/service.ts';
import { getStoreConfig } from '../inventory/domain.ts';
import { getDraft } from '../sales/service.ts';

const users = () => db().collection<UserDoc>('users');
const invitations = () => db().collection<StaffInvitation & { storeId: string; tokenHash: string }>('staff_invitations');
const supportRequests = () => db().collection<SupportRequest>('support_requests');
const INVITE_TTL_MS = 7 * 24 * 60 * 60_000;
const SUPPORT_ACCESS_MS = 4 * 60 * 60_000;

async function listInvitations(storeId: string): Promise<StaffInvitation[]> {
  const now = nowIso();
  const docs = await invitations().find({ storeId }, { projection: { _id: 0, storeId: 0, tokenHash: 0 }, sort: { createdAt: -1 } }).toArray();
  // Tokens are stored hashed only; status EXPIRED is derived on read.
  return docs.map((i) => ({ ...i, token: '', status: i.status === 'PENDING' && i.expiresAt <= now ? 'EXPIRED' : i.status }));
}

/**
 * One-call hydration of everything the role may see (mirrors the frontend's workspace state).
 * shortcut: movement history is capped at the latest 500 rows; use /inventory/movements for full history.
 */
export async function getWorkspace(ctx: VerifiedContext) {
  await refreshAlerts(ctx.storeId);
  const t = tenant(ctx.storeId);
  const can = (...p: Permission[]) => p.some((x) => ctx.permissions.includes(x));
  const none = async () => [];
  const sections = {
    storeConfig: getStoreConfig(ctx.storeId),
    entitlements: db().collection<StoreEntitlement>('store_entitlements').find({ storeId: ctx.storeId }, { projection: { _id: 0, paymentRefKey: 0 } }).toArray(),
    staff: can('MANAGE_SETTINGS')
      ? listStaff(ctx)
      : users().find({ id: ctx.userId }).toArray().then((list) => list.map(publicUser)),
    invitations: can('MANAGE_SETTINGS') ? listInvitations(ctx.storeId) : none(),
    medicines: can('VIEW_INVENTORY') ? t('medicines').find({}, { brandName: 1 }) : none(),
    batches: can('VIEW_INVENTORY') ? t('batches').find({}, { expiryDate: 1 }) : none(),
    movements: can('VIEW_INVENTORY') ? t('stock_movements').find({}, { timestamp: -1 }, 500) : none(),
    counts: can('VIEW_INVENTORY') ? t('physical_counts').find({}, { submittedAt: -1 }, 200) : none(),
    suppliers: can('VIEW_PURCHASES') ? t('suppliers').find({}, { name: 1 }) : none(),
    purchaseOrders: can('VIEW_PURCHASES') ? t('purchase_orders').find({}, { createdAt: -1 }, 300) : none(),
    receipts: can('VIEW_PURCHASES') ? t('purchase_receipts').find({}, { committedAt: -1 }, 300) : none(),
    supplierPayments: can('VIEW_PURCHASES') ? t('supplier_payments').find({}, { recordedAt: -1 }, 300) : none(),
    sales: can('MAKE_SALE', 'DRAFT_RETURN') ? t('sales').find({}, { committedAt: -1 }, 300) : none(),
    returns: can('MAKE_SALE', 'VIEW_PURCHASES', 'DRAFT_RETURN') ? t('returns').find({}, { createdAt: -1 }, 300) : none(),
    alerts: can('VIEW_ALERTS') ? t('alerts').find({}, { resolved: 1, createdAt: -1 }, 300) : none(),
    monthlyMetrics: can('VIEW_DASHBOARD') ? t('monthly_metrics').find({}, { monthKey: -1 }, 24) : none(),
    auditEvents: can('VIEW_STORE_AUDIT') ? t('audit_events').find({}, { timestamp: -1 }, 200) : none(),
    supportRequests: can('MANAGE_SETTINGS')
      ? supportRequests().find({ storeId: ctx.storeId }, { projection: { _id: 0 }, sort: { requestedAt: -1 } }).toArray()
      : none(),
    saleDraft: can('MAKE_SALE') ? getDraft(ctx) : Promise.resolve(null),
  };
  const values = await Promise.all(Object.values(sections));
  return Object.fromEntries(Object.keys(sections).map((key, i) => [key, values[i]]));
}

export async function updateStoreConfig(ctx: VerifiedContext, patch: Partial<StoreConfig>) {
  const current = await getStoreConfig(ctx.storeId);
  const next = { ...current, ...patch };
  if (next.emailDigestEnabled && !next.digestRecipient) {
    throw rejected('A digest recipient email is required when the email digest is enabled.', 'digestRecipient');
  }
  return withTransaction(async (session) => {
    const updated = await db()
      .collection<StoreConfig>('stores')
      .findOneAndUpdate({ storeId: ctx.storeId }, { $set: patch }, { session, returnDocument: 'after', projection: { _id: 0 } });
    await recordAudit(ctx, { action: 'STORE_CONFIG_UPDATED', entity: ctx.storeId, reason: `Updated: ${Object.keys(patch).join(', ')}` }, session);
    return updated!;
  });
}

// ---------- Staff ----------

export const listStaff = async (ctx: VerifiedContext) =>
  (await users().find({ storeId: ctx.storeId }).toArray()).map(publicUser);

export async function inviteStaff(ctx: VerifiedContext, input: { name: string; email: string; role: UserRole }) {
  if (await users().findOne({ email: input.email })) throw conflict('A user with this email already exists.');
  const active = await invitations().findOne({ storeId: ctx.storeId, email: input.email, status: 'PENDING', expiresAt: { $gt: nowIso() } });
  if (active) throw conflict('Duplicate active invitation rejected (FR-AUTH-03).');

  const token = randomToken(24);
  const invitation = {
    id: newId('INV'),
    email: input.email,
    name: input.name,
    role: input.role,
    expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
    status: 'PENDING' as const,
    createdAt: nowIso(),
  };
  await withTransaction(async (session) => {
    await invitations().insertOne({ ...invitation, token: '', storeId: ctx.storeId, tokenHash: sha256(token) }, { session });
    await recordAudit(ctx, { action: 'STAFF_INVITED', entity: `${input.email} (${input.role})` }, session);
  });
  // DEC-010: the single-use token is returned once so the owner can share it; only its hash is stored.
  return { invitation: { ...invitation, token: '' }, inviteToken: token };
}

/** Serializes concurrent staff changes per store so two owners cannot demote/disable each other at once. */
const lockStaff = (storeId: string, session: ClientSession) =>
  db().collection('stores').updateOne({ storeId }, { $inc: { staffVersion: 1 } }, { session });

async function assertNotLastOwner(storeId: string, target: UserDoc, session: ClientSession) {
  if (target.role !== 'OWNER' || !target.active) return;
  const owners = await users().countDocuments({ storeId, role: 'OWNER', active: true }, { session });
  if (owners <= 1) throw rejected('The last active store owner cannot be disabled or demoted (FR-SET-03).');
}

export async function setStaffActive(ctx: VerifiedContext, staffId: string, active: boolean) {
  return withTransaction(async (session) => {
    await lockStaff(ctx.storeId, session);
    const target = await users().findOne({ id: staffId, storeId: ctx.storeId }, { session });
    if (!target) throw notFound('Staff member');
    if (!active) await assertNotLastOwner(ctx.storeId, target, session);
    const updated = await users().findOneAndUpdate({ id: staffId, storeId: ctx.storeId }, { $set: { active } }, { session, returnDocument: 'after' });
    if (!active) await revokeUserSessions(staffId, session); // BR-003: immediate revocation
    await recordAudit(ctx, { action: active ? 'STAFF_ENABLED' : 'STAFF_DISABLED', entity: target.name }, session);
    return publicUser(updated!);
  });
}

export async function changeStaffRole(ctx: VerifiedContext, staffId: string, role: UserRole) {
  return withTransaction(async (session) => {
    await lockStaff(ctx.storeId, session);
    const target = await users().findOne({ id: staffId, storeId: ctx.storeId }, { session });
    if (!target) throw notFound('Staff member');
    if (target.role === role) return publicUser(target);
    if (role !== 'OWNER') await assertNotLastOwner(ctx.storeId, target, session);
    const updated = await users().findOneAndUpdate({ id: staffId, storeId: ctx.storeId }, { $set: { role } }, { session, returnDocument: 'after' });
    await recordAudit(ctx, { action: 'STAFF_ROLE_CHANGED', entity: `${target.name}: ${target.role} → ${role}` }, session);
    return publicUser(updated!);
  });
}

// ---------- Support requests (FR-OPS-02, FR-AUD-03) ----------

export const listSupportRequests = (ctx: VerifiedContext) =>
  supportRequests().find({ storeId: ctx.storeId }, { projection: { _id: 0 }, sort: { requestedAt: -1 } }).toArray();

export async function createSupportRequest(ctx: VerifiedContext, input: { type: SupportRequest['type']; description: string }) {
  const config = await getStoreConfig(ctx.storeId);
  return withTransaction(async (session) => {
    const request: SupportRequest = {
      id: newId('SUPREQ'),
      reference: await nextNumber(ctx.storeId, 'SUP', session),
      storeId: ctx.storeId,
      storeName: config.storeName,
      type: input.type,
      description: input.description,
      requestedBy: ctx.userName,
      requestedAt: nowIso(),
      status: 'OPEN',
      ownerConsentGranted: false,
    };
    await supportRequests().insertOne({ ...request }, { session });
    await recordAudit(ctx, { action: 'SUPPORT_REQUEST_CREATED', entity: `${request.reference} (${request.type})` }, session);
    return request;
  });
}

/** Owner grants (time-limited, 4h) or revokes Platform Ops read access for one request. */
export async function setSupportConsent(ctx: VerifiedContext, id: string, grant: boolean) {
  return withTransaction(async (session) => {
    const request = await supportRequests().findOne({ id, storeId: ctx.storeId }, { session });
    if (!request) throw notFound('Support request');
    if (request.status === 'RESOLVED') throw conflict(`${request.reference} is already resolved.`);
    const update = grant
      ? { $set: { ownerConsentGranted: true, status: 'SCOPED_ACCESS_GRANTED' as const, accessExpiresAt: new Date(Date.now() + SUPPORT_ACCESS_MS).toISOString() } }
      : { $set: { ownerConsentGranted: false, status: 'OPEN' as const }, $unset: { accessExpiresAt: '' as const } };
    const updated = await supportRequests().findOneAndUpdate({ id, storeId: ctx.storeId }, update, { session, returnDocument: 'after', projection: { _id: 0 } });
    await recordAudit(ctx, { action: grant ? 'SUPPORT_ACCESS_GRANTED' : 'SUPPORT_ACCESS_REVOKED', entity: request.reference }, session);
    return updated!;
  });
}
