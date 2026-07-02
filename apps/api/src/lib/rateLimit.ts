import type { Request, RequestHandler } from 'express';
import { HttpError } from './errors.js';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** Key function — defaults to client IP. */
  key?: (req: Request) => string;
  message?: string;
}

/**
 * Small in-memory fixed-window rate limiter (dependency-free). Sufficient for a
 * single app instance; for a horizontally-scaled deployment back it with Redis
 * or the shared DB. Applied to auth endpoints to blunt brute-force attempts.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const keyOf = options.key ?? ((req) => req.ip ?? 'unknown');

  // Periodically evict expired buckets so the map can't grow unbounded.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }, options.windowMs);
  sweep.unref?.();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyOf(req);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - bucket.count)));

    if (bucket.count > options.max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      next(new HttpError(429, 'rate_limited', options.message ?? 'Too many requests. Please slow down.'));
      return;
    }
    next();
  };
}
