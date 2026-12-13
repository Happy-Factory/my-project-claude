import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { createAuthRouter } from './controllers/auth-controller';
import { createMeRouter } from './controllers/me-controller';
import { errorHandler, notFoundHandler } from './http/response';
import { requireAuth } from './middleware/require-auth';
import type { UserRepository } from './repositories/types';
import type { AuthService } from './services/auth-service';
import type { TokenService } from './services/token-service';

export interface AppDeps {
  authService: AuthService;
  tokenService: TokenService;
  users: UserRepository;
  accessTtlSec: number;
  refreshTtlSec: number;
}

/** Builds the app from its dependencies only, so tests run it with fakes and no database. */
export const createApp = ({
  authService,
  tokenService,
  users,
  accessTtlSec,
  refreshTtlSec,
}: AppDeps): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.use('/api/v1/auth', createAuthRouter({ authService, accessTtlSec, refreshTtlSec }));
  // Auth is applied per route, not to all of /api/v1, so unknown paths still return 404.
  app.use('/api/v1', createMeRouter({ users, authenticate: requireAuth(tokenService) }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
