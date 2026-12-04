import { MongoClient, type ClientSession, type Db } from 'mongodb';
import { env } from './env.ts';
import { logger } from './logger.ts';
import { ensureIndexes } from '../db/indexes.ts';

let client: MongoClient | undefined;
let database: Db | undefined;
let memoryServer: { stop(): Promise<unknown> } | undefined;

export async function connectDatabase(): Promise<Db> {
  let uri = env.MONGODB_URI;
  if (!uri) {
    // DEC-008: real mongod replica set in-process so transactions behave exactly as in production.
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    memoryServer = replSet;
    uri = replSet.getUri();
    logger.info('Started in-process MongoDB replica set (no MONGODB_URI set)');
  }
  // ignoreUndefined: optional fields stay absent instead of being stored as null.
  client = new MongoClient(uri, { ignoreUndefined: true });
  await client.connect();
  database = client.db(env.MONGODB_DB);
  await ensureIndexes(database);
  return database;
}

export function db(): Db {
  if (!database) throw new Error('Database not connected');
  return database;
}

export async function disconnectDatabase() {
  await client?.close();
  await memoryServer?.stop();
  client = database = memoryServer = undefined;
}

export const pingDatabase = () => db().command({ ping: 1 });

/**
 * Runs fn inside a MongoDB transaction. The driver may retry fn on transient errors,
 * so fn must have no side effects outside the session (no audit-only writes, no logging of success).
 */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  if (!client) throw new Error('Database not connected');
  return client.withSession((session) => session.withTransaction(() => fn(session)));
}
