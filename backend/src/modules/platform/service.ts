import type { StoreEntitlement, SupportRequest } from '../../../../src/types/medistock.ts';
import { db, withTransaction } from '../../config/database.ts';
import { newId, nowIso, tenant } from '../../db/repo.ts';
import type { VerifiedContext } from '../../types/context.ts';
import { conflict, forbidden, notFound } from '../../utils/errors.ts';
import { recordAudit } from '../audit/service.ts';
import { getStoreConfig } from '../inventory/domain.ts';

const entitlements = () => db().collection<StoreEntitlement & { paymentRefKey?: string }>('store_entitlements');
const supportRequests = () => db().collection<SupportRequest>('support_requests');
const hidden = { projection: { _id: 0, paymentRefKey: 0 } };

/** Control-plane view only: licensing, support queue, platform audit. No store stock or sales (BR-005). */
export async function overview() {
  const [stores, requests, audit] = await Promise.all([
    entitlements().find({}, { ...hidden, sort: { storeId: 1 } }).toArray(),
    supportRequests().find({}, { projection: { _id: 0 }, sort: { requestedAt: -1 } }).toArray(),
    db().collection('audit_events').find({ scope: 'PLATFORM' }, { projection: { _id: 0 }, sort: { timestamp: -1 }, limit: 200 }).toArray(),
  ]);
  return { entitlements: stores, supportRequests: requests, auditEvents: audit };
}

/** FR-LIC-01 / BR-020: one-time payment reference may activate only one store. */
export async function verifyLicense(ctx: VerifiedContext, storeId: string, paymentRef: string) {
  const paymentRefKey = paymentRef.toLowerCase();
  return withTransaction(async (session) => {
    const ent = await entitlements().findOne({ storeId }, { session });
    if (!ent) throw notFound('Store entitlement');
    if (ent.status !== 'PENDING_VERIFICATION') throw conflict(`Store ${storeId} is already ${ent.status}.`);
    const reused = await entitlements().findOne({ paymentRefKey, storeId: { $ne: storeId } }, { session });
    if (reused) throw conflict(`Payment reference "${paymentRef}" is already used by another store (FR-LIC-01).`);
    const licenseRef = `LIC-${new Date().getFullYear()}-${storeId}-${newId('L').slice(2, 7)}`;
    const updated = await entitlements().findOneAndUpdate(
      { storeId, status: 'PENDING_VERIFICATION' },
      { $set: { status: 'ACTIVE', paymentRef, paymentRefKey, licenseRef, verifiedBy: ctx.userName, verifiedAt: nowIso() } },
      { session, returnDocument: 'after', ...hidden }
    );
    await recordAudit(ctx, { action: 'LICENSE_ACTIVATED', entity: `${storeId} (${licenseRef})`, reason: `Payment ref ${paymentRef}`, scope: 'PLATFORM', storeId }, session);
    return updated!;
  });
}

/** FR-LIC-03: suspension blocks operational writes; reads and exports stay available. */
export async function setSuspension(ctx: VerifiedContext, storeId: string, suspend: boolean, reason: string) {
  return withTransaction(async (session) => {
    const ent = await entitlements().findOne({ storeId }, { session });
    if (!ent) throw notFound('Store entitlement');
    if (suspend === (ent.status === 'SUSPENDED')) throw conflict(`Store ${storeId} is ${ent.status}.`);
    const updated = await entitlements().findOneAndUpdate(
      { storeId, status: ent.status },
      suspend ? { $set: { status: 'SUSPENDED', suspensionReason: reason } } : { $set: { status: 'ACTIVE' }, $unset: { suspensionReason: '' } },
      { session, returnDocument: 'after', ...hidden }
    );
    await recordAudit(ctx, { action: suspend ? 'STORE_SUSPENDED' : 'STORE_REACTIVATED', entity: storeId, reason, scope: 'PLATFORM', storeId }, session);
    return updated!;
  });
}

/** BR-005: read-only store snapshot only with active, unexpired owner consent; every attempt is audited. */
export async function inspectSupportRequest(ctx: VerifiedContext, id: string) {
  const request = await supportRequests().findOne({ id }, { projection: { _id: 0 } });
  if (!request) throw notFound('Support request');
  const consented =
    request.status === 'SCOPED_ACCESS_GRANTED' && request.ownerConsentGranted && !!request.accessExpiresAt && request.accessExpiresAt > nowIso();
  const audit = { entity: request.reference, scope: 'PLATFORM' as const, storeId: request.storeId };
  if (!consented) {
    await recordAudit(ctx, { ...audit, action: 'SUPPORT_INSPECTION', outcome: 'DENIED', reason: 'No active owner consent' });
    throw forbidden('Owner consent is required and must not be expired to inspect store data (FR-AUD-03).');
  }
  const t = tenant(request.storeId);
  const [store, medicines, batches, movements] = await Promise.all([
    getStoreConfig(request.storeId),
    t('medicines').count(),
    t('batches').find({}, { expiryDate: 1 }),
    t('stock_movements').find({}, { timestamp: -1 }, 100),
  ]);
  await recordAudit(ctx, { ...audit, action: 'SUPPORT_INSPECTION', reason: `Scoped read until ${request.accessExpiresAt}` });
  return { request, store, summary: { medicines, batches: batches.length }, batches, recentMovements: movements };
}

export async function resolveSupportRequest(ctx: VerifiedContext, id: string, note: string) {
  return withTransaction(async (session) => {
    const request = await supportRequests().findOne({ id }, { session });
    if (!request) throw notFound('Support request');
    if (request.status === 'RESOLVED') throw conflict(`${request.reference} is already resolved.`);
    const updated = await supportRequests().findOneAndUpdate(
      { id },
      // Resolving always revokes any scoped access.
      { $set: { status: 'RESOLVED', ownerConsentGranted: false, accessExpiresAt: nowIso(), resolutionNote: note } },
      { session, returnDocument: 'after', projection: { _id: 0 } }
    );
    await recordAudit(ctx, { action: 'SUPPORT_REQUEST_RESOLVED', entity: request.reference, reason: note, scope: 'PLATFORM', storeId: request.storeId }, session);
    return updated!;
  });
}
