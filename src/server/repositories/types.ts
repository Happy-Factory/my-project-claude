// Services depend on these interfaces, not on Prisma, so they can be tested with in-memory fakes.

/** A user without credentials: what every lookup except login returns. */
export interface PublicUserRecord {
  id: string;
  email: string;
  createdAt: Date;
}

export interface UserRecord extends PublicUserRecord {
  passwordHash: string;
}

export interface UserRepository {
  /** For login only: the one lookup that needs the password hash. */
  findByEmail: (email: string) => Promise<UserRecord | null>;
  findById: (id: string) => Promise<PublicUserRecord | null>;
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

export interface NewEntry {
  userId: string;
  projectId: string;
  /** Seconds worked; the API validates the range before it reaches the repository. */
  duration: number;
}

export interface EntryRecord extends NewEntry {
  id: string;
  createdAt: Date;
}

/** Raised by EntryRepository.create when the owning user no longer exists. */
export class EntryOwnerNotFoundError extends Error {
  constructor() {
    super('Entry owner does not exist');
    this.name = 'EntryOwnerNotFoundError';
  }
}

/** Raised by EntryRepository.create when the project no longer exists. */
export class EntryProjectNotFoundError extends Error {
  constructor() {
    super('Entry project does not exist');
    this.name = 'EntryProjectNotFoundError';
  }
}

export interface EntryRepository {
  create: (input: NewEntry) => Promise<EntryRecord>;
}

export interface ProjectRepository {
  /** Only existence matters to the entries API, so only the id is read. */
  findById: (id: string) => Promise<{ id: string } | null>;
}
