/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { createPrismaProjectRepository } from '../../../src/server/repositories/prisma-repositories';
import { ProjectInUseError } from '../../../src/server/repositories/types';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// The dev database holds other people's rows: this suite only creates and removes rows whose ids
// it generated itself, and removes them in dependency order (entries, then project and user).
describeDb('project deletion against foreign keys (Postgres)', () => {
  let prisma: PrismaClient;
  let userId: string;
  const projectIds: string[] = [];

  beforeAll(async () => {
    prisma = createTestPrisma();
    userId = randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        email: `db-test-${userId}@example.invalid`,
        passwordHash: 'not-a-real-hash',
        updatedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.timeEntry.deleteMany({ where: { userId } });
    await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  const createProject = async () => {
    const id = randomUUID();
    projectIds.push(id);
    await prisma.project.create({ data: { id, name: `db-test ${id}` } });
    return id;
  };

  it('refuses to delete a project that time has been recorded against', async () => {
    const projectId = await createProject();
    const entry = await prisma.timeEntry.create({
      data: { userId, projectId, duration: 60 },
    });
    const repo = createPrismaProjectRepository(prisma);

    await expect(repo.delete(projectId)).rejects.toBeInstanceOf(ProjectInUseError);

    await prisma.timeEntry.delete({ where: { id: entry.id } });
  });

  it('deletes an unused project once, then reports it as already gone', async () => {
    const projectId = await createProject();
    const repo = createPrismaProjectRepository(prisma);

    await expect(repo.delete(projectId)).resolves.toBe(true);
    await expect(repo.delete(projectId)).resolves.toBe(false);
  });
});
