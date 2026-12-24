/**
 * @jest-environment node
 */
import type { OrderRecord } from '../../../src/server/repositories/types';
import {
  createOrderService,
  type CreateOrderInput,
} from '../../../src/server/services/order-service';
import { createFakeOrderRepository } from '../fakes';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const T0 = new Date('2026-12-20T00:00:00.000Z');

const INPUT: CreateOrderInput = {
  currency: 'JPY',
  items: [
    { productId: 'SKU-001', productName: 'ノート', unitPrice: 1100, quantity: 3 },
    { productId: 'SKU-002', productName: 'ペン', unitPrice: 150, quantity: 2 },
  ],
  note: '午前中に配達希望',
};

const build = () => {
  const orders = createFakeOrderRepository();
  let now = T0;
  const service = createOrderService({ orders, now: () => now });
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  return { orders, service, advance };
};

const record = (overrides: Partial<OrderRecord>): OrderRecord => ({
  id: '00000000-0000-4000-8000-000000000000',
  userId: USER,
  status: 'placed',
  currency: 'JPY',
  subtotalAmount: 100,
  totalAmount: 100,
  note: null,
  items: [
    { productId: 'SKU-001', productName: 'ノート', unitPrice: 100, quantity: 1, lineAmount: 100 },
  ],
  orderedAt: T0,
  createdAt: T0,
  updatedAt: T0,
  idempotencyKey: 'seed',
  requestHash: 'seed',
  ...overrides,
});

describe('order service', () => {
  describe('create', () => {
    it('computes line, subtotal and total amounts on the server', async () => {
      const { service } = build();

      const order = await service.create(USER, 'key-1', INPUT);

      expect(order).toMatchObject({
        userId: USER,
        status: 'placed',
        currency: 'JPY',
        subtotalAmount: 3600,
        totalAmount: 3600,
        note: '午前中に配達希望',
        orderedAt: T0.toISOString(),
      });
      expect(order.items.map((item) => item.lineAmount)).toEqual([3300, 300]);
    });

    it('omits note from the response when none was given', async () => {
      const { service } = build();

      const order = await service.create(USER, 'key-1', { ...INPUT, note: undefined });

      expect(order).not.toHaveProperty('note');
    });

    it('returns the first order when the same key is replayed with the same body', async () => {
      const { orders, service, advance } = build();
      const first = await service.create(USER, 'key-1', INPUT);
      advance(1000);

      const replay = await service.create(USER, 'key-1', { ...INPUT });

      expect(replay).toEqual(first);
      expect(orders.rows).toHaveLength(1);
    });

    it('rejects the same key with a different body with 409 IDEMPOTENCY_CONFLICT', async () => {
      const { orders, service } = build();
      await service.create(USER, 'key-1', INPUT);

      await expect(
        service.create(USER, 'key-1', { ...INPUT, note: 'different' }),
      ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
      expect(orders.rows).toHaveLength(1);
    });

    it('returns 401 UNAUTHORIZED when the user was deleted after the token was issued', async () => {
      // Like GET /me: a valid token for a user who no longer exists is a dead session.
      const orders = createFakeOrderRepository([OTHER]);
      const service = createOrderService({ orders, now: () => T0 });

      await expect(service.create(USER, 'key-1', INPUT)).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHORIZED',
      });
      expect(orders.rows).toHaveLength(0);
    });

    it('passes other repository failures through instead of turning them into a 401', async () => {
      const failure = new Error('connection lost');
      const orders = {
        ...createFakeOrderRepository(),
        createOnce: jest.fn().mockRejectedValue(failure),
      };
      const service = createOrderService({ orders, now: () => T0 });

      await expect(service.create(USER, 'key-1', INPUT)).rejects.toBe(failure);
    });

    it('scopes idempotency keys to the user', async () => {
      const { service } = build();

      const mine = await service.create(USER, 'key-1', INPUT);
      const theirs = await service.create(OTHER, 'key-1', INPUT);

      expect(theirs.id).not.toBe(mine.id);
      expect(theirs.userId).toBe(OTHER);
    });
  });

  describe('get', () => {
    it('returns the caller’s own order', async () => {
      const { service } = build();
      const created = await service.create(USER, 'key-1', INPUT);

      await expect(service.get(USER, created.id)).resolves.toEqual(created);
    });

    it.each([
      ['another user’s order', OTHER],
      ['an unknown id', USER],
    ])('returns 404 NOT_FOUND for %s', async (_label, caller) => {
      const { service } = build();
      const created = await service.create(USER, 'key-1', INPUT);
      const id = caller === OTHER ? created.id : '99999999-9999-4999-8999-999999999999';

      await expect(service.get(caller, id)).rejects.toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
    });
  });

  describe('list', () => {
    it('returns newest first and pages with nextCursor until hasMore is false', async () => {
      const { service, advance } = build();
      const created = [];
      for (let i = 0; i < 5; i += 1) {
        created.push(await service.create(USER, `key-${i}`, INPUT));
        advance(1000);
      }
      const newest = created.map((order) => order.id).reverse();

      const page1 = await service.list(USER, { limit: 2 });
      const page2 = await service.list(USER, { limit: 2, cursor: page1.nextCursor ?? undefined });
      const page3 = await service.list(USER, { limit: 2, cursor: page2.nextCursor ?? undefined });

      expect(page1.items.map((order) => order.id)).toEqual(newest.slice(0, 2));
      expect(page1.hasMore).toBe(true);
      expect(page2.items.map((order) => order.id)).toEqual(newest.slice(2, 4));
      expect(page3.items.map((order) => order.id)).toEqual(newest.slice(4));
      expect(page3).toMatchObject({ hasMore: false, nextCursor: null });
    });

    it('neither skips nor repeats orders that share the same orderedAt', async () => {
      const { orders, service } = build();
      const ids = [
        'aaaaaaaa-0000-4000-8000-000000000000',
        'bbbbbbbb-0000-4000-8000-000000000000',
        'cccccccc-0000-4000-8000-000000000000',
      ];
      orders.rows.push(...ids.map((id, i) => record({ id, idempotencyKey: `k${i}` })));

      const page1 = await service.list(USER, { limit: 2 });
      const page2 = await service.list(USER, { limit: 2, cursor: page1.nextCursor ?? undefined });

      expect([...page1.items, ...page2.items].map((order) => order.id)).toEqual([...ids].reverse());
      expect(page2.hasMore).toBe(false);
    });

    it('filters by status and by orderedAt (from inclusive, to exclusive)', async () => {
      const { orders, service } = build();
      const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
      orders.rows.push(
        record({ id: 'a0000000-0000-4000-8000-000000000000', orderedAt: at(0), status: 'paid' }),
        record({ id: 'b0000000-0000-4000-8000-000000000000', orderedAt: at(10), status: 'paid' }),
        record({ id: 'c0000000-0000-4000-8000-000000000000', orderedAt: at(20), status: 'paid' }),
        record({ id: 'd0000000-0000-4000-8000-000000000000', orderedAt: at(10) }),
      );

      const result = await service.list(USER, {
        limit: 20,
        status: 'paid',
        from: at(0),
        to: at(20),
      });

      expect(result.items.map((order) => order.id)).toEqual([
        'b0000000-0000-4000-8000-000000000000',
        'a0000000-0000-4000-8000-000000000000',
      ]);
    });

    it('lists only the caller’s orders', async () => {
      const { service } = build();
      await service.create(OTHER, 'key-1', INPUT);

      await expect(service.list(USER, { limit: 20 })).resolves.toEqual({
        items: [],
        nextCursor: null,
        hasMore: false,
      });
    });

    it.each([
      ['not base64 JSON', 'not-a-cursor'],
      ['JSON with the wrong shape', Buffer.from('{"o":1}').toString('base64url')],
      [
        'an invalid date',
        Buffer.from(
          JSON.stringify({ o: 'yesterday', i: '11111111-1111-4111-8111-111111111111' }),
        ).toString('base64url'),
      ],
    ])('rejects a cursor that is %s with 400 VALIDATION_ERROR', async (_label, cursor) => {
      const { service } = build();

      await expect(service.list(USER, { limit: 20, cursor })).rejects.toMatchObject({
        status: 400,
        code: 'VALIDATION_ERROR',
        details: { cursor: expect.any(Array) },
      });
    });
  });
});
