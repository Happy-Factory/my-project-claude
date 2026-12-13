// Services depend on these interfaces, not on Prisma, so they can be tested with in-memory fakes.

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

export interface UserRepository {
  findByEmail: (email: string) => Promise<UserRecord | null>;
  findById: (id: string) => Promise<UserRecord | null>;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface NewRefreshToken {
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}

export interface RefreshTokenRepository {
  create: (input: NewRefreshToken) => Promise<RefreshTokenRecord>;
  findByHash: (tokenHash: string) => Promise<RefreshTokenRecord | null>;
  /** Returns false if the token was already revoked, so two concurrent refreshes can't both win. */
  revoke: (id: string, at: Date) => Promise<boolean>;
  revokeFamily: (familyId: string, at: Date) => Promise<void>;
}
