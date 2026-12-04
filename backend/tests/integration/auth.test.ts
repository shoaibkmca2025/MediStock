import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { COUNTER, OWNER, PASSWORD, anonymous, getDb, login, resetData } from '../helpers.ts';
import { sha256 } from '../../src/utils/security.ts';

describe('authentication & sessions (FR-AUTH-01..04)', () => {
  before(resetData);

  it('login sets an HttpOnly SameSite session cookie and returns a CSRF token without secrets', async () => {
    const client = await anonymous();
    const res = await client.post('/auth/login', { email: OWNER.toUpperCase(), password: PASSWORD });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie') ?? '';
    assert.match(cookie, /medistock_sid=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.ok(res.body.data.csrfToken);
    assert.equal(res.body.data.user.role, 'OWNER');
    assert.ok(res.body.data.permissions.includes('VOID_SALE'));
    assert.doesNotMatch(JSON.stringify(res.body), /passwordHash|sessionHash|tokenHash/);
  });

  it('rejects wrong password and unknown email with the same generic 401', async () => {
    const client = await anonymous();
    const wrong = await client.post('/auth/login', { email: OWNER, password: 'nope-nope' });
    const unknown = await client.post('/auth/login', { email: 'ghost@example.com', password: 'nope-nope' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });

  it('requires a session and the CSRF header on writes', async () => {
    const anon = await anonymous();
    assert.equal((await anon.get('/auth/me')).status, 401);
    const owner = await login(OWNER);
    assert.equal((await owner.get('/auth/me')).status, 200);
    owner.csrf = 'forged';
    const res = await owner.post('/alerts/whatever/acknowledge');
    assert.equal(res.status, 403);
    assert.match(res.body.message, /CSRF/);
  });

  it('logout revokes the session server-side', async () => {
    const client = await login(COUNTER);
    const stolenCookie = client.cookie;
    assert.equal((await client.post('/auth/logout')).status, 200);
    client.cookie = stolenCookie; // replaying the old cookie must not work
    assert.equal((await client.get('/auth/me')).status, 401);
  });

  it('idle sessions expire with SESSION_EXPIRED and can be re-authenticated', async () => {
    const client = await login(COUNTER);
    const token = decodeURIComponent(client.cookie.split('=')[1]);
    const db = await getDb();
    await db.collection('sessions').updateOne({ sessionHash: sha256(token) }, { $set: { lastActivityAt: new Date(Date.now() - 31 * 60_000) } });
    const expired = await client.get('/sales/draft');
    assert.equal(expired.status, 401);
    assert.equal(expired.body.code, 'SESSION_EXPIRED');
    assert.equal((await client.post('/auth/reauthenticate', { password: 'wrong-pass' })).status, 401);
    assert.equal((await client.post('/auth/reauthenticate', { password: PASSWORD })).status, 200);
    assert.equal((await client.get('/sales/draft')).status, 200);
  });

  it('demo login is unavailable unless explicitly enabled', async () => {
    const res = await (await anonymous()).post('/auth/demo-login', { userId: 'USR-01' });
    assert.equal(res.status, 404);
  });
});

describe('password recovery (FR-AUTH-04)', () => {
  before(resetData);

  it('issues a single-use token, resets the password, and revokes existing sessions', async () => {
    const existing = await login(COUNTER);
    const anon = await anonymous();
    const requested = await anon.post('/auth/recovery/request', { email: COUNTER });
    assert.equal(requested.status, 200);
    const token = requested.body.data.devToken;
    assert.ok(token);

    assert.equal((await anon.post('/auth/recovery/reset', { token, newPassword: 'short' })).status, 422);
    assert.equal((await anon.post('/auth/recovery/reset', { token, newPassword: 'brand-new-pass' })).status, 200);
    assert.equal((await anon.post('/auth/recovery/reset', { token, newPassword: 'another-pass-1' })).status, 400, 'token reuse must fail');
    assert.equal((await existing.get('/auth/me')).status, 401, 'old sessions revoked');
    await login(COUNTER, 'brand-new-pass');
  });

  it('answers identically for unknown emails', async () => {
    const res = await (await anonymous()).post('/auth/recovery/request', { email: 'nobody@example.com' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.devToken, undefined);
  });
});

describe('staff invitations & control (FR-AUTH-03, FR-SET-03)', () => {
  before(resetData);

  it('owner invites; duplicate active invite is rejected; token is single-use', async () => {
    const owner = await login(OWNER);
    const invite = await owner.post('/store/invitations', { name: 'Priya Pawar', email: 'priya.p@shreeganeshmed.in', role: 'COUNTER' });
    assert.equal(invite.status, 201);
    const token = invite.body.data.inviteToken;
    assert.equal((await owner.post('/store/invitations', { name: 'Priya P', email: 'PRIYA.P@shreeganeshmed.in', role: 'COUNTER' })).status, 409);

    const anon = await anonymous();
    const accepted = await anon.post('/auth/invitations/accept', { token, password: 'priya-pass-1' });
    assert.equal(accepted.status, 201);
    assert.equal(accepted.body.data.user.role, 'COUNTER');
    assert.equal((await anon.post('/auth/invitations/accept', { token, password: 'priya-pass-1' })).status, 400);
    await login('priya.p@shreeganeshmed.in', 'priya-pass-1');
  });

  it('accepts the seeded demo invitation token (stored hashed)', async () => {
    const res = await (await anonymous()).post('/auth/invitations/accept', { token: 'MED-INV-94821A', password: 'priya-kale-1' });
    assert.equal(res.status, 201);
  });

  it('disabling a user revokes their sessions immediately and blocks login', async () => {
    const owner = await login(OWNER);
    const counter = await login(COUNTER);
    assert.equal((await owner.patch('/store/staff/USR-02/active', { active: false })).status, 200);
    assert.equal((await counter.get('/auth/me')).status, 401);
    assert.equal((await (await anonymous()).post('/auth/login', { email: COUNTER, password: PASSWORD })).status, 401);
    assert.equal((await owner.patch('/store/staff/USR-02/active', { active: true })).status, 200);
  });

  it('the last active owner cannot be disabled or demoted', async () => {
    const owner = await login(OWNER);
    const disable = await owner.patch('/store/staff/USR-01/active', { active: false });
    assert.equal(disable.status, 422);
    const demote = await owner.patch('/store/staff/USR-01/role', { role: 'COUNTER' });
    assert.equal(demote.status, 422);
  });

  it('role changes apply on the next request', async () => {
    const owner = await login(OWNER);
    const inventory = await login('ravi@shreeganeshmed.in');
    assert.equal((await inventory.get('/purchases/orders')).status, 200);
    assert.equal((await owner.patch('/store/staff/USR-03/role', { role: 'COUNTER' })).status, 200);
    assert.equal((await inventory.get('/purchases/orders')).status, 403);
  });
});
