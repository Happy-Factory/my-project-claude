import type { PrismaClient } from '../generated/prisma/client';
import {
  EntryOwnerNotFoundError,
  EntryProjectNotFoundError,
  type EntryRepository,
  type ProjectRepository,
  type RefreshTokenRepository,
  type UserRepository,
} from './types';

export type UserDb = Pick<PrismaClient, 'user'>;
export type RefreshTokenDb = Pick<PrismaClient, 'refreshToken' | '$transaction'>;
export type EntryDb = Pick<PrismaClient, 'timeEntry'>;
export type ProjectDb = Pick<PrismaClient, 'project'>;

export const createPrismaProjectRepository = (db: ProjectDb): ProjectRepository => ({
  findById: (id) => db.project.findUnique({ where: { id }, select: { id: true } }),
});

/** Prisma's code for a foreign key violation on write (checked against Postgres). */
const FOREIGN_KEY_VIOLATION_CODE = 'P2003';
const FOREIGN_KEY_KIND = 'ForeignKeyConstraintViolation';
// Constraint names Prisma generates from the schema: <Table>_<column>_fkey.
const TIME_ENTRY_OWNER_FK = 'TimeEntry_userId_fkey';
const TIME_ENTRY_PROJECT_FK = 'TimeEntry_projectId_fkey';

interface ForeignKeyCause {
  kind?: string;
  constraint?: { index?: string };
}

/** Name of the foreign key a failed write violated, or undefined for any other error. */
const violatedForeignKey = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null) return undefined;
  if (!('code' in error) || error.code !== FOREIGN_KEY_VIOLATION_CODE) return undefined;
  const meta: unknown = 'meta' in error ? error.meta : undefined;
  const cause = readDriverCause(meta);
  return cause?.kind === FOREIGN_KEY_KIND ? cause.constraint?.index : undefined;
};

const readDriverCause = (meta: unknown): ForeignKeyCause | undefined => {
  if (typeof meta !== 'object' || meta === null || !('driverAdapterError' in meta))
    return undefined;
  const adapterError: unknown = meta.driverAdapterError;
  if (typeof adapterError !== 'object' || adapterError === null || !('cause' in adapterError))
    return undefined;
  const cause: unknown = adapterError.cause;
  return typeof cause === 'object' && cause !== null ? (cause as ForeignKeyCause) : undefined;
};

export const createPrismaEntryRepository = (db: EntryDb): EntryRepository => ({
  create: async (data) => {
    try {
      return await db.timeEntry.create({ data });
    } catch (error: unknown) {
      const violated = violatedForeignKey(error);
      if (violated === TIME_ENTRY_OWNER_FK) throw new EntryOwnerNotFoundError();
      if (violated === TIME_ENTRY_PROJECT_FK) throw new EntryProjectNotFoundError();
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
