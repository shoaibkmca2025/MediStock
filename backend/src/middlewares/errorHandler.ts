import type { NextFunction, Request, Response } from 'express';
import { isProduction } from '../config/env.ts';
import { logger } from '../config/logger.ts';
import { AppError, isDuplicateKeyError } from '../utils/errors.ts';

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'NOT_FOUND', 'Route not found.'));
}

/** Single place that shapes error responses (docs/ERROR_HANDLING.md). */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let error: AppError;
  if (err instanceof AppError) {
    error = err;
  } else if (isDuplicateKeyError(err)) {
    error = new AppError(409, 'CONFLICT', 'A record with the same unique value already exists.');
  } else if ((err as { type?: string })?.type === 'entity.parse.failed') {
    error = new AppError(400, 'BAD_REQUEST', 'Malformed JSON body.');
  } else if ((err as { type?: string })?.type === 'entity.too.large') {
    error = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large.');
  } else {
    error = new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }

  const log = error.status >= 500 ? logger.error : logger.debug;
  log('request failed', {
    correlationId: req.correlationId,
    storeId: req.ctx?.storeId,
    code: error.code,
    status: error.status,
    ...(error.status >= 500 ? { error: err instanceof Error ? err.stack : String(err) } : {}),
  });

  res.status(error.status).json({
    success: false,
    message: error.message,
    code: error.code,
    correlationId: req.correlationId,
    errors: error.errors,
    ...(!isProduction && error.status >= 500 && err instanceof Error ? { debug: err.message } : {}),
  });
}
