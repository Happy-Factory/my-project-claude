import type { PrismaClient } from '../generated/prisma/client';
import type { RefreshTokenRepository, UserRepository } from './types';

export type UserDb = Pick<PrismaClient, 'user'>;
export type RefreshTokenDb = Pick<PrismaClient, 'refreshToken' | '$transaction'>;

// passwordHash is selected for login only; controllers must not return UserRecord as-is.
const USER_SELECT = { id: true, email: true, passwordHash: true, createdAt: true } as const;

export const createPrismaUserRepository = (db: UserDb): UserRepository => ({
  findByEmail: (email) => db.user.findUnique({ where: { email }, select: USER_SELECT }),
  findById: (id) => db.user.findUnique({ where: { id }, select: USER_SELECT }),
});

export const createPrismaRefreshTokenRepository = (db: RefreshTokenDb): RefreshTokenRepository => ({
  create: (data) => db.refreshToken.create({ data }),
  findByHash: (tokenHash) => db.refreshToken.findUnique({ where: { tokenHash } }),
  revoke: async (id, at) => {
    // A conditional UPDATE is atomic in Postgres: of two racing refreshes, only one sees count 1.
    const { count } = await db.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: at },
    });
    return count === 1;
  },
  rotate: (id, at, next) =>
    db.$transaction(async (tx) => {
      const { count } = await tx.refreshToken.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: at },
      });
      if (count !== 1) return null;
      return tx.refreshToken.create({ data: next });
    }),
  revokeFamily: async (familyId, at) => {
    await db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: at },
    });
  },
  hasActiveToken: async (familyId, at) => {
    const count = await db.refreshToken.count({
      where: { familyId, revokedAt: null, expiresAt: { gt: at } },
    });
    return count > 0;
  },
});
