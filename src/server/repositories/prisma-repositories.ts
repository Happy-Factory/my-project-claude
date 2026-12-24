import type { PrismaClient } from '../generated/prisma/client';
import {
  EntryOwnerNotFoundError,
  type EntryRepository,
  type RefreshTokenRepository,
  type UserRepository,
} from './types';

export type UserDb = Pick<PrismaClient, 'user'>;
export type RefreshTokenDb = Pick<PrismaClient, 'refreshToken' | '$transaction'>;
export type EntryDb = Pick<PrismaClient, 'timeEntry'>;

/** PostgreSQL SQLSTATE for a foreign key violation (Prisma 7 exposes it as `sqlState`). */
const FOREIGN_KEY_VIOLATION = '23503';

const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Error && 'sqlState' in error && error.sqlState === FOREIGN_KEY_VIOLATION;

export const createPrismaEntryRepository = (db: EntryDb): EntryRepository => ({
  create: async (data) => {
    try {
      return await db.timeEntry.create({ data });
    } catch (error: unknown) {
      // The only foreign key on this insert is the owner. Revisit when project_id gets one.
      if (isForeignKeyViolation(error)) throw new EntryOwnerNotFoundError();
      throw error;
    }
  },
});

const PUBLIC_USER_SELECT = { id: true, email: true, createdAt: true } as const;
// The password hash leaves the database for login only; controllers must not return it.
const LOGIN_USER_SELECT = { ...PUBLIC_USER_SELECT, passwordHash: true } as const;

export const createPrismaUserRepository = (db: UserDb): UserRepository => ({
  findByEmail: (email) => db.user.findUnique({ where: { email }, select: LOGIN_USER_SELECT }),
  findById: (id) => db.user.findUnique({ where: { id }, select: PUBLIC_USER_SELECT }),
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
