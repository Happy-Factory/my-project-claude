// Services depend on these interfaces, not on Prisma, so they can be tested with in-memory fakes.

import type { OrderStatus } from '../../api/contract';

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

/** Raised by ProjectRepository.delete while time entries still refer to the project. */
export class ProjectInUseError extends Error {
  constructor() {
    super('Project has time entries recorded against it');
    this.name = 'ProjectInUseError';
  }
}

/** What the API reads about a project. `createdById` is null once the creator's account is gone. */
export interface ProjectRecord {
  id: string;
  createdById: string | null;
}

export interface ProjectRepository {
  findById: (id: string) => Promise<ProjectRecord | null>;
  /**
   * Removes the project only if `ownerId` created it. True if a row was removed; false if there
   * was no such project or the caller is not its creator.
   */
  delete: (id: string, ownerId: string) => Promise<boolean>;
}

/** Amounts are plain numbers here: the largest possible total stays far below 2^53. */
export interface OrderItemRecord {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  lineAmount: number;
}

export interface NewOrder {
  userId: string;
  idempotencyKey: string;
  requestHash: string;
  currency: string;
  subtotalAmount: number;
  totalAmount: number;
  note: string | null;
  orderedAt: Date;
  /** Stored and returned in this order. */
  items: OrderItemRecord[];
}

export interface OrderRecord extends NewOrder {
  id: string;
  status: OrderStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Position of the last row of a page: the next page starts strictly after it. */
export interface OrderCursor {
  orderedAt: Date;
  id: string;
}

export interface OrderListQuery {
  userId: string;
  limit: number;
  cursor?: OrderCursor;
  status?: OrderStatus;
  /** Inclusive. */
  from?: Date;
  /** Exclusive. */
  to?: Date;
}

/** The order's user no longer exists (deleted while their access token was still valid). */
export class OrderOwnerMissingError extends Error {
  constructor() {
    super('The order owner does not exist');
    this.name = 'OrderOwnerMissingError';
  }
}

export interface OrderRepository {
  /**
   * Creates the order, or returns the one already stored under (userId, idempotencyKey) with
   * `created: false`, also when a concurrent request inserted it first. Throws
   * OrderOwnerMissingError if `userId` has no user row.
   */
  createOnce: (input: NewOrder) => Promise<{ order: OrderRecord; created: boolean }>;
  findById: (id: string) => Promise<OrderRecord | null>;
  /** Newest first by (orderedAt, id), at most `limit` rows after `cursor`. */
  listByUser: (query: OrderListQuery) => Promise<OrderRecord[]>;
}
