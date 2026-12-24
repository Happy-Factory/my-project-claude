import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  EntryOwnerNotFoundError,
  type EntryRecord,
  type EntryRepository,
  type ProjectRepository,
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

export const createFakeProjectRepository = (
  projects: readonly { id: string }[] = [],
): ProjectRepository => ({
  findById: async (id) => projects.find((project) => project.id === id) ?? null,
});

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

export const TEST_USER: UserRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  passwordHash: hashPassword('correct horse battery staple'),
  createdAt: new Date('2026-11-26T00:00:00Z'),
};
export const TEST_PASSWORD = 'correct horse battery staple';
