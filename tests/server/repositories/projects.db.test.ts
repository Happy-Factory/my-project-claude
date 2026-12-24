/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { createPrismaProjectRepository } from '../../../src/server/repositories/prisma-repositories';
import { ProjectInUseError } from '../../../src/server/repositories/types';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// The dev database holds other people's rows: this suite only creates and removes rows whose ids
// it generated itself, and removes them in dependency order (entries, then projects, then users).
describeDb('project deletion against foreign keys (Postgres)', () => {
  let prisma: PrismaClient;
  let userId: string;
  let otherUserId: string;
  const projectIds: string[] = [];

  const createUser = async () => {
    const id = randomUUID();
    await prisma.user.create({
      data: {
        id,
        email: `db-test-${id}@example.invalid`,
        passwordHash: 'not-a-real-hash',
        updatedAt: new Date(),
      },
    });
    return id;
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    userId = await createUser();
    otherUserId = await createUser();
  });

  afterAll(async () => {
    await prisma.timeEntry.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
    await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
    await prisma.$disconnect();
  });

  const createProject = async (createdById: string | null = userId) => {
    const id = randomUUID();
    projectIds.push(id);
    await prisma.project.create({ data: { id, name: `db-test ${id}`, createdById } });
    return id;
  };

  const repo = () => createPrismaProjectRepository(prisma);

  it('refuses to delete a project that time has been recorded against', async () => {
    const projectId = await createProject();
    const entry = await prisma.timeEntry.create({ data: { userId, projectId, duration: 60 } });

    await expect(repo().delete(projectId, userId)).rejects.toBeInstanceOf(ProjectInUseError);

    await prisma.timeEntry.delete({ where: { id: entry.id } });
  });

  it('deletes an unused project for its creator, once, then reports it as already gone', async () => {
    const projectId = await createProject();

    await expect(repo().delete(projectId, userId)).resolves.toBe(true);
    await expect(repo().delete(projectId, userId)).resolves.toBe(false);
  });

  it('does not delete a project for anyone but its creator', async () => {
    const projectId = await createProject();

    await expect(repo().delete(projectId, otherUserId)).resolves.toBe(false);
    expect(await prisma.project.findUnique({ where: { id: projectId } })).not.toBeNull();
  });

  it('does not delete a project whose creator account is gone', async () => {
    const projectId = await createProject(null);

    await expect(repo().delete(projectId, userId)).resolves.toBe(false);
    expect(await prisma.project.findUnique({ where: { id: projectId } })).not.toBeNull();
  });
});
