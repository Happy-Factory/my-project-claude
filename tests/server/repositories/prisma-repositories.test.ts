/**
 * @jest-environment node
 */
import {
  createPrismaRefreshTokenRepository,
  createPrismaUserRepository,
  type RefreshTokenDb,
  type UserDb,
} from '../../../src/server/repositories/prisma-repositories';

const AT = new Date('2026-12-13T00:00:00Z');

describe('Prisma repositories', () => {
  describe('user repository', () => {
    it('selects only the fields auth needs', async () => {
      const findUnique = jest.fn().mockResolvedValue(null);
      const repo = createPrismaUserRepository({ user: { findUnique } } as unknown as UserDb);

      await repo.findByEmail('a@example.com');
      await repo.findById('id-1');

      const select = { id: true, email: true, passwordHash: true, createdAt: true };
      expect(findUnique).toHaveBeenNthCalledWith(1, { where: { email: 'a@example.com' }, select });
      expect(findUnique).toHaveBeenNthCalledWith(2, { where: { id: 'id-1' }, select });
    });
  });

  describe('refresh token repository', () => {
    const build = () => {
      const delegate = {
        create: jest.fn().mockResolvedValue({ id: 'rt-1' }),
        findUnique: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      };
      const repo = createPrismaRefreshTokenRepository({
        refreshToken: delegate,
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
