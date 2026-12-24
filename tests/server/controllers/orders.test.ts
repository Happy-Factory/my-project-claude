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
  createFakeOrderRepository,
  createFakeProjectRepository,
  createFakeRefreshTokenRepository,
  createFakeUserRepository,
  TEST_USER,
} from '../fakes';

const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
/** Has a valid token but no user row: deleted after the token was issued. */
const DELETED_USER_ID = '33333333-3333-4333-8333-333333333333';
const JWT_SECRET = 'test-secret-that-is-at-least-32-bytes-long!!';
const ORDERS = `/api/v1/users/${TEST_USER.id}/orders`;

const BODY = {
  currency: 'JPY',
  items: [{ productId: 'SKU-001', productName: 'ノート', unitPrice: 1100, quantity: 3 }],
};

const buildApp = (orderRateLimit?: { max: number; windowSec: number }) => {
  const users = createFakeUserRepository([
    TEST_USER,
    { ...TEST_USER, id: OTHER_USER_ID, email: 'bob@example.com' },
  ]);
  const tokenService = createTokenService({ secret: JWT_SECRET, accessTtlSec: 3600 });
  const orders = createFakeOrderRepository([TEST_USER.id, OTHER_USER_ID]);
  const app = createApp({
    authService: createAuthService({
      users,
      refreshTokens: createFakeRefreshTokenRepository(),
      tokenService,
      refreshTtlSec: 3600,
    }),
    tokenService,
    users,
    entries: createFakeEntryRepository(),
    projects: createFakeProjectRepository(),
    orderService: createOrderService({ orders }),
    accessTtlSec: 3600,
    refreshTtlSec: 3600,
    ...(orderRateLimit ? { orderRateLimit } : {}),
  });
  const bearer = async (userId = TEST_USER.id) =>
    `Bearer ${await tokenService.issueAccessToken(userId)}`;
  return { app, orders, bearer };
};

describe('orders API', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('POST /api/v1/users/:userId/orders', () => {
    it('returns 201 with Location and server-computed amounts', async () => {
      const { app, bearer } = buildApp();

      const res = await request(app)
        .post(ORDERS)
        .set('Authorization', await bearer())
        .set('Idempotency-Key', 'key-1')
        .send(BODY);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        success: true,
        data: {
          userId: TEST_USER.id,
          status: 'placed',
          subtotalAmount: 3300,
          totalAmount: 3300,
          items: [{ productId: 'SKU-001', lineAmount: 3300 }],
        },
      });
      expect(res.headers.location).toBe(`/api/v1/orders/${res.body.data.id}`);
    });

    it('returns the first order again for a replay with the same key and body', async () => {
      const { app, orders, bearer } = buildApp();
      const send = async () =>
        request(app)
          .post(ORDERS)
          .set('Authorization', await bearer())
          .set('Idempotency-Key', 'key-1')
          .send(BODY);

      const first = await send();
      const replay = await send();

      expect(replay.status).toBe(201);
      expect(replay.body.data.id).toBe(first.body.data.id);
      expect(replay.headers.location).toBe(first.headers.location);
      expect(orders.rows).toHaveLength(1);
    });

    it('returns 409 IDEMPOTENCY_CONFLICT for the same key with a different body', async () => {
      const { app, bearer } = buildApp();
      const token = await bearer();
      await request(app)
        .post(ORDERS)
        .set('Authorization', token)
        .set('Idempotency-Key', 'key-1')
        .send(BODY);

      const res = await request(app)
        .post(ORDERS)
        .set('Authorization', token)
        .set('Idempotency-Key', 'key-1')
        .send({ ...BODY, note: 'changed' });

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ success: false, error: { code: 'IDEMPOTENCY_CONFLICT' } });
    });

    it.each([
      ['missing', undefined],
      ['empty', ''],
      ['too long', 'k'.repeat(256)],
    ])('returns 400 when Idempotency-Key is %s', async (_label, key) => {
      const { app, orders, bearer } = buildApp();
      const req = request(app)
        .post(ORDERS)
        .set('Authorization', await bearer());

      const res = await (key === undefined ? req : req.set('Idempotency-Key', key)).send(BODY);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toHaveProperty('Idempotency-Key');
      expect(orders.rows).toHaveLength(0);
    });

    it.each([
      ['a client-sent amount', { ...BODY, totalAmount: 1 }],
      ['a client-sent status', { ...BODY, status: 'paid' }],
      ['no items', { ...BODY, items: [] }],
      ['a lowercase currency', { ...BODY, currency: 'jpy' }],
      ['a zero quantity', { ...BODY, items: [{ ...BODY.items[0], quantity: 0 }] }],
      ['a fractional price', { ...BODY, items: [{ ...BODY.items[0], unitPrice: 10.5 }] }],
      ['a note over 500 chars', { ...BODY, note: 'x'.repeat(501) }],
    ])('returns 400 VALIDATION_ERROR for %s', async (_label, body) => {
      const { app, orders, bearer } = buildApp();

      const res = await request(app)
        .post(ORDERS)
        .set('Authorization', await bearer())
        .set('Idempotency-Key', 'key-1')
        .send(body);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(orders.rows).toHaveLength(0);
    });

    it('returns 404 and creates nothing when posting to another user', async () => {
      const { app, orders, bearer } = buildApp();

      const res = await request(app)
        .post(`/api/v1/users/${OTHER_USER_ID}/orders`)
        .set('Authorization', await bearer())
        .set('Idempotency-Key', 'key-1')
        .send(BODY);

      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
      expect(orders.rows).toHaveLength(0);
    });

    it('returns 401 UNAUTHORIZED for a valid token whose user has since been deleted', async () => {
      const { app, orders, bearer } = buildApp();
      const deletedUserId = '33333333-3333-4333-8333-333333333333';

      const res = await request(app)
        .post(`/api/v1/users/${deletedUserId}/orders`)
        .set('Authorization', await bearer(deletedUserId))
        .set('Idempotency-Key', 'key-1')
        .send(BODY);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
      expect(orders.rows).toHaveLength(0);
      // Not a server bug: nothing may be logged as an unhandled error.
      expect(console.error).not.toHaveBeenCalled();
    });

    it('returns 401 without a token', async () => {
      const { app } = buildApp();

      const res = await request(app).post(ORDERS).set('Idempotency-Key', 'key-1').send(BODY);

      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/users/:userId/orders', () => {
    const seed = async (count: number) => {
      const built = buildApp();
      const token = await built.bearer();
      for (let i = 0; i < count; i += 1) {
        await request(built.app)
          .post(ORDERS)
          .set('Authorization', token)
          .set('Idempotency-Key', `key-${i}`)
          .send(BODY);
      }
      return { ...built, token };
    };

    it('pages through the caller’s orders with cursor and limit', async () => {
      const { app, token } = await seed(3);

      const page1 = await request(app).get(`${ORDERS}?limit=2`).set('Authorization', token);
      const page2 = await request(app)
        .get(ORDERS)
        .query({ limit: 2, cursor: page1.body.data.nextCursor })
        .set('Authorization', token);

      expect(page1.status).toBe(200);
      expect(page1.body.data.items).toHaveLength(2);
      expect(page1.body.data.hasMore).toBe(true);
      expect(page2.body.data.items).toHaveLength(1);
      expect(page2.body.data).toMatchObject({ hasMore: false, nextCursor: null });
      const ids = [...page1.body.data.items, ...page2.body.data.items].map(
        (order: { id: string }) => order.id,
      );
      expect(new Set(ids).size).toBe(3);
    });

    it('defaults to 20 items per page', async () => {
      const { app, token } = await seed(21);

      const res = await request(app).get(ORDERS).set('Authorization', token);

      expect(res.body.data.items).toHaveLength(20);
      expect(res.body.data.hasMore).toBe(true);
    });

    it.each([
      ['limit above 100', 'limit=101'],
      ['limit of 0', 'limit=0'],
      ['an unknown status', 'status=lost'],
      ['a non-ISO date', 'from=yesterday'],
      ['a cursor with invalid characters', 'cursor=a%2Bb'],
    ])('returns 400 VALIDATION_ERROR for %s', async (_label, query) => {
      const { app, bearer } = buildApp();

      const res = await request(app)
        .get(`${ORDERS}?${query}`)
        .set('Authorization', await bearer());

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 404 for another user’s history', async () => {
      const { app, bearer } = buildApp();

      const res = await request(app)
        .get(`/api/v1/users/${OTHER_USER_ID}/orders`)
        .set('Authorization', await bearer());

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 429 with Retry-After once the per-user limit is reached', async () => {
      const { app, bearer } = buildApp({ max: 2, windowSec: 3600 });
      const mine = await bearer();
      await request(app).get(ORDERS).set('Authorization', mine);
      await request(app).get(ORDERS).set('Authorization', mine);

      const limited = await request(app).get(ORDERS).set('Authorization', mine);
      // Counted per user: someone else from the same IP is unaffected.
      const other = await request(app)
        .get(`/api/v1/users/${OTHER_USER_ID}/orders`)
        .set('Authorization', await bearer(OTHER_USER_ID));

      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect(other.status).toBe(200);
    });
  });

  describe('a valid token whose user has since been deleted', () => {
    it.each([
      ['GET', `/api/v1/users/${DELETED_USER_ID}/orders`],
      ['GET', '/api/v1/orders/99999999-9999-4999-8999-999999999999'],
      ['POST', `/api/v1/users/${DELETED_USER_ID}/orders`],
    ])('gets 401 UNAUTHORIZED on %s %s, as on GET /me', async (method, path) => {
      const { app, bearer } = buildApp();
      const token = await bearer(DELETED_USER_ID);
      const req =
        method === 'GET'
          ? request(app).get(path)
          : request(app).post(path).set('Idempotency-Key', 'key-1').send(BODY);

      const res = await req.set('Authorization', token);

      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
    });

    it('is rejected before the rate limiter counts the request', async () => {
      const { app, bearer } = buildApp({ max: 1, windowSec: 3600 });
      const token = await bearer(DELETED_USER_ID);
      await request(app).get(`/api/v1/users/${DELETED_USER_ID}/orders`).set('Authorization', token);

      const res = await request(app)
        .get(`/api/v1/users/${DELETED_USER_ID}/orders`)
        .set('Authorization', token);

      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/orders/:orderId', () => {
    it('returns the caller’s order', async () => {
      const { app, bearer } = buildApp();
      const token = await bearer();
      const created = await request(app)
        .post(ORDERS)
        .set('Authorization', token)
        .set('Idempotency-Key', 'key-1')
        .send(BODY);

      const res = await request(app).get(created.headers.location).set('Authorization', token);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(created.body.data);
    });

    it.each([
      ['another user’s order', 'other'],
      ['a malformed id', 'malformed'],
    ])('returns 404 for %s', async (_label, kind) => {
      const { app, bearer } = buildApp();
      const created = await request(app)
        .post(ORDERS)
        .set('Authorization', await bearer())
        .set('Idempotency-Key', 'key-1')
        .send(BODY);
      const path = kind === 'other' ? created.headers.location : '/api/v1/orders/not-a-uuid';

      const res = await request(app)
        .get(path)
        .set('Authorization', await bearer(OTHER_USER_ID));

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });
});
