import {
  ERROR_CODES,
  type ErrorBody,
  type SessionData,
  type SuccessBody,
} from '../../api/contract';
import { HTTP_CONFLICT, HTTP_UNAUTHORIZED } from './http-status';
import type { TokenStore } from './token-store';

/** The subset of fetch we use, so tests can inject a stub without a global fetch. */
export interface FetchResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}
export type FetchLike = (url: string, init?: RequestInit) => Promise<FetchResponse>;

export interface AuthClient {
  login: (email: string, password: string) => Promise<string>;
  /** Resolves to null instead of throwing: callers treat any failure as "signed out". */
  refresh: () => Promise<string | null>;
  logout: () => Promise<void>;
}

export interface AuthClientOptions {
  tokenStore: TokenStore;
  baseUrl?: string;
  fetchFn?: FetchLike;
  /** Injected so tests don't wait on real timers. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Another tab rotated the shared refresh cookie a moment ago (server answers 409). By the time we
 * retry, the browser normally holds that tab's new cookie, so the retry succeeds.
 */
const RACE_RETRIES = 2;
const RACE_RETRY_DELAY_MS = 300;

/** Codes the client raises itself, for failures where the server sent no usable error. */
export const CLIENT_ERROR_CODES = {
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
  MALFORMED_RESPONSE: 'MALFORMED_RESPONSE',
} as const;

export class AuthRequestError extends Error {
  constructor(
    readonly status: number,
    /**
     * One of ERROR_CODES or CLIENT_ERROR_CODES. Typed as string because a newer server may send
     * a code this client doesn't know yet, and it is passed through rather than dropped.
     */
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AuthRequestError';
  }
}

const warn = (fn: string, reason: string): void => {
  // Fixed '%s' format: the reason must not be read as format specifiers.
  console.warn('%s', `${new Date().toISOString()} authClient.${fn}: ${reason}`);
};

/** The contract's shape with every field unverified: the body came over the network. */
type Unverified<T> = { [K in keyof T]?: T[K] extends object ? Unverified<T[K]> : unknown };
type UnverifiedBody = Unverified<SuccessBody<SessionData>> & Unverified<ErrorBody>;

const readJson = async (res: FetchResponse): Promise<UnverifiedBody | undefined> => {
  try {
    // Only the declared type changes here; every field is still checked before it is used.
    return (await res.json()) as UnverifiedBody | undefined;
  } catch {
    // Proxies and gateways answer 502/504 with HTML; that is not worth a second error.
    return undefined;
  }
};

const extractAccessToken = (body: UnverifiedBody | undefined): string | null => {
  const token = body?.data?.accessToken;
  return typeof token === 'string' && token !== '' ? token : null;
};

const toError = (res: FetchResponse, body: UnverifiedBody | undefined): AuthRequestError => {
  const error = body?.error;
  const code = typeof error?.code === 'string' ? error.code : CLIENT_ERROR_CODES.UNKNOWN_ERROR;
  const message = typeof error?.message === 'string' ? error.message : `HTTP ${res.status}`;
  return new AuthRequestError(res.status, code, message);
};

export const createAuthClient = ({
  tokenStore,
  baseUrl = '/api/v1',
  // Wrapped so `fetch` is looked up at call time and keeps `window` as its receiver.
  fetchFn = (url, init) => fetch(url, init),
  sleep = (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
}: AuthClientOptions): AuthClient => {
  // The refresh cookie is scoped to /api/v1/auth, so every call must send credentials.
  const post = (path: string, init: RequestInit = {}) =>
    fetchFn(`${baseUrl}/auth/${path}`, { method: 'POST', credentials: 'include', ...init });

  const login = async (email: string, password: string): Promise<string> => {
    const res = await post('login', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await readJson(res);
    if (!res.ok) throw toError(res, body);

    const token = extractAccessToken(body);
    if (token === null) {
      throw new AuthRequestError(
        res.status,
        CLIENT_ERROR_CODES.MALFORMED_RESPONSE,
        'Login response had no token',
      );
    }
    tokenStore.save(token);
    return token;
  };

  const refresh = async (attempt = 0): Promise<string | null> => {
    let res: FetchResponse;
    try {
      res = await post('refresh');
    } catch (error) {
      // Offline is not the same as signed out: keep the token so a later retry can still use it.
      warn('refresh', `request failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }

    const body = await readJson(res);
    if (res.status === HTTP_CONFLICT && body?.error?.code === ERROR_CODES.REFRESH_RACE) {
      if (attempt >= RACE_RETRIES) {
        // Still a race, not a rejected session: keep the token rather than signing the user out.
        warn('refresh', `gave up after ${attempt + 1} attempts racing another tab`);
        return null;
      }
      await sleep(RACE_RETRY_DELAY_MS);
      return refresh(attempt + 1);
    }

    const token = res.ok ? extractAccessToken(body) : null;
    if (token === null) {
      warn('refresh', `session could not be refreshed (HTTP ${res.status})`);
      // Only 401 means the session is gone. A 429 or an outage is temporary, like being offline:
      // signing the user out for it would turn a brief server problem into a forced re-login.
      if (res.status === HTTP_UNAUTHORIZED) tokenStore.clear();
      return null;
    }
    tokenStore.save(token);
    return token;
  };

  const logout = async (): Promise<void> => {
    try {
      await post('logout');
    } catch (error) {
      warn('logout', `request failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      // Sign out locally no matter what: the user asked to, and the access token is ours to drop.
      tokenStore.clear();
    }
  };

  return { login, refresh: () => refresh(), logout };
};
