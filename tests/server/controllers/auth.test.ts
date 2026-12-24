/**
 * @jest-environment node
 */
import request from 'supertest';
import { createApp } from '../../../src/server/app';
import { createAuthService } from '../../../src/server/services/auth-service';
import { createOrderService } from '../../../src/server/services/order-service';
import { createTokenService } from '../../../src/server/services/token-service';
import {
  createFakeEntryRepository,
  createFakeProjectRepository,
  createFakeOrderRepository,
  createFakeRefreshTokenRepository,
  createFakeUserRepository,
  TEST_PASSWORD,
  TEST_USER,
} from '../fakes';

const ACCESS_TTL_SEC = 3600;
const REFRESH_TTL_SEC = 30 * 24 * 3600;
const JWT_SECRET = 'test-secret-that-is-at-least-32-bytes-long!!';

interface BuildOptions {
  rateLimit?: { max: number; windowSec: number };
  now?: () => number;
}

const buildApp = ({ rateLimit, now = Date.now }: BuildOptions = {}) => {
  const users = createFakeUserRepository([TEST_USER]);
  const tokenService = createTokenService({
    secret: JWT_SECRET,
    accessTtlSec: ACCESS_TTL_SEC,
  });
  const authService = createAuthService({
    users,
    refreshTokens: createFakeRefreshTokenRepository(),
    tokenService,
    refreshTtlSec: REFRESH_TTL_SEC,
    now,
  });
  return createApp({
    authService,
    tokenService,
    users,
    entries: createFakeEntryRepository(),
    projects: createFakeProjectRepository(),
    orderService: createOrderService({ orders: createFakeOrderRepository() }),
    accessTtlSec: ACCESS_TTL_SEC,
    refreshTtlSec: REFRESH_TTL_SEC,
    ...(rateLimit ? { rateLimit } : {}),
  });
};

const refreshCookieOf = (res: request.Response): string => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((value) => value.startsWith('refresh_token='));
  if (!cookie) throw new Error('refresh_token cookie was not set');
  return cookie;
};

const login = (app: ReturnType<typeof buildApp>) =>
  request(app).post('/api/v1/auth/login').send({ email: TEST_USER.email, password: TEST_PASSWORD });

describe('auth API', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('POST /api/v1/auth/login', () => {
    it('returns the access token in the standard envelope and sets a locked-down cookie', async () => {
      const res = await login(buildApp());

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        success: true,
        data: { tokenType: 'Bearer', expiresIn: ACCESS_TTL_SEC },
        version: '1.0',
      });
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(Date.parse(res.body.timestamp)).not.toBeNaN();
      // The refresh token must only ever travel in the httpOnly cookie.
      expect(JSON.stringify(res.body)).not.toContain('refresh');

      const cookie = refreshCookieOf(res);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/Secure/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(cookie).toMatch(new RegExp(`Max-Age=${REFRESH_TTL_SEC}`));
    });

    it.each(['ALICE@EXAMPLE.COM', 'Alice@Example.com'])(
      'logs in regardless of the email letter case (%s)',
      async (email) => {
        // Users type their address however they like; only the stored, lowercase form matters.
        const res = await request(buildApp())
          .post('/api/v1/auth/login')
          .send({ email, password: TEST_PASSWORD });

        expect(res.status).toBe(200);
      },
    );

    it('returns 401 for bad credentials without setting a cookie', async () => {
      const res = await request(buildApp())
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: 'wrong' });

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({
        success: false,
        error: { code: 'INVALID_CREDENTIALS' },
      });
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('returns 400 with field details for invalid input', async () => {
      const res = await request(buildApp())
        .post('/api/v1/auth/login')
        .send({ email: 'not-an-email' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Object.keys(res.body.error.details)).toEqual(
        expect.arrayContaining(['email', 'password']),
      );
    });

    it('returns 400 naming both fields when the request has no body', async () => {
      const res = await request(buildApp()).post('/api/v1/auth/login');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Object.keys(res.body.error.details).sort()).toEqual(['email', 'password']);
    });

    it('returns 400 with a body-level detail when the JSON is not an object', async () => {
      const res = await request(buildApp()).post('/api/v1/auth/login').send([]);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      // The problem is the body itself, not a field, so it is keyed `_` rather than ''.
      expect(Object.keys(res.body.error.details)).toEqual(['_']);
    });

    it('returns 413 in the standard envelope for an oversized body', async () => {
      const res = await request(buildApp())
        .post('/api/v1/auth/login')
        .send({ email: TEST_USER.email, password: 'x'.repeat(20_000) });

      expect(res.status).toBe(413);
      expect(res.body).toMatchObject({ success: false, error: { code: 'PAYLOAD_TOO_LARGE' } });
      // A client mistake, not a server bug: it must not be logged as an unhandled error.
      expect(console.error).not.toHaveBeenCalled();
    });

    it('returns 415 for an unsupported body encoding', async () => {
      const res = await request(buildApp())
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .set('Content-Encoding', 'br-unknown')
        .send('{}');

      expect(res.status).toBe(415);
      expect(res.body).toMatchObject({ success: false, error: { code: 'UNSUPPORTED_BODY' } });
    });

    it('returns 429 with Retry-After once the login limit is reached', async () => {
      const app = buildApp({ rateLimit: { max: 2, windowSec: 3600 } });
      await login(app);
      await login(app);
      const res = await login(app);

      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(3600);
    });

    it('locks one account after repeated wrong passwords, with Retry-After', async () => {
      const app = buildApp();
      const attempt = (email: string, password: string) =>
        request(app).post('/api/v1/auth/login').send({ email, password });
      for (let i = 0; i < 5; i += 1) {
        expect((await attempt(TEST_USER.email, 'wrong')).status).toBe(401);
      }

      // Differently cased input is the same account (the controller lowercases it).
      const locked = await attempt(TEST_USER.email.toUpperCase(), TEST_PASSWORD);
      expect(locked.status).toBe(429);
      expect(locked.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(locked.headers['retry-after'])).toBeLessThanOrEqual(15 * 60);
    });

    it('counts login and refresh separately', async () => {
      const app = buildApp({ rateLimit: { max: 1, windowSec: 3600 } });
      const cookie = refreshCookieOf(await login(app));

      const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
      expect(res.status).toBe(200);
    });

    it('returns 400 for malformed JSON', async () => {
      const res = await request(buildApp())
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email":');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_JSON');
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    it('issues a new access token and rotates the cookie', async () => {
      const app = buildApp();
      const first = refreshCookieOf(await login(app));
      const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', first);

      expect(res.status).toBe(200);
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(refreshCookieOf(res).split(';')[0]).not.toBe(first.split(';')[0]);
    });

    it('returns 401 and clears the cookie when the token is reused after the grace period', async () => {
      let now = Date.now();
      const app = buildApp({ now: () => now });
      const first = refreshCookieOf(await login(app));
      await request(app).post('/api/v1/auth/refresh').set('Cookie', first);
      now += 60_000;
      const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', first);

      expect(res.status).toBe(401);
      expect(refreshCookieOf(res)).toMatch(/refresh_token=;/);
    });

    it('returns 409 and keeps the cookie when another tab rotated the token moments ago', async () => {
      const app = buildApp();
      const first = refreshCookieOf(await login(app));
      await request(app).post('/api/v1/auth/refresh').set('Cookie', first);
      const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', first);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ success: false, error: { code: 'REFRESH_RACE' } });
      // Clearing it here would delete the fresh cookie the other tab just received.
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('returns 500 and keeps the cookie when refresh fails unexpectedly (e.g. DB down)', async () => {
      // The session may be fine; deleting the cookie would turn an outage into a forced re-login.
      const tokenService = createTokenService({
        secret: 'test-secret-that-is-at-least-32-bytes-long!!',
        accessTtlSec: ACCESS_TTL_SEC,
      });
      const app = createApp({
        authService: {
          login: jest.fn(),
          logout: jest.fn(),
          refresh: jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:5432')),
        },
        tokenService,
        users: createFakeUserRepository([TEST_USER]),
        entries: createFakeEntryRepository(),
        projects: createFakeProjectRepository(),
        orderService: createOrderService({ orders: createFakeOrderRepository() }),
        accessTtlSec: ACCESS_TTL_SEC,
        refreshTtlSec: REFRESH_TTL_SEC,
      });

      const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', 'refresh_token=x');

      expect(res.status).toBe(500);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('returns 401 without a cookie', async () => {
      const res = await request(buildApp()).post('/api/v1/auth/refresh');
      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    it('clears the cookie and makes the refresh token unusable', async () => {
      const app = buildApp();
      const cookie = refreshCookieOf(await login(app));
      const res = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);

      expect(res.status).toBe(204);
      expect(refreshCookieOf(res)).toMatch(/refresh_token=;/);
      const after = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
      expect(after.status).toBe(401);
    });
  });

  describe('GET /api/v1/me', () => {
    it('returns the current user for a valid bearer token, without the password hash', async () => {
      const app = buildApp();
      const { accessToken } = (await login(app)).body.data;
      const res = await request(app)
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        id: TEST_USER.id,
        email: TEST_USER.email,
        createdAt: TEST_USER.createdAt.toISOString(),
      });
    });

    it('returns 401 for a valid token whose user has since been deleted', async () => {
      const tokenService = createTokenService({
        secret: JWT_SECRET,
        accessTtlSec: ACCESS_TTL_SEC,
      });
      const token = await tokenService.issueAccessToken('00000000-0000-4000-8000-000000000000');

      const res = await request(buildApp())
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
    });

    it.each([
      ['no header', undefined],
      ['wrong scheme', 'Basic abc'],
      ['invalid token', 'Bearer not.a.jwt'],
    ])('returns 401 with %s', async (_label, header) => {
      const req = request(buildApp()).get('/api/v1/me');
      const res = await (header ? req.set('Authorization', header) : req);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, error: { code: expect.any(String) } });
    });
  });

  it('returns 404 in the standard envelope for unknown routes', async () => {
    const res = await request(buildApp()).get('/api/v1/nope');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
  });
});
