import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after } from 'node:test';

// Must be set before any backend module (env.ts) is imported.
Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'error',
  MONGODB_URI: '', // in-process replica set
  MONGODB_DB: 'medistock_test',
  REFERENCE_DATE: '2026-12-03', // seed data is anchored to this store date
  SEED_DEMO_PASSWORD: 'demo-pass-123',
  AUTH_RATE_LIMIT_MAX: '100000',
  API_RATE_LIMIT_MAX: '100000',
  EXPOSE_DEV_TOKENS: 'true',
  ALLOW_DEMO_AUTH: 'false',
});

export const PASSWORD = 'demo-pass-123';
export const OWNER = 'amit@shreeganeshmed.in';
export const COUNTER = 'neha@shreeganeshmed.in';
export const INVENTORY = 'ravi@shreeganeshmed.in';
export const OPS = 'vikram.ops@medistock.in';

let started: Promise<{ baseUrl: string; server: Server }> | undefined;

export function startApp() {
  started ??= (async () => {
    const { connectDatabase } = await import('../src/config/database.ts');
    const { createApp } = await import('../src/app.ts');
    await connectDatabase();
    const server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`, server };
  })();
  return started;
}

after(async () => {
  if (!started) return;
  const { server } = await started;
  server.close();
  const { disconnectDatabase } = await import('../src/config/database.ts');
  await disconnectDatabase();
});

/** Wipes every collection (keeping indexes) and re-seeds the demo store. */
export async function resetData() {
  await startApp();
  const { db } = await import('../src/config/database.ts');
  const { seedDemoData } = await import('../src/db/seed.ts');
  for (const col of await db().collections()) await col.deleteMany({});
  await seedDemoData();
}

export async function getDb() {
  return (await import('../src/config/database.ts')).db();
}

export interface ApiResponse {
  status: number;
  body: { success: boolean; data: any; message: string; code?: string; errors?: { field: string; message: string }[] };
  headers: Headers;
}

/** Minimal cookie-jar client that echoes the CSRF token like the browser app will. */
export class Client {
  cookie = '';
  csrf = '';
  baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async request(method: string, path: string, body?: unknown): Promise<ApiResponse> {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: { 'content-type': 'application/json', cookie: this.cookie, 'x-csrf-token': this.csrf },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const json = (await res.json()) as ApiResponse['body'];
    if (json?.data?.csrfToken) this.csrf = json.data.csrfToken;
    return { status: res.status, body: json, headers: res.headers };
  }

  get = (path: string) => this.request('GET', path);
  post = (path: string, body: unknown = {}) => this.request('POST', path, body);
  put = (path: string, body: unknown = {}) => this.request('PUT', path, body);
  patch = (path: string, body: unknown = {}) => this.request('PATCH', path, body);
}

export async function login(email: string, password = PASSWORD): Promise<Client> {
  const { baseUrl } = await startApp();
  const client = new Client(baseUrl);
  const res = await client.post('/auth/login', { email, password });
  assert.equal(res.status, 200, `login failed for ${email}: ${JSON.stringify(res.body)}`);
  return client;
}

export async function anonymous(): Promise<Client> {
  return new Client((await startApp()).baseUrl);
}

export const key = (label: string) => `${label}-${Math.random().toString(36).slice(2, 12)}`;

/** A second, fully separate store (STR-05) with its own owner and one batch, for isolation tests. */
export async function createSecondStore() {
  const db = await getDb();
  const { hashPassword } = await import('../src/utils/security.ts');
  const { INITIAL_STORE_CONFIG } = await import('../../src/data/seedData.ts');
  await db.collection('stores').insertOne({ ...INITIAL_STORE_CONFIG, storeId: 'STR-05', storeName: 'Arogya Seva Chemist' });
  await db.collection('users').insertOne({
    id: 'USR-B1', storeId: 'STR-05', name: 'Sandeep Joshi', email: 'sandeep@arogyaseva.in', role: 'OWNER',
    active: true, lastActiveAt: new Date().toISOString(), passwordHash: await hashPassword(PASSWORD),
  });
  await db.collection('batches').insertOne({
    id: 'BAT-B1', storeId: 'STR-05', medicineId: 'MED-B1', batchNumber: 'B-1', expiryDate: '2027-12-31', expiryInputLabel: '12/2027',
    onHandQty: 10, sellableQty: 10, quarantinedQty: 0, disposedQty: 0, unitCost: 10, mrp: 12,
    quarantined: false, recalled: false, disposed: false, sourceRef: 'X', createdAt: new Date().toISOString(),
  });
  return login('sandeep@arogyaseva.in');
}
