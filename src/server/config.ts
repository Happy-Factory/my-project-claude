import { z } from 'zod';

const MIN_SECRET_BYTES = 32;

const envSchema = z.object({
  DATABASE_URL: z.string({ error: 'is required' }).min(1, 'is required'),
  // HS256 is only as strong as its key; RFC 7518 §3.2 requires at least 256 bits.
  JWT_SECRET: z
    .string({ error: 'is required' })
    .refine((value) => Buffer.byteLength(value, 'utf8') >= MIN_SECRET_BYTES, {
      message: `must be at least ${MIN_SECRET_BYTES} bytes`,
    }),
  // Short-lived because a JWT can't be revoked before exp; the refresh cookie keeps users signed in.
  ACCESS_TOKEN_TTL_SEC: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  REFRESH_TOKEN_TTL_SEC: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 24 * 3600),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

export interface ServerConfig {
  databaseUrl: string;
  jwtSecret: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  port: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Fails at startup, not on the first request, and never echoes values (they are secrets). */
export const loadConfig = (env: Record<string, string | undefined> = process.env): ServerConfig => {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')} ${issue.message}`)
      .join('; ');
    throw new ConfigError(`Invalid server configuration: ${problems}`);
  }
  const value = result.data;
  return {
    databaseUrl: value.DATABASE_URL,
    jwtSecret: value.JWT_SECRET,
    accessTtlSec: value.ACCESS_TOKEN_TTL_SEC,
    refreshTtlSec: value.REFRESH_TOKEN_TTL_SEC,
    port: value.PORT,
  };
};
