/**
 * @jest-environment node
 */
import { randomUUID } from 'node:crypto';
import { createPrismaUserRepository } from '../../../src/server/repositories/prisma-repositories';
import { createTestPrisma, describeDb, type PrismaClient } from '../db-test-client';

// Login lowercases the address before looking it up, so a row stored with capitals could never
// be found again. The database itself must refuse such rows, whatever code inserts them.
describeDb('User.email is stored lowercase (Postgres)', () => {
  let prisma: PrismaClient;
  // The dev database holds other people's rows: only users with these ids are created and deleted.
  const ids: string[] = [];

  const insertUser = (email: string) => {
    const id = randomUUID();
    ids.push(id);
    return prisma.user.create({
      data: { id, email, passwordHash: 'not-a-real-hash', updatedAt: new Date() },
    });
  };

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('rejects an email containing uppercase letters', async () => {
    await expect(insertUser(`Jest-${randomUUID()}@Example.test`)).rejects.toThrow(
      /User_email_lowercase/,
    );
  });

  it('accepts a lowercase email, which findByEmail then finds', async () => {
    const email = `jest-${randomUUID()}@example.test`;
    const created = await insertUser(email);

    const found = await createPrismaUserRepository(prisma).findByEmail(email);
    expect(found?.id).toBe(created.id);
  });
});
