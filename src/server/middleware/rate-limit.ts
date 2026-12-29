import type { Request, RequestHandler } from 'express';
import { ERROR_CODES } from '../../api/contract';
import { MS_PER_SECOND } from '../../utils/time';
import { AppError } from '../http/errors';

export interface RateLimiterOptions {
  max: number;
  windowSec: number;
  /** Defaults to the client IP; set `trust proxy` in the app so this is the real client. */
  keyOf?: (req: Request) => string;
  now?: () => number;
  /** Sweep expired buckets only once the map is this big, so the common path stays O(1). */
  sweepThreshold?: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const DEFAULT_SWEEP_THRESHOLD = 10_000;

/**
 * Fixed-window counter kept in process memory. Enough for a single instance; with several
 * instances each keeps its own count, so the effective limit multiplies (move to Redis then).
 */
export const createRateLimiter = ({
  max,
  windowSec,
  keyOf = (req) => req.ip ?? 'unknown',
  now = Date.now,
  sweepThreshold = DEFAULT_SWEEP_THRESHOLD,
}: RateLimiterOptions): RequestHandler => {
  const buckets = new Map<string, Bucket>();
  const windowMs = windowSec * MS_PER_SECOND;

  const sweep = (at: number) => {
    buckets.forEach((bucket, key) => {
      if (bucket.resetAt <= at) buckets.delete(key);
    });
  };

  return (req, res, next) => {
    const at = now();
    if (buckets.size >= sweepThreshold) sweep(at);

    const key = keyOf(req);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= at) {
      bucket = { count: 0, resetAt: at + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    if (bucket.count > max) {
      // Rounded up: a client that waits exactly this long must not be rejected again.
      res.set('Retry-After', String(Math.ceil((bucket.resetAt - at) / MS_PER_SECOND)));
      throw new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests, try again later');
    }
    next();
  };
};
