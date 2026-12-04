import type { ClientSession } from 'mongodb';
import type { AuditEvent, UserRole } from '../../../../src/types/medistock.ts';
import { db } from '../../config/database.ts';
import { newId, nowIso } from '../../db/repo.ts';

export interface Actor {
  userName: string;
  role: UserRole;
  storeId: string;
  correlationId: string;
}

interface AuditInput {
  action: string;
  entity: string;
  outcome?: AuditEvent['outcome'];
  reason?: string;
  scope?: AuditEvent['scope'];
  storeId?: string; // target store for PLATFORM-scope events
}

/** Append-only audit record (FR-AUD-01). Pass the transaction session so audit commits with the change. */
export async function recordAudit(actor: Actor, input: AuditInput, session?: ClientSession) {
  const event: AuditEvent = {
    id: newId('AUD'),
    timestamp: nowIso(),
    correlationId: actor.correlationId,
    scope: input.scope ?? 'TENANT',
    storeId: input.storeId ?? actor.storeId,
    actorName: actor.userName,
    actorRole: actor.role,
    action: input.action,
    entity: input.entity,
    outcome: input.outcome ?? 'SUCCESS',
    ...(input.reason ? { reason: input.reason } : {}),
  };
  await db().collection('audit_events').insertOne({ ...event }, { session });
  return event;
}
