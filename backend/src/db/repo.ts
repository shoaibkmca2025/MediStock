import { randomBytes } from 'node:crypto';
import type { ClientSession, Document, Filter, Sort, UpdateFilter } from 'mongodb';
import { db } from '../config/database.ts';

/**
 * Tenant-scoped data access (BR-001). Every filter and insert is forced to the caller's storeId,
 * so a client-supplied id from another store can only ever yield "not found".
 */
export function tenant(storeId: string, session?: ClientSession) {
  return <T extends Document = Document>(name: string) => {
    const col = db().collection(name);
    const scope = (q: Filter<Document> = {}) => ({ ...q, storeId });
    const read = { session, projection: { _id: 0, storeId: 0 } };
    return {
      find: (q?: Filter<Document>, sort: Sort = {}, limit = 0, skip = 0) =>
        col.find(scope(q), { ...read, sort, limit, skip }).toArray() as unknown as Promise<T[]>,
      findOne: (q: Filter<Document>) => col.findOne(scope(q), read) as Promise<T | null>,
      count: (q?: Filter<Document>) => col.countDocuments(scope(q), { session }),
      insert: async (doc: T) => {
        await col.insertOne({ ...doc, storeId }, { session });
        return doc;
      },
      insertMany: async (docs: T[]) => {
        if (docs.length) await col.insertMany(docs.map((d) => ({ ...d, storeId })), { session });
      },
      update: (q: Filter<Document>, u: UpdateFilter<Document> | Document[]) => col.updateOne(scope(q), u, { session }),
      updateMany: (q: Filter<Document>, u: UpdateFilter<Document>) => col.updateMany(scope(q), u, { session }),
      findOneAndUpdate: (q: Filter<Document>, u: UpdateFilter<Document> | Document[], upsert = false) =>
        col.findOneAndUpdate(scope(q), u, { ...read, returnDocument: 'after', upsert }) as Promise<T | null>,
      aggregate: <R = Document>(pipeline: Document[]) =>
        col.aggregate([{ $match: { storeId } }, ...pipeline], { session }).toArray() as Promise<R[]>,
    };
  };
}

export type TenantRepo = ReturnType<typeof tenant>;

export const newId = (prefix: string) => `${prefix}-${randomBytes(5).toString('hex').toUpperCase()}`;

/** Store-scoped human-readable sequence, e.g. SAL-2026-0915. Runs inside the caller's transaction. */
export async function nextNumber(storeId: string, prefix: string, session?: ClientSession): Promise<string> {
  const year = new Date().getFullYear();
  const counter = await db()
    .collection<{ _id: string; seq: number }>('counters')
    .findOneAndUpdate({ _id: `${storeId}:${prefix}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
  return `${prefix}-${year}-${String(counter!.seq).padStart(4, '0')}`;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const nowIso = () => new Date().toISOString();
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
