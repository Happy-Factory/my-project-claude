import { PrismaPg } from '@prisma/adapter-pg';
import { createApp } from './app';
import { loadConfig } from './config';
import { PrismaClient } from './generated/prisma/client';
import { logError, logWarn } from './http/log';
import {
  createPrismaEntryRepository,
  createPrismaProjectRepository,
  createPrismaOrderRepository,
  createPrismaRefreshTokenRepository,
  createPrismaUserRepository,
} from './repositories/prisma-repositories';
import { createAuthService } from './services/auth-service';
import { createOrderService } from './services/order-service';
import { createTokenService } from './services/token-service';

const main = async (): Promise<void> => {
  const config = loadConfig();
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.databaseUrl }),
  });

  const users = createPrismaUserRepository(prisma);
  const tokenService = createTokenService({
    secret: config.jwtSecret,
    accessTtlSec: config.accessTtlSec,
  });
  const authService = createAuthService({
    users,
    refreshTokens: createPrismaRefreshTokenRepository(prisma),
    tokenService,
    refreshTtlSec: config.refreshTtlSec,
  });

  const app = createApp({
    authService,
    tokenService,
    users,
    entries: createPrismaEntryRepository(prisma),
    projects: createPrismaProjectRepository(prisma),
    orderService: createOrderService({ orders: createPrismaOrderRepository(prisma) }),
    accessTtlSec: config.accessTtlSec,
    refreshTtlSec: config.refreshTtlSec,
    rateLimit: { max: config.authRateLimitPerHour, windowSec: 3600 },
    trustProxy: config.trustProxy,
  });
  const server = app.listen(config.port, () => {
    logWarn('main', `API listening on http://localhost:${config.port}`);
  });

  const shutdown = () => {
    server.close(() => {
      prisma.$disconnect().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

main().catch((error: unknown) => {
  logError('main', 'server failed to start', error);
  process.exit(1);
});
