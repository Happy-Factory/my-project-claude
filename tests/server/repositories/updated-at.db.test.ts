/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// updatedAt is NOT NULL with no database default, so Prisma must fill it (@updatedAt): otherwise
// every create has to pass it by hand and every update leaves it stale.
describeDb('updatedAt is maintained by Prisma (Postgres)', () => {
  let prisma: PrismaClient;
  // The dev database holds other people's rows: only users with these ids are created and deleted.
  const userIds: string[] = [];

  const createUser = () => {
    const id = randomUUID();
    userIds.push(id);
    return prisma.user.create({
      data: { id, email: `jest-${id}@example.test`, passwordHash: 'not-a-real-hash' },
    });
  };

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      // Tasks go with their user (onDelete: Cascade).
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('sets User.updatedAt on create and advances it on update', async () => {
    const created = await createUser();
    expect(created.updatedAt).toBeInstanceOf(Date);

    const updated = await prisma.user.update({
      where: { id: created.id },
      data: { passwordHash: 'another-hash' },
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });

  it('sets Task.updatedAt on create and advances it on update', async () => {
    const user = await createUser();
    const created = await prisma.task.create({
      data: { id: randomUUID(), title: 'jest task', userId: user.id },
    });
    expect(created.updatedAt).toBeInstanceOf(Date);

    const updated = await prisma.task.update({
      where: { id: created.id },
      data: { status: 'done' },
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });
});
