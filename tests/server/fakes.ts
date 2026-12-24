import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  EntryOwnerNotFoundError,
  ProjectInUseError,
  type ProjectRecord,
  type EntryRecord,
  type EntryRepository,
  type ProjectRepository,
  OrderOwnerMissingError,
  type OrderRecord,
  type OrderRepository,
  type RefreshTokenRecord,
  type RefreshTokenRepository,
  type UserRecord,
  type UserRepository,
} from '../../src/server/repositories/types';

/** Cost 4 keeps tests fast; production hashes use cost 12. */
export const hashPassword = (password: string): string => bcrypt.hashSync(password, 4);

export const createFakeUserRepository = (users: UserRecord[] = []): UserRepository => ({
  findByEmail: async (email) => users.find((user) => user.email === email) ?? null,
  // Like the Prisma repository, never hands out the password hash outside login.
  findById: async (id) => {
    const user = users.find((candidate) => candidate.id === id);
    return user ? { id: user.id, email: user.email, createdAt: user.createdAt } : null;
  },
});

export interface FakeRefreshTokenRepository extends RefreshTokenRepository {
  rows: RefreshTokenRecord[];
}

export const createFakeRefreshTokenRepository = (): FakeRefreshTokenRepository => {
  const rows: RefreshTokenRecord[] = [];
  return {
    rows,
    create: async (input) => {
      const row: RefreshTokenRecord = { id: randomUUID(), revokedAt: null, ...input };
      rows.push(row);
      return row;
    },
    // A copy, like a DB read: later writes must not show through a record already fetched.
    findByHash: async (tokenHash) => {
      const row = rows.find((candidate) => candidate.tokenHash === tokenHash);
      return row ? { ...row } : null;
    },
    revoke: async (id, at) => {
      const row = rows.find((candidate) => candidate.id === id && candidate.revokedAt === null);
      if (!row) return false;
      row.revokedAt = at;
      return true;
    },
    revokeFamily: async (familyId, at) => {
      rows
        .filter((row) => row.familyId === familyId && row.revokedAt === null)
        .forEach((row) => {
          row.revokedAt = at;
        });
    },
    // No await between the revoke and the push, so this is atomic like the DB transaction.
    rotate: async (id, at, next) => {
      const row = rows.find((candidate) => candidate.id === id && candidate.revokedAt === null);
      if (!row) return null;
      row.revokedAt = at;
      const created: RefreshTokenRecord = { id: randomUUID(), revokedAt: null, ...next };
      rows.push(created);
      return created;
    },
    hasActiveToken: async (familyId, at) =>
      rows.some(
        (row) =>
          row.familyId === familyId &&
          row.revokedAt === null &&
          row.expiresAt.getTime() > at.getTime(),
      ),
  };
};

export interface FakeEntryRepository extends EntryRepository {
  rows: EntryRecord[];
}

export interface FakeProjectRepository extends ProjectRepository {
  rows: ProjectRecord[];
}

/**
 * `inUse` lists projects that have time recorded against them: deleting one fails like the
 * RESTRICT foreign key does in Postgres.
 */
export const createFakeProjectRepository = (
  projects: readonly ProjectRecord[] = [],
  inUse: readonly string[] = [],
): FakeProjectRepository => {
  const rows = [...projects];
  return {
    rows,
    findById: async (id) => rows.find((project) => project.id === id) ?? null,
    delete: async (id, ownerId) => {
      if (inUse.includes(id)) throw new ProjectInUseError();
      const index = rows.findIndex(
        (project) => project.id === id && project.createdById === ownerId,
      );
      if (index === -1) return false;
      rows.splice(index, 1);
      return true;
    },
  };
};

/** Like the foreign key: an entry can only be inserted for a user that is still in `owners`. */
export const createFakeEntryRepository = (
  owners: readonly UserRecord[] = [],
): FakeEntryRepository => {
  const rows: EntryRecord[] = [];
  return {
    rows,
    create: async (input) => {
      if (!owners.some((owner) => owner.id === input.userId)) throw new EntryOwnerNotFoundError();
      const row: EntryRecord = { id: randomUUID(), createdAt: new Date(), ...input };
      rows.push(row);
      return { ...row };
    },
  };
};

export interface FakeOrderRepository extends OrderRepository {
  rows: OrderRecord[];
}

const copyOrder = (row: OrderRecord): OrderRecord => ({
  ...row,
  items: row.items.map((item) => ({ ...item })),
});

// Same order as the SQL `ORDER BY "orderedAt" DESC, id DESC` (uuid order is lowercase hex order).
const newestFirst = (a: OrderRecord, b: OrderRecord): number =>
  b.orderedAt.getTime() - a.orderedAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/**
 * `userIds`, when given, plays the User table: creating an order for anyone else fails like the
 * foreign key does in Postgres. Omitted, every user exists.
 */
export const createFakeOrderRepository = (userIds?: string[]): FakeOrderRepository => {
  const rows: OrderRecord[] = [];
  return {
    rows,
    createOnce: async (input) => {
      if (userIds && !userIds.includes(input.userId)) throw new OrderOwnerMissingError();
      const existing = rows.find(
        (row) => row.userId === input.userId && row.idempotencyKey === input.idempotencyKey,
      );
      if (existing) return { order: copyOrder(existing), created: false };
      const row: OrderRecord = {
        ...input,
        id: randomUUID(),
        status: 'placed',
        items: input.items.map((item) => ({ ...item })),
        createdAt: input.orderedAt,
        updatedAt: input.orderedAt,
      };
      rows.push(row);
      return { order: copyOrder(row), created: true };
    },
    findById: async (id) => {
      const row = rows.find((candidate) => candidate.id === id);
      return row ? copyOrder(row) : null;
    },
    listByUser: async ({ userId, limit, cursor, status, from, to }) =>
      rows
        .filter(
          (row) =>
            row.userId === userId &&
            (!status || row.status === status) &&
            (!from || row.orderedAt.getTime() >= from.getTime()) &&
            (!to || row.orderedAt.getTime() < to.getTime()) &&
            (!cursor ||
              row.orderedAt.getTime() < cursor.orderedAt.getTime() ||
              (row.orderedAt.getTime() === cursor.orderedAt.getTime() && row.id < cursor.id)),
        )
        .sort(newestFirst)
        .slice(0, limit)
        .map(copyOrder),
  };
};

export const TEST_USER: UserRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  passwordHash: hashPassword('correct horse battery staple'),
  createdAt: new Date('2026-11-26T00:00:00Z'),
};
export const TEST_PASSWORD = 'correct horse battery staple';
