import { MS_PER_SECOND } from '../../utils/time';

export interface LoginThrottleOptions {
  /** Failed logins allowed per account within one window; the next attempt is refused. */
  maxFailures: number;
  windowSec: number;
  now?: () => number;
  /** Sweep expired entries only once the map is this big, so the common path stays O(1). */
  sweepThreshold?: number;
}

export interface LoginThrottle {
  /** Seconds until the account may try again, or null when it is not locked. */
  retryAfterSec: (key: string) => number | null;
  recordFailure: (key: string) => void;
  reset: (key: string) => void;
}

interface Entry {
  failures: number;
  resetAt: number;
}

const DEFAULT_SWEEP_THRESHOLD = 10_000;

/**
 * Counts failed logins per account (not per IP), so a password-guessing run spread over many
 * IPs still stops. Fixed window starting at the first failure; kept in process memory like the
 * IP limiter, with the same caveat that several instances each keep their own count.
 */
export const createLoginThrottle = ({
  maxFailures,
  windowSec,
  now = Date.now,
  sweepThreshold = DEFAULT_SWEEP_THRESHOLD,
}: LoginThrottleOptions): LoginThrottle => {
  const entries = new Map<string, Entry>();
  const windowMs = windowSec * MS_PER_SECOND;

  const live = (key: string, at: number): Entry | undefined => {
    const entry = entries.get(key);
    return entry && entry.resetAt > at ? entry : undefined;
  };

  const sweep = (at: number) => {
    entries.forEach((entry, key) => {
      if (entry.resetAt <= at) entries.delete(key);
    });
  };

  const retryAfterSec = (key: string): number | null => {
    const at = now();
    const entry = live(key, at);
    if (!entry || entry.failures < maxFailures) return null;
    // Rounded up: a client that waits exactly this long must not be refused again.
    return Math.ceil((entry.resetAt - at) / MS_PER_SECOND);
  };

  const recordFailure = (key: string): void => {
    const at = now();
    if (entries.size >= sweepThreshold) sweep(at);
    const entry = live(key, at);
    entries.set(
      key,
      entry ? { ...entry, failures: entry.failures + 1 } : { failures: 1, resetAt: at + windowMs },
    );
  };

  const reset = (key: string): void => {
    entries.delete(key);
  };

  return { retryAfterSec, recordFailure, reset };
};
