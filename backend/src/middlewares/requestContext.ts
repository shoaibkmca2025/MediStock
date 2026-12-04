import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { isProduction } from '../config/env.ts';
import { logger } from '../config/logger.ts';

/** Correlation id, API security headers, and one structured access-log line per request. */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const started = process.hrtime.bigint();
  req.correlationId = `REQ-${randomBytes(6).toString('hex').toUpperCase()}`;
  res.setHeader('X-Correlation-Id', req.correlationId);
  // JSON-only API: lock down everything a browser could do with a response.
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  if (isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  res.on('finish', () => {
    logger.info('request', {
      correlationId: req.correlationId,
      method: req.method,
      path: req.path, // path only: query strings may carry search terms
      statusCode: res.statusCode,
      durationMs: Number((process.hrtime.bigint() - started) / 1_000_000n),
      storeId: req.ctx?.storeId,
      userId: req.ctx?.userId,
    });
  });
  next();
}
