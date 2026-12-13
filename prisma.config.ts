import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not env('DATABASE_URL'): that throws when unset, which would break `prisma generate` in
  // `npm ci` (postinstall) on CI, where there is no database. Migrate commands still fail
  // clearly without it.
  datasource: { url: process.env.DATABASE_URL },
});
