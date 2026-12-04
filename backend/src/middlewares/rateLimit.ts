import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.ts';

/**
 * Fixed-window limiter per client IP.
 * shortcut: counters live in process memory; move to a shared store (Redis) when running more than one instance.
 */
export function rateLimit(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    if (++entry.count > max) return next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
    next();
  };
}
