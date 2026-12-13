import type { PrismaClient } from '../generated/prisma/client';
import type { RefreshTokenRepository, UserRepository } from './types';

export type UserDb = Pick<PrismaClient, 'user'>;
export type RefreshTokenDb = Pick<PrismaClient, 'refreshToken'>;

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
  revokeFamily: async (familyId, at) => {
    await db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: at },
    });
  },
});
