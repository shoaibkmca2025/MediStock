import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const flag = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Unset => in-process MongoDB replica set (local dev/tests only, DEC-008).
  MONGODB_URI: z.string().optional(),
  MONGODB_DB: z.string().default('medistock'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(30),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  API_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(600),
  TRUST_PROXY: flag,
  ALLOW_DEMO_AUTH: flag,
  EXPOSE_DEV_TOKENS: flag,
  SEED_DEMO_DATA: flag,
  SEED_DEMO_PASSWORD: z.string().min(8).optional(),
  REFERENCE_DATE: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

// Empty strings in .env mean "unset".
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.safeParse(raw);
if (!parsed.success) {
  const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${detail}`);
}
export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';

if (isProduction) {
  const unsafe = [
    !env.MONGODB_URI && 'MONGODB_URI is required',
    env.ALLOW_DEMO_AUTH && 'ALLOW_DEMO_AUTH must be false',
    env.EXPOSE_DEV_TOKENS && 'EXPOSE_DEV_TOKENS must be false',
    env.REFERENCE_DATE && 'REFERENCE_DATE must be unset',
    env.SEED_DEMO_DATA && 'SEED_DEMO_DATA must be false',
  ].filter(Boolean);
  if (unsafe.length) throw new Error(`Unsafe production configuration: ${unsafe.join('; ')}`);
}
