/**
 * @jest-environment node
 */
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../../../src/server/http/response';
import { createRateLimiter } from '../../../src/server/middleware/rate-limit';

const T0 = Date.UTC(2026, 11, 13, 0, 0, 0);

describe('createRateLimiter', () => {
  let now: number;

  // The key comes from a header so one test can play several clients.
  const buildApp = (max: number, windowSec: number, sweepThreshold?: number) => {
    const app = express();
    const limit = createRateLimiter({
      max,
      windowSec,
      now: () => now,
      keyOf: (req) => req.get('x-client') ?? 'anon',
      ...(sweepThreshold ? { sweepThreshold } : {}),
    });
    app.get('/', limit, (_req, res) => {
      res.status(204).end();
    });
    app.use(errorHandler);
    return app;
  };

  const hit = (app: express.Express, client = 'a') => request(app).get('/').set('x-client', client);

  beforeEach(() => {
    now = T0;
  });

  it('lets up to `max` requests through in one window', async () => {
    const app = buildApp(3, 60);
    for (let i = 0; i < 3; i += 1) {
      expect((await hit(app)).status).toBe(204);
    }
  });

  it('rejects the next one with 429, the standard envelope and Retry-After in seconds', async () => {
    const app = buildApp(1, 60);
    await hit(app);
    now = T0 + 20_500;
    const res = await hit(app);

    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
    // 39.5s remain; rounding up so a client that waits exactly that long is let in.
    expect(res.headers['retry-after']).toBe('40');
  });

  it('starts a fresh window once the old one ends', async () => {
    const app = buildApp(1, 60);
    await hit(app);
    now = T0 + 60_000;

    expect((await hit(app)).status).toBe(204);
  });

  it('counts each client separately', async () => {
    const app = buildApp(1, 60);
    await hit(app, 'a');

    expect((await hit(app, 'a')).status).toBe(429);
    expect((await hit(app, 'b')).status).toBe(204);
  });

  it('sweeping expired clients never frees one that is still limited', async () => {
    const app = buildApp(1, 60, 2);
    await hit(app, 'old');
    now = T0 + 30_000;
    await hit(app, 'active');
    now = T0 + 60_000; // 'old' has expired; 'active' has 30s left. The map is at the threshold.

    expect((await hit(app, 'new')).status).toBe(204);
    expect((await hit(app, 'active')).status).toBe(429);
  });
});
