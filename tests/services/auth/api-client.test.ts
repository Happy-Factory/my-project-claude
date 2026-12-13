import { createApiClient } from '../../../src/services/auth/api-client';
import type { AuthClient } from '../../../src/services/auth/auth-client';
import { createMemoryStorage } from '../../../src/services/auth/memory-storage';
import { createTokenStore } from '../../../src/services/auth/token-store';
import {
  createFetchMock,
  jsonResponse,
  NOW,
  tokenValidFor,
  type FetchMock,
} from './client-test-helpers';

const authHeaderOf = (fetchFn: FetchMock, call: number): string | null =>
  new Headers(fetchFn.mock.calls[call][1]?.headers).get('Authorization');

describe('apiClient', () => {
  let fetchFn: FetchMock;
  let tokenStore: ReturnType<typeof createTokenStore>;
  let refresh: jest.Mock<Promise<string | null>, []>;

  const build = () => {
    const authClient: AuthClient = {
      login: jest.fn(),
      logout: jest.fn(),
      refresh,
    };
    return createApiClient({ fetchFn, tokenStore, authClient });
  };

  beforeEach(() => {
    fetchFn = createFetchMock();
    tokenStore = createTokenStore({
      storage: createMemoryStorage(),
      now: () => NOW,
      leewaySec: 60,
    });
    refresh = jest.fn();
  });

  it('sends the stored token as a Bearer header, keeping caller headers and cookies', async () => {
    const token = tokenValidFor(3600);
    tokenStore.save(token);
    fetchFn.mockResolvedValue(jsonResponse(200, {}));

    await build().request('/me', { headers: { Accept: 'application/json' } });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('/api/v1/me');
    expect(init?.credentials).toBe('include');
    expect(authHeaderOf(fetchFn, 0)).toBe(`Bearer ${token}`);
    expect(new Headers(init?.headers).get('Accept')).toBe('application/json');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes first when the token expires within the leeway, instead of sending it', async () => {
    tokenStore.save(tokenValidFor(30));
    const fresh = tokenValidFor(3600, 'fresh');
    refresh.mockResolvedValue(fresh);
    fetchFn.mockResolvedValue(jsonResponse(200, {}));

    await build().request('/me');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(authHeaderOf(fetchFn, 0)).toBe(`Bearer ${fresh}`);
  });

  it('falls back to the still-valid token when the early refresh fails for a temporary reason', async () => {
    // A 429 or 5xx from /auth/refresh leaves the store alone, and the token has 30s left.
    const token = tokenValidFor(30);
    tokenStore.save(token);
    refresh.mockResolvedValue(null);
    fetchFn.mockResolvedValue(jsonResponse(200, {}));

    const res = await build().request('/me');

    expect(res.status).toBe(200);
    expect(authHeaderOf(fetchFn, 0)).toBe(`Bearer ${token}`);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('sends without Authorization when the early refresh was rejected (store cleared)', async () => {
    tokenStore.save(tokenValidFor(30));
    // The auth client clears the store when /auth/refresh answers 401.
    refresh.mockImplementation(async () => {
      tokenStore.clear();
      return null;
    });
    fetchFn.mockResolvedValue(jsonResponse(401, {}));

    await build().request('/me');

    expect(authHeaderOf(fetchFn, 0)).toBeNull();
  });

  it('sends without Authorization when there is no token and refresh fails', async () => {
    refresh.mockResolvedValue(null);
    fetchFn.mockResolvedValue(jsonResponse(401, {}));

    const res = await build().request('/me');

    expect(res.status).toBe(401);
    expect(authHeaderOf(fetchFn, 0)).toBeNull();
    // No second refresh: the first one already proved the session is gone.
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('on 401, refreshes once and retries with the new token', async () => {
    tokenStore.save(tokenValidFor(3600, 'stale'));
    const fresh = tokenValidFor(3600, 'fresh');
    refresh.mockResolvedValue(fresh);
    fetchFn
      .mockResolvedValueOnce(jsonResponse(401, {}))
      .mockResolvedValueOnce(jsonResponse(200, {}));

    const res = await build().request('/me');

    expect(res.status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(authHeaderOf(fetchFn, 1)).toBe(`Bearer ${fresh}`);
  });

  it('returns the 401 without retrying when refresh fails', async () => {
    tokenStore.save(tokenValidFor(3600));
    refresh.mockResolvedValue(null);
    fetchFn.mockResolvedValue(jsonResponse(401, {}));

    const res = await build().request('/me');

    expect(res.status).toBe(401);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does not retry a second time if the retried request also gets 401', async () => {
    tokenStore.save(tokenValidFor(3600));
    refresh.mockResolvedValue(tokenValidFor(3600, 'fresh'));
    fetchFn.mockResolvedValue(jsonResponse(401, {}));

    const res = await build().request('/me');

    expect(res.status).toBe(401);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('shares one in-flight refresh between concurrent 401s', async () => {
    tokenStore.save(tokenValidFor(3600, 'stale'));
    let resolveRefresh: (token: string) => void = () => undefined;
    refresh.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    fetchFn.mockImplementation(async (_url, init) =>
      new Headers(init?.headers).get('Authorization')?.includes(tokenValidFor(3600, 'fresh'))
        ? jsonResponse(200, {})
        : jsonResponse(401, {}),
    );

    const client = build();
    const pending = Promise.all([client.request('/a'), client.request('/b'), client.request('/c')]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    resolveRefresh(tokenValidFor(3600, 'fresh'));
    const results = await pending;

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(results.map((res) => res.status)).toEqual([200, 200, 200]);
  });

  it('starts a new refresh after the previous one settled', async () => {
    tokenStore.save(tokenValidFor(3600));
    refresh.mockResolvedValue(null);
    fetchFn.mockResolvedValue(jsonResponse(401, {}));
    const client = build();

    await client.request('/a');
    tokenStore.save(tokenValidFor(3600));
    await client.request('/b');

    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
