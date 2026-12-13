import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type {
  RefreshTokenRecord,
  RefreshTokenRepository,
  UserRecord,
  UserRepository,
} from '../../src/server/repositories/types';

/** Cost 4 keeps tests fast; production hashes use cost 12. */
export const hashPassword = (password: string): string => bcrypt.hashSync(password, 4);

export const createFakeUserRepository = (users: UserRecord[] = []): UserRepository => ({
  findByEmail: async (email) => users.find((user) => user.email === email) ?? null,
  findById: async (id) => users.find((user) => user.id === id) ?? null,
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
    findByHash: async (tokenHash) => rows.find((row) => row.tokenHash === tokenHash) ?? null,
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
  };
};

export const TEST_USER: UserRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  passwordHash: hashPassword('correct horse battery staple'),
  createdAt: new Date('2026-11-26T00:00:00Z'),
};
export const TEST_PASSWORD = 'correct horse battery staple';
