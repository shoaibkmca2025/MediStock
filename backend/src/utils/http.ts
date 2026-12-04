import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError } from './errors.ts';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

// Express 4 does not forward rejected promises to the error handler.
export const ah = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res, next).catch(next);
};

export function send(res: Response, data: unknown, opts: { status?: number; message?: string; reference?: string } = {}) {
  res.status(opts.status ?? 200).json({ success: true, data, message: opts.message, reference: opts.reference });
}

/** Validate untrusted input at the HTTP boundary; unknown keys are stripped. */
export function parse<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  throw new AppError(
    422,
    'VALIDATION_ERROR',
    'Validation failed',
    result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
  );
}
