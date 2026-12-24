/**
 * @jest-environment node
 */
import {
  createPrismaOrderRepository,
  type OrderDb,
} from '../../../src/server/repositories/prisma-repositories';
import { OrderOwnerMissingError, type NewOrder } from '../../../src/server/repositories/types';

const USER = '11111111-1111-4111-8111-111111111111';
const AT = new Date('2026-12-20T00:00:00.000Z');

const ROW = {
  id: 'aaaaaaaa-0000-4000-8000-000000000000',
  userId: USER,
  status: 'placed',
  currency: 'JPY',
  subtotalAmount: BigInt(3300),
  totalAmount: BigInt(3300),
  note: null,
  idempotencyKey: 'key-1',
  requestHash: 'h'.repeat(64),
  orderedAt: AT,
  createdAt: AT,
  updatedAt: AT,
  items: [
    {
      orderId: 'aaaaaaaa-0000-4000-8000-000000000000',
      position: 0,
      productId: 'SKU-001',
      productName: 'ノート',
      unitPrice: BigInt(1100),
      quantity: 3,
      lineAmount: BigInt(3300),
    },
  ],
};

const NEW_ORDER: NewOrder = {
  userId: USER,
  idempotencyKey: 'key-1',
  requestHash: 'h'.repeat(64),
  currency: 'JPY',
  subtotalAmount: 3300,
  totalAmount: 3300,
  note: null,
  orderedAt: AT,
  items: [
    { productId: 'SKU-001', productName: 'ノート', unitPrice: 1100, quantity: 3, lineAmount: 3300 },
  ],
};

const INCLUDE = { items: { orderBy: { position: 'asc' } } };

const build = () => {
  const order = {
    create: jest.fn().mockResolvedValue(ROW),
    findUnique: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([ROW]),
  };
  const repo = createPrismaOrderRepository({ order } as unknown as OrderDb);
  return { order, repo };
};

describe('Prisma order repository', () => {
  it('converts BIGINT amounts to numbers and drops the item keys', async () => {
    const { order, repo } = build();
    order.findUnique.mockResolvedValue(ROW);

    const found = await repo.findById(ROW.id);

    expect(order.findUnique).toHaveBeenCalledWith({ where: { id: ROW.id }, include: INCLUDE });
    expect(found).toMatchObject({ subtotalAmount: 3300, totalAmount: 3300 });
    expect(found?.items).toEqual([
      {
        productId: 'SKU-001',
        productName: 'ノート',
        unitPrice: 1100,
        quantity: 3,
        lineAmount: 3300,
      },
    ]);
  });

  it('returns null when the order does not exist', async () => {
    const { repo } = build();

    await expect(repo.findById(ROW.id)).resolves.toBeNull();
  });

  describe('createOnce', () => {
    it('creates the order with its items numbered in request order', async () => {
      const { order, repo } = build();

      const result = await repo.createOnce(NEW_ORDER);

      expect(result.created).toBe(true);
      const { data, include } = order.create.mock.calls[0][0];
      expect(include).toEqual(INCLUDE);
      expect(data.items.create).toEqual([{ position: 0, ...NEW_ORDER.items[0] }]);
      expect(data).not.toHaveProperty('id');
    });

    it('returns the stored order without creating when the key was already used', async () => {
      const { order, repo } = build();
      order.findUnique.mockResolvedValue(ROW);

      const result = await repo.createOnce(NEW_ORDER);

      expect(result).toMatchObject({ created: false, order: { id: ROW.id } });
      expect(order.findUnique).toHaveBeenCalledWith({
        where: { userId_idempotencyKey: { userId: USER, idempotencyKey: 'key-1' } },
        include: INCLUDE,
      });
      expect(order.create).not.toHaveBeenCalled();
    });

    it('returns the winner when a concurrent request inserted the same key first', async () => {
      const { order, repo } = build();
      order.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(ROW);
      order.create.mockRejectedValue(Object.assign(new Error('Unique'), { code: 'P2002' }));

      const result = await repo.createOnce(NEW_ORDER);

      expect(result).toMatchObject({ created: false, order: { id: ROW.id } });
    });

    it('throws OrderOwnerMissingError when the user row is gone (foreign key violation)', async () => {
      const { order, repo } = build();
      order.create.mockRejectedValue(Object.assign(new Error('Foreign key'), { code: 'P2003' }));

      await expect(repo.createOnce(NEW_ORDER)).rejects.toBeInstanceOf(OrderOwnerMissingError);
    });

    it('rethrows errors other than a unique violation', async () => {
      const { order, repo } = build();
      const failure = new Error('connection lost');
      order.create.mockRejectedValue(failure);

      await expect(repo.createOnce(NEW_ORDER)).rejects.toBe(failure);
    });
  });

  describe('listByUser', () => {
    it('queries newest first with the filters and the keyset cursor', async () => {
      const { order, repo } = build();
      const from = new Date('2026-12-01T00:00:00.000Z');
      const to = new Date('2026-12-31T00:00:00.000Z');
      const cursor = { orderedAt: AT, id: ROW.id };

      const rows = await repo.listByUser({
        userId: USER,
        limit: 21,
        cursor,
        status: 'paid',
        from,
        to,
      });

      expect(order.findMany).toHaveBeenCalledWith({
        where: {
          userId: USER,
          status: 'paid',
          orderedAt: { gte: from, lt: to },
          OR: [{ orderedAt: { lt: AT } }, { orderedAt: AT, id: { lt: ROW.id } }],
        },
        orderBy: [{ orderedAt: 'desc' }, { id: 'desc' }],
        take: 21,
        include: INCLUDE,
      });
      expect(rows[0].totalAmount).toBe(3300);
    });

    it('omits filters that were not given', async () => {
      const { order, repo } = build();

      await repo.listByUser({ userId: USER, limit: 20 });

      expect(order.findMany.mock.calls[0][0].where).toEqual({ userId: USER });
    });
  });
});
