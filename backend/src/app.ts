import express, { Router } from 'express';
import { pingDatabase } from './config/database.ts';
import { env } from './config/env.ts';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.ts';
import { rateLimit } from './middlewares/rateLimit.ts';
import { requestContext } from './middlewares/requestContext.ts';
import { authRouter } from './modules/auth/routes.ts';
import { storeRouter } from './modules/store/routes.ts';
import { catalogRouter } from './modules/catalog/routes.ts';
import { inventoryRouter } from './modules/inventory/routes.ts';
import { suppliersRouter, purchasesRouter } from './modules/procurement/routes.ts';
import { salesRouter, returnsRouter, actionsRouter } from './modules/sales/routes.ts';
import { alertsRouter } from './modules/alerts/routes.ts';
import { insightsRouter, reportsRouter, auditRouter } from './modules/insights/routes.ts';
import { platformRouter } from './modules/platform/routes.ts';
import { AppError } from './utils/errors.ts';
import { ah } from './utils/http.ts';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY ? 1 : false);
  // Flat string query values only: blocks `?q[$ne]=` style operator injection at the parser.
  app.set('query parser', 'simple');
  app.use(requestContext);
  app.use(express.json({ limit: '1mb' }));

  const api = Router();
  api.get('/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', timestamp: new Date().toISOString() } });
  });
  api.get('/ready', ah(async (_req, res) => {
    try {
      await pingDatabase();
    } catch {
      throw new AppError(503, 'NOT_READY', 'Database unavailable.');
    }
    res.json({ success: true, data: { status: 'ready' } });
  }));

  api.use(rateLimit(env.API_RATE_LIMIT_MAX, 60_000));
  api.use('/auth', authRouter);
  api.use('/store', storeRouter);
  api.use('/catalog', catalogRouter);
  api.use('/inventory', inventoryRouter);
  api.use('/suppliers', suppliersRouter);
  api.use('/purchases', purchasesRouter);
  api.use('/sales', salesRouter);
  api.use('/returns', returnsRouter);
  api.use('/actions', actionsRouter);
  api.use('/alerts', alertsRouter);
  api.use('/insights', insightsRouter);
  api.use('/reports', reportsRouter);
  api.use('/audit', auditRouter);
  api.use('/platform', platformRouter);

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
