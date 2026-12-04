import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const KEY_LEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LEN);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

// Used when the user does not exist so login timing does not reveal account existence.
const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(KEY_LEN * 2)}`;

export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [saltHex, hashHex] = (stored ?? DUMMY_HASH).split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return stored !== undefined && timingSafeEqual(actual, expected);
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** a***@domain.in — for logs and audit entries on auth failures. */
export const maskEmail = (email: string) => email.replace(/^(.).*(@.*)$/, '$1***$2');
