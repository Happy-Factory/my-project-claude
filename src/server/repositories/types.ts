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
  /**
   * Revokes `id` and stores its successor atomically, so no reader ever sees the old token
   * revoked without the new one. Returns null, creating nothing, if `id` was already revoked.
   */
  rotate: (id: string, at: Date, next: NewRefreshToken) => Promise<RefreshTokenRecord | null>;
  revokeFamily: (familyId: string, at: Date) => Promise<void>;
  /** True while the family still has a usable token, i.e. the session lives on. */
  hasActiveToken: (familyId: string, at: Date) => Promise<boolean>;
}
