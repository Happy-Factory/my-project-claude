/**
 * @jest-environment node
 */
import { createHash, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../src/server/generated/prisma/client';
import { createPrismaRefreshTokenRepository } from '../../../src/server/repositories/prisma-repositories';
import type { NewRefreshToken } from '../../../src/server/repositories/types';

// The generated client.ts sets a `__dirname` shim from `import.meta.url`, which babel-jest cannot
// compile to CommonJS. With a driver adapter that path is never read, so this exposes the very
// class client.ts exports, built from the same generated config, without touching any config.
jest.mock('../../../src/server/generated/prisma/client', () => {
  const generated = jest.requireActual('../../../src/server/generated/prisma/internal/class');
  return { PrismaClient: generated.getPrismaClientClass() };
});
// The generated config import()s the query compiler as .mjs, which Jest only loads under
// --experimental-vm-modules. Prisma ships byte-equivalent CommonJS builds next to them.
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
);
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
);

// The mocked-Prisma tests cannot prove row locking or rollback; only a real Postgres can. CI has
// no database, so the suite skips itself there instead of failing.
const describeDb = process.env.DATABASE_URL ? describe : describe.skip;

const HOUR_MS = 60 * 60 * 1000;

describeDb('Prisma refresh token repository against Postgres', () => {
  let prisma: PrismaClient;
  let repo: ReturnType<typeof createPrismaRefreshTokenRepository>;
  // The dev database holds other people's rows: everything below is scoped to this user, and
  // deleting it in afterAll cascades to every token the suite created.
  const userId = randomUUID();

  const uniqueHash = () => createHash('sha256').update(randomUUID()).digest('hex');
  const newToken = (familyId: string, overrides: Partial<NewRefreshToken> = {}) => ({
    userId,
    tokenHash: uniqueHash(),
    familyId,
    expiresAt: new Date(Date.now() + HOUR_MS),
    ...overrides,
  });

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    repo = createPrismaRefreshTokenRepository(prisma);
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

  it('lets exactly one of many concurrent rotations win, leaving one active token', async () => {
    const familyId = randomUUID();
    const original = await repo.create(newToken(familyId));
    const now = new Date();

    // Each caller arrives before any commit, so the losers must block on the row lock and then
    // see revokedAt already set. End-to-end runs never reached this null path.
    const results = await Promise.all(
      Array.from({ length: 5 }, () => repo.rotate(original.id, now, newToken(familyId))),
    );

    const winners = results.filter((r) => r !== null);
    expect(winners).toHaveLength(1);
    expect(results.filter((r) => r === null)).toHaveLength(4);

    const active = await prisma.refreshToken.findMany({ where: { familyId, revokedAt: null } });
    expect(active.map((t) => t.id)).toEqual([winners[0]!.id]);
    const total = await prisma.refreshToken.count({ where: { familyId } });
    // Losers must not leave orphan successors behind.
    expect(total).toBe(2);
  });

  it('rolls back the revoke when creating the successor fails', async () => {
    const familyId = randomUUID();
    const original = await repo.create(newToken(familyId));
    const other = await repo.create(newToken(randomUUID()));

    // Reusing an existing hash violates the unique index inside the transaction.
    await expect(
      repo.rotate(original.id, new Date(), newToken(familyId, { tokenHash: other.tokenHash })),
    ).rejects.toThrow();

    const after = await prisma.refreshToken.findUnique({ where: { id: original.id } });
    expect(after?.revokedAt).toBeNull();
    await expect(repo.hasActiveToken(familyId, new Date())).resolves.toBe(true);
  });

  describe('hasActiveToken', () => {
    it('is true while a live token exists and false once the family is revoked', async () => {
      const familyId = randomUUID();
      await repo.create(newToken(familyId));

      await expect(repo.hasActiveToken(familyId, new Date())).resolves.toBe(true);
      await repo.revokeFamily(familyId, new Date());
      await expect(repo.hasActiveToken(familyId, new Date())).resolves.toBe(false);
    });

    it('is false once the only token has expired', async () => {
      const familyId = randomUUID();
      const expiresAt = new Date(Date.now() + HOUR_MS);
      await repo.create(newToken(familyId, { expiresAt }));

      await expect(repo.hasActiveToken(familyId, new Date(expiresAt.getTime() - 1))).resolves.toBe(
        true,
      );
      // expiresAt itself counts as expired, so a token is never usable at its deadline.
      await expect(repo.hasActiveToken(familyId, expiresAt)).resolves.toBe(false);
    });
  });

  it('revokeFamily leaves the same user’s other sessions alone', async () => {
    const familyA = randomUUID();
    const familyB = randomUUID();
    await repo.create(newToken(familyA));
    const b = await repo.create(newToken(familyB));

    await repo.revokeFamily(familyA, new Date());

    await expect(repo.hasActiveToken(familyA, new Date())).resolves.toBe(false);
    const untouched = await prisma.refreshToken.findUnique({ where: { id: b.id } });
    expect(untouched?.revokedAt).toBeNull();
  });
});
