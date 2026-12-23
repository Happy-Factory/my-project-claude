import { createHash } from 'node:crypto';
import {
  ERROR_CODES,
  type OrderData,
  type OrderListData,
  type OrderStatus,
} from '../../api/contract';
import { AppError, unauthorized } from '../http/errors';
import { validationError } from '../http/validate';
import {
  OrderOwnerMissingError,
  type NewOrder,
  type OrderCursor,
  type OrderRecord,
  type OrderRepository,
} from '../repositories/types';

export interface CreateOrderItemInput {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
}

/** Already validated by the controller. Amounts are never accepted from the client. */
export interface CreateOrderInput {
  currency: string;
  items: CreateOrderItemInput[];
  note?: string;
}

export interface ListOrdersQuery {
  limit: number;
  /** Opaque: whatever an earlier page returned as `nextCursor`. */
  cursor?: string;
  status?: OrderStatus;
  from?: Date;
  to?: Date;
}

export interface OrderService {
  create: (userId: string, idempotencyKey: string, input: CreateOrderInput) => Promise<OrderData>;
  list: (userId: string, query: ListOrdersQuery) => Promise<OrderListData>;
  /** 404 both for a missing order and for someone else's, so ids can't be probed. */
  get: (userId: string, orderId: string) => Promise<OrderData>;
}

export interface OrderServiceDeps {
  orders: OrderRepository;
  now?: () => Date;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Field order fixed and `note` normalized, so equal requests always hash the same. */
const hashRequest = ({ currency, items, note }: CreateOrderInput): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        currency,
        items: items.map(({ productId, productName, unitPrice, quantity }) => ({
          productId,
          productName,
          unitPrice,
          quantity,
        })),
        note: note ?? null,
      }),
    )
    .digest('hex');

const encodeCursor = ({ orderedAt, id }: OrderRecord): string =>
  Buffer.from(JSON.stringify({ o: orderedAt.toISOString(), i: id })).toString('base64url');

const invalidCursor = () =>
  validationError('Query parameters are invalid', { cursor: ['is invalid'] });

const decodeCursor = (cursor: string): OrderCursor => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const { o, i } = (parsed ?? {}) as { o?: unknown; i?: unknown };
  if (typeof o !== 'string' || typeof i !== 'string' || !UUID_PATTERN.test(i))
    throw invalidCursor();
  const orderedAt = new Date(o);
  if (Number.isNaN(orderedAt.getTime())) throw invalidCursor();
  return { orderedAt, id: i };
};

const toOrderData = (order: OrderRecord): OrderData => ({
  id: order.id,
  userId: order.userId,
  status: order.status,
  currency: order.currency,
  subtotalAmount: order.subtotalAmount,
  totalAmount: order.totalAmount,
  items: order.items.map((item) => ({ ...item })),
  ...(order.note !== null ? { note: order.note } : {}),
  orderedAt: order.orderedAt.toISOString(),
  createdAt: order.createdAt.toISOString(),
  updatedAt: order.updatedAt.toISOString(),
});

const notFound = () => new AppError(404, ERROR_CODES.NOT_FOUND, 'Order not found');

/**
 * A valid token for a deleted user is a dead session, as on GET /me: 401, not a 500. The
 * requireExistingUser middleware already catches this; the foreign key covers a user deleted
 * between that check and this insert.
 */
const createOnceForLiveUser = async (
  orders: OrderRepository,
  input: NewOrder,
): Promise<OrderRecord> => {
  try {
    return (await orders.createOnce(input)).order;
  } catch (error) {
    if (error instanceof OrderOwnerMissingError) {
      throw unauthorized(ERROR_CODES.UNAUTHORIZED, 'User no longer exists');
    }
    throw error;
  }
};

export const createOrderService = ({
  orders,
  now = () => new Date(),
}: OrderServiceDeps): OrderService => ({
  create: async (userId, idempotencyKey, input) => {
    const items = input.items.map((item) => ({
      ...item,
      lineAmount: item.unitPrice * item.quantity,
    }));
    const subtotalAmount = items.reduce((sum, item) => sum + item.lineAmount, 0);
    const requestHash = hashRequest(input);

    const order = await createOnceForLiveUser(orders, {
      userId,
      idempotencyKey,
      requestHash,
      currency: input.currency,
      subtotalAmount,
      // No tax, shipping or discounts yet; they would be added here, still on the server.
      totalAmount: subtotalAmount,
      note: input.note ?? null,
      orderedAt: now(),
      items,
    });
    // A replay must not be able to read back an order placed with a different body.
    if (order.requestHash !== requestHash) {
      throw new AppError(
        409,
        ERROR_CODES.IDEMPOTENCY_CONFLICT,
        'Idempotency-Key was already used with a different request body',
      );
    }
    return toOrderData(order);
  },

  list: async (userId, { limit, cursor, status, from, to }) => {
    // One extra row tells whether another page exists without a COUNT query.
    const rows = await orders.listByUser({
      userId,
      limit: limit + 1,
      ...(cursor !== undefined ? { cursor: decodeCursor(cursor) } : {}),
      ...(status ? { status } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });
    const page = rows.slice(0, limit);
    const hasMore = rows.length > limit;
    return {
      items: page.map(toOrderData),
      nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null,
      hasMore,
    };
  },

  get: async (userId, orderId) => {
    const order = await orders.findById(orderId);
    if (!order || order.userId !== userId) throw notFound();
    return toOrderData(order);
  },
});
