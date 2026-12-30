import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import { ERROR_CODES, ORDER_STATUSES } from '../../api/contract';
import { AppError } from '../http/errors';
import { ok } from '../http/response';
import { parseBody, parseQuery, validationError } from '../http/validate';
import type { AuthLocals } from '../middleware/require-auth';
import type { OrderService } from '../services/order-service';

/** Keeps the largest possible total (100 x 999 x this) well below Number.MAX_SAFE_INTEGER. */
export const MAX_UNIT_PRICE = 1_000_000_000;
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Strict objects: a client sending `totalAmount`, `status` or `id` gets a 400, not silent drops.
const createOrderSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code such as JPY'),
  items: z
    .array(
      z.strictObject({
        productId: z.string().min(1).max(64),
        productName: z.string().min(1).max(200),
        unitPrice: z.number().int().min(0).max(MAX_UNIT_PRICE),
        quantity: z.number().int().min(1).max(999),
      }),
    )
    .min(1)
    .max(100),
  note: z.string().max(500).optional(),
});

const isoDate = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

const listQuerySchema = z.object({
  cursor: z
    .string()
    .max(512)
    .regex(/^[A-Za-z0-9_-]+$/, 'is invalid')
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(ORDER_STATUSES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

const notFound = () => new AppError(404, ERROR_CODES.NOT_FOUND, 'Not found');

const callerOf = (locals: unknown): string => (locals as AuthLocals).userId;

/** Someone else's userId gets the same 404 as an unknown one, so ids can't be probed. */
const requireSelf: RequestHandler = (req, res, next) => {
  if (req.params.userId !== callerOf(res.locals)) throw notFound();
  next();
};

const readIdempotencyKey = (req: Request): string => {
  const key = req.get('Idempotency-Key');
  if (!key)
    throw validationError('Idempotency-Key header is required', {
      'Idempotency-Key': ['is required'],
    });
  if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw validationError('Idempotency-Key header is invalid', {
      'Idempotency-Key': [`must be at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`],
    });
  }
  return key;
};

export interface OrderControllerDeps {
  orderService: OrderService;
  authenticate: RequestHandler;
  /** Runs after `authenticate`: 401 for a valid token whose user has been deleted. */
  requireUser: RequestHandler;
  /** Runs after `requireUser`, so it counts per live user rather than per IP. */
  limit: RequestHandler;
}

export const createOrderRouter = ({
  orderService,
  authenticate,
  requireUser,
  limit,
}: OrderControllerDeps): Router => {
  const router = Router();
  const guards = [authenticate, requireUser, limit];

  router.get('/users/:userId/orders', ...guards, requireSelf, async (req, res) => {
    const query = parseQuery(listQuerySchema, req.query);
    res.json(ok(await orderService.list(callerOf(res.locals), query)));
  });

  router.post('/users/:userId/orders', ...guards, requireSelf, async (req, res) => {
    // Header first: without it a retry could never be told apart from a new order.
    const idempotencyKey = readIdempotencyKey(req);
    const input = parseBody(createOrderSchema, req.body);
    const order = await orderService.create(callerOf(res.locals), idempotencyKey, input);
    res.status(201).location(`/api/v1/orders/${order.id}`).json(ok(order));
  });

  router.get('/orders/:orderId', ...guards, async (req: Request<{ orderId: string }>, res) => {
    // The column is a UUID: anything else could never match, and must not reach the database.
    if (!UUID_PATTERN.test(req.params.orderId)) throw notFound();
    res.json(ok(await orderService.get(callerOf(res.locals), req.params.orderId)));
  });

  return router;
};
