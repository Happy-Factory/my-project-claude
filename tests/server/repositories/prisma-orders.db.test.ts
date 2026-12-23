/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { createPrismaOrderRepository } from '../../../src/server/repositories/prisma-repositories';
import { OrderOwnerMissingError, type NewOrder } from '../../../src/server/repositories/types';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// What the mocked tests can't prove: the unique index really serializes racing inserts, BIGINT
// amounts round-trip, and the keyset query pages in the same order Postgres sorts uuids.
describeDb('Prisma order repository (Postgres)', () => {
  let prisma: PrismaClient;
  // The dev database holds other people's rows: only this user (and, by cascade, its orders) is
  // created and deleted.
  const userId = randomUUID();

  const newOrder = (overrides: Partial<NewOrder> = {}): NewOrder => ({
    userId,
    idempotencyKey: randomUUID(),
    requestHash: 'h'.repeat(64),
    currency: 'JPY',
    subtotalAmount: 99_900_000_000_000,
    totalAmount: 99_900_000_000_000,
    note: null,
    orderedAt: new Date('2026-12-20T00:00:00.000Z'),
    items: [
      {
        productId: 'A',
        productName: 'a',
        unitPrice: 1_000_000_000,
        quantity: 999,
        lineAmount: 999_000_000_000,
      },
      { productId: 'B', productName: 'b', unitPrice: 0, quantity: 1, lineAmount: 0 },
    ],
    ...overrides,
  });

  beforeAll(async () => {
    prisma = createTestPrisma();
    await prisma.user.create({
      data: {
        id: userId,
        email: `jest-${userId}@example.test`,
        passwordHash: 'not-a-real-hash',
        updatedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.user.deleteMany({ where: { id: userId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('stores large amounts exactly and returns items in request order', async () => {
    const repo = createPrismaOrderRepository(prisma);

    const { order } = await repo.createOnce(newOrder());
    const found = await repo.findById(order.id);

    expect(found?.totalAmount).toBe(99_900_000_000_000);
    expect(found?.items.map((item) => item.productId)).toEqual(['A', 'B']);
  });

  it('creates exactly one order when two requests race with the same key', async () => {
    const repo = createPrismaOrderRepository(prisma);
    const input = newOrder();

    const results = await Promise.all([repo.createOnce(input), repo.createOnce(input)]);

    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(results[0].order.id).toBe(results[1].order.id);
  });

  it('throws OrderOwnerMissingError for a user that does not exist', async () => {
    const repo = createPrismaOrderRepository(prisma);

    await expect(repo.createOnce(newOrder({ userId: randomUUID() }))).rejects.toBeInstanceOf(
      OrderOwnerMissingError,
    );
  });

  it('pages through orders sharing one orderedAt without gaps or repeats', async () => {
    const repo = createPrismaOrderRepository(prisma);
    const orderedAt = new Date('2026-12-21T00:00:00.000Z');
    const created = await Promise.all(
      [0, 1, 2].map(() => repo.createOnce(newOrder({ orderedAt }))),
    );
    const expected = created
      .map(({ order }) => order.id)
      .sort()
      .reverse();
    const range = { from: orderedAt, to: new Date(orderedAt.getTime() + 1) };

    const page1 = await repo.listByUser({ userId, limit: 2, ...range });
    const last = page1[page1.length - 1];
    const page2 = await repo.listByUser({ userId, limit: 2, cursor: last, ...range });

    expect([...page1, ...page2].map((order) => order.id)).toEqual(expected);
  });
});
