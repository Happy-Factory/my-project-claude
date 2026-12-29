import type { Prisma, PrismaClient } from '../generated/prisma/client';
import {
  EntryOwnerNotFoundError,
  EntryProjectNotFoundError,
  OrderOwnerMissingError,
  ProjectInUseError,
  type EntryRepository,
  type OrderCursor,
  type OrderListQuery,
  type OrderRecord,
  type OrderRepository,
  type ProjectRepository,
  type RefreshTokenRepository,
  type UserRepository,
} from './types';

export type UserDb = Pick<PrismaClient, 'user'>;
export type RefreshTokenDb = Pick<PrismaClient, 'refreshToken' | '$transaction'>;
export type EntryDb = Pick<PrismaClient, 'timeEntry'>;
export type ProjectDb = Pick<PrismaClient, 'project'>;

export const createPrismaProjectRepository = (db: ProjectDb): ProjectRepository => ({
  findById: (id) =>
    db.project.findUnique({ where: { id }, select: { id: true, createdById: true } }),
  delete: async (id, ownerId) => {
    try {
      const { count } = await db.project.deleteMany({ where: { id, createdById: ownerId } });
      return count > 0;
    } catch (error: unknown) {
      // TimeEntry.projectId is RESTRICT: Postgres refuses the delete while entries reference it.
      if (violatedForeignKey(error) === TIME_ENTRY_PROJECT_FK) throw new ProjectInUseError();
      throw error;
    }
  },
});

/** Prisma's code for a foreign key violation on write (checked against Postgres). */
const FOREIGN_KEY_VIOLATION_CODE = 'P2003';
// A delete that the RESTRICT foreign key refuses is reported with kind RestrictViolation.
const FOREIGN_KEY_KINDS = ['ForeignKeyConstraintViolation', 'RestrictViolation'];
// Constraint names Prisma generates from the schema: <Table>_<column>_fkey.
const TIME_ENTRY_OWNER_FK = 'TimeEntry_userId_fkey';
const TIME_ENTRY_PROJECT_FK = 'TimeEntry_projectId_fkey';

interface ForeignKeyCause {
  kind?: string;
  constraint?: { index?: string };
}

const prismaCodeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;

/** Name of the foreign key a failed write violated, or undefined for any other error. */
const violatedForeignKey = (error: unknown): string | undefined => {
  if (prismaCodeOf(error) !== FOREIGN_KEY_VIOLATION_CODE) return undefined;
  // prismaCodeOf only finds a code on a non-null object, so error is one here.
  const meta: unknown = (error as { meta?: unknown }).meta;
  const cause = readDriverCause(meta);
  return cause?.kind !== undefined && FOREIGN_KEY_KINDS.includes(cause.kind)
    ? cause.constraint?.index
    : undefined;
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
export type OrderDb = Pick<PrismaClient, 'order'>;

const PUBLIC_USER_SELECT = { id: true, email: true, createdAt: true } as const;
// The password hash leaves the database for login only; controllers must not return it.
const LOGIN_USER_SELECT = { ...PUBLIC_USER_SELECT, passwordHash: true } as const;

export const createPrismaUserRepository = (db: UserDb): UserRepository => ({
  findByEmail: (email) => db.user.findUnique({ where: { email }, select: LOGIN_USER_SELECT }),
  findById: (id) => db.user.findUnique({ where: { id }, select: PUBLIC_USER_SELECT }),
});

/** Either the client itself or the client inside a $transaction. */
type RefreshTokenClient = Pick<PrismaClient, 'refreshToken'>;

/** Revokes the token if it is still active; true only for the caller that revoked it. */
const revokeIfActive = async (
  client: RefreshTokenClient,
  id: string,
  at: Date,
): Promise<boolean> => {
  // A conditional UPDATE is atomic in Postgres: of two racing refreshes, only one sees count 1.
  const { count } = await client.refreshToken.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: at },
  });
  return count === 1;
};

export const createPrismaRefreshTokenRepository = (db: RefreshTokenDb): RefreshTokenRepository => ({
  create: (data) => db.refreshToken.create({ data }),
  findByHash: (tokenHash) => db.refreshToken.findUnique({ where: { tokenHash } }),
  revoke: (id, at) => revokeIfActive(db, id, at),
  rotate: (id, at, next) =>
    db.$transaction(async (tx) => {
      if (!(await revokeIfActive(tx, id, at))) return null;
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

const ORDER_INCLUDE = { items: { orderBy: { position: 'asc' } } } as const;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

const toOrderRecord = ({
  items,
  subtotalAmount,
  totalAmount,
  ...order
}: OrderRow): OrderRecord => ({
  ...order,
  subtotalAmount: Number(subtotalAmount),
  totalAmount: Number(totalAmount),
  items: items.map(({ productId, productName, unitPrice, quantity, lineAmount }) => ({
    productId,
    productName,
    unitPrice: Number(unitPrice),
    quantity,
    lineAmount: Number(lineAmount),
  })),
});

const UNIQUE_VIOLATION = 'P2002';

/** from is inclusive and to is exclusive; no condition when neither is given. */
const orderedAtRange = (from?: Date, to?: Date): Prisma.OrderWhereInput =>
  from || to ? { orderedAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {};

// Keyset paging: strictly after the cursor in (orderedAt DESC, id DESC) order, so rows inserted
// meanwhile never shift a page the way OFFSET would.
const afterCursor = (cursor?: OrderCursor): Prisma.OrderWhereInput =>
  cursor
    ? {
        OR: [
          { orderedAt: { lt: cursor.orderedAt } },
          { orderedAt: cursor.orderedAt, id: { lt: cursor.id } },
        ],
      }
    : {};

const listWhere = ({
  userId,
  cursor,
  status,
  from,
  to,
}: OrderListQuery): Prisma.OrderWhereInput => ({
  userId,
  ...(status ? { status } : {}),
  ...orderedAtRange(from, to),
  ...afterCursor(cursor),
});

export const createPrismaOrderRepository = (db: OrderDb): OrderRepository => {
  const findOne = async (where: Prisma.OrderWhereUniqueInput): Promise<OrderRecord | null> => {
    const row = await db.order.findUnique({ where, include: ORDER_INCLUDE });
    return row ? toOrderRecord(row) : null;
  };

  const findByKey = (userId: string, idempotencyKey: string) =>
    findOne({ userId_idempotencyKey: { userId, idempotencyKey } });

  return {
    createOnce: async ({ items, ...order }) => {
      // The common retry path (key already used) answers without provoking a unique violation.
      const existing = await findByKey(order.userId, order.idempotencyKey);
      if (existing) return { order: existing, created: false };
      try {
        const row = await db.order.create({
          data: {
            ...order,
            items: { create: items.map((item, position) => ({ position, ...item })) },
          },
          include: ORDER_INCLUDE,
        });
        return { order: toOrderRecord(row), created: true };
      } catch (error) {
        const code = prismaCodeOf(error);
        // The only foreign key an order insert can break is Order.userId (its items reference the
        // order created in the same statement), so this always means the user row is gone.
        if (code === FOREIGN_KEY_VIOLATION_CODE) throw new OrderOwnerMissingError();
        // Two requests with the same key raced past the lookup: the unique index let one win.
        if (code !== UNIQUE_VIOLATION) throw error;
        const winner = await findByKey(order.userId, order.idempotencyKey);
        if (!winner) throw error;
        return { order: winner, created: false };
      }
    },
    findById: (id) => findOne({ id }),
    listByUser: async (query) => {
      const rows = await db.order.findMany({
        where: listWhere(query),
        orderBy: [{ orderedAt: 'desc' }, { id: 'desc' }],
        take: query.limit,
        include: ORDER_INCLUDE,
      });
      return rows.map(toOrderRecord);
    },
  };
};
