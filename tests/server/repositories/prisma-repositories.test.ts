/**
 * @jest-environment node
 */
import {
  EntryOwnerNotFoundError,
  EntryProjectNotFoundError,
  ProjectInUseError,
} from '../../../src/server/repositories/types';
import {
  createPrismaEntryRepository,
  createPrismaProjectRepository,
  createPrismaRefreshTokenRepository,
  createPrismaUserRepository,
  type EntryDb,
  type ProjectDb,
  type RefreshTokenDb,
  type UserDb,
} from '../../../src/server/repositories/prisma-repositories';

const AT = new Date('2026-12-13T00:00:00Z');

// Shape of Prisma 7's error for a foreign key violation, as seen against Postgres.
const foreignKeyError = (constraint: string) =>
  Object.assign(new Error('Foreign key constraint failed'), {
    code: 'P2003',
    meta: {
      driverAdapterError: {
        cause: { kind: 'ForeignKeyConstraintViolation', constraint: { index: constraint } },
      },
    },
  });

describe('Prisma repositories', () => {
  describe('user repository', () => {
    it('selects the password hash for login (findByEmail) only', async () => {
      const findUnique = jest.fn().mockResolvedValue(null);
      const repo = createPrismaUserRepository({ user: { findUnique } } as unknown as UserDb);

      await repo.findByEmail('a@example.com');
      await repo.findById('id-1');

      expect(findUnique).toHaveBeenNthCalledWith(1, {
        where: { email: 'a@example.com' },
        select: { id: true, email: true, passwordHash: true, createdAt: true },
      });
      expect(findUnique).toHaveBeenNthCalledWith(2, {
        where: { id: 'id-1' },
        select: { id: true, email: true, createdAt: true },
      });
    });
  });

  describe('entry repository', () => {
    it('creates the entry with exactly the fields it was given', async () => {
      const create = jest.fn().mockResolvedValue({ id: 'e-1' });
      const repo = createPrismaEntryRepository({ timeEntry: { create } } as unknown as EntryDb);

      await repo.create({ userId: 'u-1', projectId: 'p-1', duration: 900 });

      expect(create).toHaveBeenCalledWith({
        data: { userId: 'u-1', projectId: 'p-1', duration: 900 },
      });
    });

    it('turns a violated owner foreign key into EntryOwnerNotFoundError', async () => {
      const create = jest.fn().mockRejectedValue(foreignKeyError('TimeEntry_userId_fkey'));
      const repo = createPrismaEntryRepository({ timeEntry: { create } } as unknown as EntryDb);

      const attempt = repo.create({ userId: 'u-1', projectId: 'p-1', duration: 900 });

      await expect(attempt).rejects.toBeInstanceOf(EntryOwnerNotFoundError);
    });

    it('turns a violated project foreign key into EntryProjectNotFoundError', async () => {
      const create = jest.fn().mockRejectedValue(foreignKeyError('TimeEntry_projectId_fkey'));
      const repo = createPrismaEntryRepository({ timeEntry: { create } } as unknown as EntryDb);

      const attempt = repo.create({ userId: 'u-1', projectId: 'p-1', duration: 900 });

      await expect(attempt).rejects.toBeInstanceOf(EntryProjectNotFoundError);
    });

    it('rethrows other database errors unchanged', async () => {
      const checkError = Object.assign(new Error('check violated'), {
        code: 'P2004',
        meta: { driverAdapterError: { cause: { kind: 'CheckViolation' } } },
      });
      const create = jest.fn().mockRejectedValue(checkError);
      const repo = createPrismaEntryRepository({ timeEntry: { create } } as unknown as EntryDb);

      const attempt = repo.create({ userId: 'u-1', projectId: 'p-1', duration: 900 });

      await expect(attempt).rejects.toBe(checkError);
    });
  });

  describe('project repository', () => {
    it('looks a project up by id, reading only the id', async () => {
      const findUnique = jest.fn().mockResolvedValue(null);
      const repo = createPrismaProjectRepository({
        project: { findUnique },
      } as unknown as ProjectDb);

      await repo.findById('p-1');

      expect(findUnique).toHaveBeenCalledWith({
        where: { id: 'p-1' },
        select: { id: true, createdById: true },
      });
    });

    it('deletes only projects the given user created, and reports whether a row was removed', async () => {
      const deleteMany = jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      const repo = createPrismaProjectRepository({
        project: { deleteMany },
      } as unknown as ProjectDb);

      await expect(repo.delete('p-1', 'u-1')).resolves.toBe(true);
      await expect(repo.delete('p-2', 'u-1')).resolves.toBe(false);
      expect(deleteMany).toHaveBeenNthCalledWith(1, { where: { id: 'p-1', createdById: 'u-1' } });
    });

    it('turns a project that time entries still reference into ProjectInUseError', async () => {
      const deleteMany = jest.fn().mockRejectedValue(foreignKeyError('TimeEntry_projectId_fkey'));
      const repo = createPrismaProjectRepository({
        project: { deleteMany },
      } as unknown as ProjectDb);

      await expect(repo.delete('p-1', 'u-1')).rejects.toBeInstanceOf(ProjectInUseError);
    });
  });

  describe('refresh token repository', () => {
    const build = () => {
      const delegate = {
        create: jest.fn().mockResolvedValue({ id: 'rt-1' }),
        findUnique: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
      };
      // The callback runs against the same delegate, standing in for the transaction client.
      const $transaction = jest.fn((run: (tx: unknown) => unknown) =>
        run({ refreshToken: delegate }),
      );
      const repo = createPrismaRefreshTokenRepository({
        refreshToken: delegate,
        $transaction,
      } as unknown as RefreshTokenDb);
      return { delegate, repo };
    };

    it('revoke only claims a token that is still active, and reports whether it did', async () => {
      const { delegate, repo } = build();

      await expect(repo.revoke('rt-1', AT)).resolves.toBe(true);
      expect(delegate.updateMany).toHaveBeenCalledWith({
        where: { id: 'rt-1', revokedAt: null },
        data: { revokedAt: AT },
      });

      delegate.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(repo.revoke('rt-1', AT)).resolves.toBe(false);
    });

    it('revokeFamily revokes every active token in the family', async () => {
      const { delegate, repo } = build();
      await repo.revokeFamily('fam-1', AT);

      expect(delegate.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'fam-1', revokedAt: null },
        data: { revokedAt: AT },
      });
    });

    it('rotate revokes and creates inside one transaction', async () => {
      const { delegate, repo } = build();
      const next = { userId: 'u', tokenHash: 'h2', familyId: 'f', expiresAt: AT };

      await expect(repo.rotate('rt-1', AT, next)).resolves.toEqual({ id: 'rt-1' });
      expect(delegate.updateMany).toHaveBeenCalledWith({
        where: { id: 'rt-1', revokedAt: null },
        data: { revokedAt: AT },
      });
      expect(delegate.create).toHaveBeenCalledWith({ data: next });
    });

    it('rotate creates nothing and returns null when the token was already revoked', async () => {
      const { delegate, repo } = build();
      delegate.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        repo.rotate('rt-1', AT, { userId: 'u', tokenHash: 'h2', familyId: 'f', expiresAt: AT }),
      ).resolves.toBeNull();
      expect(delegate.create).not.toHaveBeenCalled();
    });

    it('hasActiveToken counts only unrevoked, unexpired tokens in the family', async () => {
      const { delegate, repo } = build();

      await expect(repo.hasActiveToken('fam-1', AT)).resolves.toBe(false);
      delegate.count.mockResolvedValueOnce(1);
      await expect(repo.hasActiveToken('fam-1', AT)).resolves.toBe(true);
      expect(delegate.count).toHaveBeenCalledWith({
        where: { familyId: 'fam-1', revokedAt: null, expiresAt: { gt: AT } },
      });
    });

    it('create and findByHash pass through to Prisma', async () => {
      const { delegate, repo } = build();
      const input = { userId: 'u', tokenHash: 'h', familyId: 'f', expiresAt: AT };

      await repo.create(input);
      await repo.findByHash('h');

      expect(delegate.create).toHaveBeenCalledWith({ data: input });
      expect(delegate.findUnique).toHaveBeenCalledWith({ where: { tokenHash: 'h' } });
    });
  });
});
