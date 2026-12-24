/**
 * The HTTP contract shared by the server (src/server) and the browser client (src/services).
 * Types and constants only: no Express or Node imports, so the Vite bundle can include it.
 * Shapes follow src/api/CLAUDE.md.
 */

/** Every error code the server can put in `error.code`. Clients branch on these, so never rename. */
export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_JSON: 'INVALID_JSON',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_BODY: 'UNSUPPORTED_BODY',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  INVALID_TOKEN: 'INVALID_TOKEN',
  UNAUTHORIZED: 'UNAUTHORIZED',
  REFRESH_RACE: 'REFRESH_RACE',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export type FieldErrors = Record<string, string[]>;

export interface SuccessBody<T> {
  success: true;
  data: T;
  timestamp: string;
  version: string;
}

export interface ErrorBody {
  success: false;
  error: { code: ErrorCode; message: string; details?: FieldErrors };
  timestamp: string;
}

/** `data` of POST /auth/login and /auth/refresh. The refresh token travels only in the cookie. */
export interface SessionData {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

/** `data` of GET /me. */
export interface MeData {
  id: string;
  email: string;
  createdAt: string;
}

/** `data` of POST /entries (201). `duration` is in seconds. */
export interface EntryData {
  id: string;
  project_id: string;
  duration: number;
}
