/**
 * A real Prisma client for tests that need Postgres (row locks, rollbacks, constraints), which the
 * mocked-Prisma tests cannot prove. Import this instead of the generated client: the jest.mock
 * calls below only take effect for modules loaded after them.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/server/generated/prisma/client';

// The generated client.ts sets a `__dirname` shim from `import.meta.url`, which babel-jest cannot
// compile to CommonJS. With a driver adapter that path is never read, so this exposes the very
// class client.ts exports, built from the same generated config, without touching any config.
jest.mock('../../src/server/generated/prisma/client', () => {
  const generated = jest.requireActual('../../src/server/generated/prisma/internal/class');
  return { PrismaClient: generated.getPrismaClientClass() };
});
// The generated config import()s the query compiler as .mjs, which Jest only loads under
// --experimental-vm-modules. Prisma ships byte-equivalent CommonJS builds next to them.
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
);
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
);

/** CI has no database, so DB suites skip themselves there instead of failing. */
export const describeDb = process.env.DATABASE_URL ? describe : describe.skip;

export const createTestPrisma = (): PrismaClient =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

export type { PrismaClient };
