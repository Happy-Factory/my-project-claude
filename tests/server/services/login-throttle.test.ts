/**
 * @jest-environment node
 */
import { createLoginThrottle } from '../../../src/server/services/login-throttle';

const T0 = Date.UTC(2026, 11, 23, 0, 0, 0);
const MAX_FAILURES = 3;
const WINDOW_SEC = 900;

describe('loginThrottle', () => {
  let now: number;
  const build = (sweepThreshold?: number) =>
    createLoginThrottle({
      maxFailures: MAX_FAILURES,
      windowSec: WINDOW_SEC,
      now: () => now,
      ...(sweepThreshold ? { sweepThreshold } : {}),
    });
  const failTimes = (throttle: ReturnType<typeof build>, key: string, times: number) => {
    for (let i = 0; i < times; i += 1) throttle.recordFailure(key);
  };

  beforeEach(() => {
    now = T0;
  });

  it('does not block an account with no failures', () => {
    expect(build().retryAfterSec('alice@example.com')).toBeNull();
  });

  it('does not block while failures stay below the limit', () => {
    const throttle = build();
    failTimes(throttle, 'alice@example.com', MAX_FAILURES - 1);

    expect(throttle.retryAfterSec('alice@example.com')).toBeNull();
  });

  it('blocks once the limit is reached, until the window that began at the first failure ends', () => {
    const throttle = build();
    throttle.recordFailure('alice@example.com');
    now += 100_500;
    failTimes(throttle, 'alice@example.com', MAX_FAILURES - 1);

    // 900 s window from T0, 100.5 s elapsed: 799.5 s left, rounded up.
    expect(throttle.retryAfterSec('alice@example.com')).toBe(800);
  });

  it('unblocks when the window ends and counts again from zero', () => {
    const throttle = build();
    failTimes(throttle, 'alice@example.com', MAX_FAILURES);
    now += WINDOW_SEC * 1000;

    expect(throttle.retryAfterSec('alice@example.com')).toBeNull();
    failTimes(throttle, 'alice@example.com', MAX_FAILURES - 1);
    expect(throttle.retryAfterSec('alice@example.com')).toBeNull();
  });

  it('forgets the failures of an account on reset', () => {
    const throttle = build();
    failTimes(throttle, 'alice@example.com', MAX_FAILURES - 1);
    throttle.reset('alice@example.com');
    failTimes(throttle, 'alice@example.com', MAX_FAILURES - 1);

    expect(throttle.retryAfterSec('alice@example.com')).toBeNull();
  });

  it('counts each account separately', () => {
    const throttle = build();
    failTimes(throttle, 'alice@example.com', MAX_FAILURES);

    expect(throttle.retryAfterSec('alice@example.com')).not.toBeNull();
    expect(throttle.retryAfterSec('bob@example.com')).toBeNull();
  });

  it('sweeping expired entries keeps live ones counting', () => {
    const throttle = build(2);
    failTimes(throttle, 'old@example.com', 1);
    now += WINDOW_SEC * 1000;
    failTimes(throttle, 'alice@example.com', MAX_FAILURES - 1);
    // The map is at the threshold here, so this call sweeps out old@example.com first.
    throttle.recordFailure('bob@example.com');
    throttle.recordFailure('alice@example.com');

    expect(throttle.retryAfterSec('alice@example.com')).not.toBeNull();
    expect(throttle.retryAfterSec('old@example.com')).toBeNull();
  });
});
