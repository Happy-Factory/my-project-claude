import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { createAuthRouter } from './controllers/auth-controller';
import { createEntriesRouter } from './controllers/entries-controller';
import { createMeRouter } from './controllers/me-controller';
import { createOrderRouter } from './controllers/order-controller';
import { createProjectsRouter } from './controllers/projects-controller';
import { errorHandler, notFoundHandler } from './http/response';
import { createRateLimiter } from './middleware/rate-limit';
import { requireAuth, type AuthLocals } from './middleware/require-auth';
import { requireExistingUser } from './middleware/require-existing-user';
import type { EntryRepository, ProjectRepository, UserRepository } from './repositories/types';
import type { AuthService } from './services/auth-service';
import type { OrderService } from './services/order-service';
import type { TokenService } from './services/token-service';

export interface AppDeps {
  authService: AuthService;
  tokenService: TokenService;
  users: UserRepository;
  entries: EntryRepository;
  projects: ProjectRepository;
  orderService: OrderService;
  accessTtlSec: number;
  refreshTtlSec: number;
  /** Per client IP and per route on the public auth endpoints (src/api/CLAUDE.md: 100/hour). */
  rateLimit?: { max: number; windowSec: number };
  /** Per authenticated user on POST /entries (src/api/CLAUDE.md: 1000/hour). */
  entryRateLimit?: { max: number; windowSec: number };
  /** Per authenticated user on the order endpoints (src/api/CLAUDE.md: 1000/hour). */
  orderRateLimit?: { max: number; windowSec: number };
  /** Express `trust proxy`: without it, behind a proxy every client shares the proxy's IP. */
  trustProxy?: boolean | number | string;
}

const DEFAULT_RATE_LIMIT = { max: 100, windowSec: 3600 };
const DEFAULT_ENTRY_RATE_LIMIT = { max: 1000, windowSec: 3600 };
const DEFAULT_ORDER_RATE_LIMIT = { max: 1000, windowSec: 3600 };

/** Builds the app from its dependencies only, so tests run it with fakes and no database. */
export const createApp = ({
  authService,
  tokenService,
  users,
  entries,
  projects,
  orderService,
  accessTtlSec,
  refreshTtlSec,
  rateLimit = DEFAULT_RATE_LIMIT,
  entryRateLimit = DEFAULT_ENTRY_RATE_LIMIT,
  orderRateLimit = DEFAULT_ORDER_RATE_LIMIT,
  trustProxy = false,
}: AppDeps): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.use(
    '/api/v1/auth',
    createAuthRouter({
      authService,
      accessTtlSec,
      refreshTtlSec,
      limitLogin: createRateLimiter(rateLimit),
      limitRefresh: createRateLimiter(rateLimit),
    }),
  );
  // Auth is applied per route, not to all of /api/v1, so unknown paths still return 404.
  app.use('/api/v1', createMeRouter({ users, authenticate: requireAuth(tokenService) }));
  app.use(
    '/api/v1',
    createEntriesRouter({
      entries,
      projects,
      authenticate: requireAuth(tokenService),
      limitCreate: createRateLimiter({
        ...entryRateLimit,
        // Set by `authenticate` just before this runs; falls back to IP for safety.
        keyOf: (req) => String(req.res?.locals.userId ?? req.ip),
      }),
    }),
  );
  app.use('/api/v1', createProjectsRouter({ projects, authenticate: requireAuth(tokenService) }));
  app.use(
    '/api/v1',
    createOrderRouter({
      orderService,
      authenticate: requireAuth(tokenService),
      requireUser: requireExistingUser(users),
      // Runs after authenticate, so the bucket is the user, not the (possibly shared) IP.
      limit: createRateLimiter({
        ...orderRateLimit,
        keyOf: (req) => (req.res?.locals as AuthLocals).userId,
      }),
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
