/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { createPrismaEntryRepository } from '../../../src/server/repositories/prisma-repositories';
import {
  EntryOwnerNotFoundError,
  EntryProjectNotFoundError,
} from '../../../src/server/repositories/types';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// The dev database holds other people's rows: this suite only creates and removes rows whose ids
// it generated itself, and removes them in dependency order (entries, then user, then project).
describeDb('time entry inserts against foreign keys (Postgres)', () => {
  let prisma: PrismaClient;
  let userId: string;
  let projectId: string;

  beforeAll(async () => {
    prisma = createTestPrisma();
    userId = randomUUID();
    projectId = randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        email: `db-test-${userId}@example.invalid`,
        passwordHash: 'not-a-real-hash',
        updatedAt: new Date(),
      },
    });
    await prisma.project.create({ data: { id: projectId, name: `db-test ${projectId}` } });
  });

  afterAll(async () => {
    await prisma.timeEntry.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.$disconnect();
  });

  const repo = () => createPrismaEntryRepository(prisma);

  it('stores the entry when both the user and the project exist', async () => {
    const entry = await repo().create({ userId, projectId, duration: 60 });

    expect(entry).toMatchObject({ userId, projectId, duration: 60 });
    await prisma.timeEntry.delete({ where: { id: entry.id } });
  });

  it('reports a missing user as EntryOwnerNotFoundError', async () => {
    await expect(
      repo().create({ userId: randomUUID(), projectId, duration: 60 }),
    ).rejects.toBeInstanceOf(EntryOwnerNotFoundError);
  });

  it('reports a missing project as EntryProjectNotFoundError', async () => {
    await expect(
      repo().create({ userId, projectId: randomUUID(), duration: 60 }),
    ).rejects.toBeInstanceOf(EntryProjectNotFoundError);
  });
});
