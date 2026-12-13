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
  AUTH_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(100),
  // Hop count ("1"), true, or a list of trusted subnets, as Express's `trust proxy` accepts.
  TRUST_PROXY: z.string().optional(),
});

const parseTrustProxy = (raw: string | undefined): boolean | number | string => {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
};

export interface ServerConfig {
  databaseUrl: string;
  jwtSecret: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  port: number;
  authRateLimitPerHour: number;
  trustProxy: boolean | number | string;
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
    authRateLimitPerHour: value.AUTH_RATE_LIMIT_PER_HOUR,
    trustProxy: parseTrustProxy(value.TRUST_PROXY),
  };
};
