/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { EntryOwnerNotFoundError } from '../../../src/server/repositories/types';
import { createPrismaEntryRepository } from '../../../src/server/repositories/prisma-repositories';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// The insert below is expected to fail, so no row is written. Nothing here creates or deletes rows.
describeDb('time entry insert with a missing owner (Postgres)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(() => prisma.$disconnect());

  it('reports a user that does not exist as EntryOwnerNotFoundError, not a raw database error', async () => {
    const repo = createPrismaEntryRepository(prisma);

    await expect(
      repo.create({ userId: randomUUID(), projectId: randomUUID(), duration: 60 }),
    ).rejects.toBeInstanceOf(EntryOwnerNotFoundError);
  });
});
