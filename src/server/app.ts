import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { createAuthRouter } from './controllers/auth-controller';
import { createEntriesRouter } from './controllers/entries-controller';
import { createMeRouter } from './controllers/me-controller';
import { errorHandler, notFoundHandler } from './http/response';
import { createRateLimiter } from './middleware/rate-limit';
import { requireAuth } from './middleware/require-auth';
import type { EntryRepository, ProjectRepository, UserRepository } from './repositories/types';
import type { AuthService } from './services/auth-service';
import type { TokenService } from './services/token-service';

export interface AppDeps {
  authService: AuthService;
  tokenService: TokenService;
  users: UserRepository;
  entries: EntryRepository;
  projects: ProjectRepository;
  accessTtlSec: number;
  refreshTtlSec: number;
  /** Per client IP and per route on the public auth endpoints (src/api/CLAUDE.md: 100/hour). */
  rateLimit?: { max: number; windowSec: number };
  /** Per authenticated user on POST /entries, so one account cannot flood the table. */
  entryRateLimit?: { max: number; windowSec: number };
  /** Express `trust proxy`: without it, behind a proxy every client shares the proxy's IP. */
  trustProxy?: boolean | number | string;
}

const DEFAULT_RATE_LIMIT = { max: 100, windowSec: 3600 };
const DEFAULT_ENTRY_RATE_LIMIT = { max: 100, windowSec: 3600 };

/** Builds the app from its dependencies only, so tests run it with fakes and no database. */
export const createApp = ({
  authService,
  tokenService,
  users,
  entries,
  projects,
  accessTtlSec,
  refreshTtlSec,
  rateLimit = DEFAULT_RATE_LIMIT,
  entryRateLimit = DEFAULT_ENTRY_RATE_LIMIT,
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

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
