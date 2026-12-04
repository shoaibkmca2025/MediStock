import { createApp } from './app.ts';
import { connectDatabase, disconnectDatabase } from './config/database.ts';
import { env } from './config/env.ts';
import { logger } from './config/logger.ts';
import { seedDemoData } from './db/seed.ts';

await connectDatabase();
if (env.SEED_DEMO_DATA) await seedDemoData();

const server = createApp().listen(env.PORT, () => {
  logger.info('Medistock API listening', { port: env.PORT, env: env.NODE_ENV });
});

async function shutdown(signal: string) {
  logger.info('Shutting down', { signal });
  server.close();
  await disconnectDatabase();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
