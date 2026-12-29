import type { AuthClient, FetchLike, FetchResponse } from './auth-client';
import { HTTP_UNAUTHORIZED } from './http-status';
import type { TokenStore } from './token-store';

export interface ApiClientOptions {
  tokenStore: TokenStore;
  authClient: AuthClient;
  baseUrl?: string;
  fetchFn?: FetchLike;
}

export interface ApiClient {
  request: (path: string, init?: RequestInit) => Promise<FetchResponse>;
}

/**
 * Attaches the access token and recovers from expiry transparently. Create the token store with
 * a `leewaySec` so tokens about to expire are refreshed before they're sent, not after a 401.
 */
export const createApiClient = ({
  tokenStore,
  authClient,
  baseUrl = '/api/v1',
  fetchFn = (url, init) => fetch(url, init),
}: ApiClientOptions): ApiClient => {
  // Refresh tokens rotate, so parallel refreshes would trip reuse detection and log the user out.
  let inFlightRefresh: Promise<string | null> | null = null;
  const refreshOnce = (): Promise<string | null> => {
    inFlightRefresh ??= authClient.refresh().finally(() => {
      inFlightRefresh = null;
    });
    return inFlightRefresh;
  };

  const send = (path: string, init: RequestInit, token: string | null) => {
    const headers = new Headers(init.headers);
    if (token !== null) headers.set('Authorization', `Bearer ${token}`);
    return fetchFn(`${baseUrl}${path}`, { ...init, headers, credentials: 'include' });
  };

  const request = async (path: string, init: RequestInit = {}): Promise<FetchResponse> => {
    let token = tokenStore.get();
    let refreshed = false;
    if (token === null) {
      // If the refresh failed for a temporary reason (429, 5xx, offline) the auth client kept the
      // store intact, so a token still inside its lifetime is better than sending none.
      token = (await refreshOnce()) ?? tokenStore.getUnexpired();
      refreshed = true;
    }

    const res = await send(path, init, token);
    // Retry at most once: a second 401 means the user really lacks access, not a stale token.
    if (res.status !== HTTP_UNAUTHORIZED || refreshed) return res;

    const fresh = await refreshOnce();
    return fresh === null ? res : send(path, init, fresh);
  };

  return { request };
};
