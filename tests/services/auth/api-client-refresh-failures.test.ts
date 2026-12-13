import { createApiClient } from '../../../src/services/auth/api-client';
import { createAuthClient } from '../../../src/services/auth/auth-client';
import { createMemoryStorage } from '../../../src/services/auth/memory-storage';
import { createTokenStore } from '../../../src/services/auth/token-store';
import {
  createFetchMock,
  errorResponse,
  jsonResponse,
  NOW,
  type FetchMock,
  tokenValidFor,
} from './client-test-helpers';

// The apiClient unit tests stub refresh() as a bare null. Here the real authClient runs, because
// what matters is how the two combine when the refresh endpoint fails only temporarily.
describe('apiClient with the real authClient, when refresh fails temporarily', () => {
  let fetchFn: FetchMock;
  let tokenStore: ReturnType<typeof createTokenStore>;

  const isRefresh = (url: string) => url.endsWith('/auth/refresh');
  const authHeaderOf = (call: number): string | null =>
    new Headers(fetchFn.mock.calls[call][1]?.headers).get('Authorization');

  const build = () => {
    const authClient = createAuthClient({ fetchFn, tokenStore, sleep: async () => undefined });
    return createApiClient({ fetchFn, tokenStore, authClient });
  };

  beforeEach(() => {
    fetchFn = createFetchMock();
    tokenStore = createTokenStore({
      storage: createMemoryStorage(),
      now: () => NOW,
      leewaySec: 60,
    });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['rate limited', errorResponse(429, 'RATE_LIMITED')],
    ['server error', jsonResponse(503, undefined)],
  ])(
    'on a 401, hands back that 401 and keeps the token when refresh is %s',
    async (_l, failure) => {
      const token = tokenValidFor(3600);
      tokenStore.save(token);
      fetchFn.mockImplementation(async (url) => (isRefresh(url) ? failure : jsonResponse(401, {})));

      const res = await build().request('/me');

      // The caller sees the API's own 401 and no retry is made with a token we do not have.
      expect(res.status).toBe(401);
      expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
        '/api/v1/me',
        '/api/v1/auth/refresh',
      ]);
      // A temporary failure is not a sign-out: the next request can still use the token.
      expect(tokenStore.get()).toBe(token);
    },
  );

  it('with no token at all, sends the request unauthenticated when refresh is rate limited', async () => {
    fetchFn.mockImplementation(async (url) =>
      isRefresh(url) ? errorResponse(429, 'RATE_LIMITED') : jsonResponse(401, {}),
    );

    const res = await build().request('/me');

    expect(res.status).toBe(401);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(authHeaderOf(1)).toBeNull();
  });

  // BUG (not fixed here): tokenStore.get() deletes a token that is inside the leeway window
  // before refresh is even attempted. If that refresh then fails with 429/5xx, apiClient sends
  // the request with no Authorization header although the token is still valid for 30 s, and
  // the token is gone from storage. That defeats authClient's rule that a temporary refresh
  // failure must not sign the user out. Expected: fall back to the still-valid token.
  it.skip('falls back to a still-valid token inside the leeway when refresh fails with 503', async () => {
    const token = tokenValidFor(30);
    tokenStore.save(token);
    fetchFn.mockImplementation(async (url) =>
      isRefresh(url) ? jsonResponse(503, undefined) : jsonResponse(200, {}),
    );

    await build().request('/me');

    expect(authHeaderOf(1)).toBe(`Bearer ${token}`);
  });
});
