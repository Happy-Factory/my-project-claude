import { format } from 'node:util';
import { AuthRequestError, createAuthClient } from '../../../src/services/auth/auth-client';
import { createMemoryStorage } from '../../../src/services/auth/memory-storage';
import { createTokenStore } from '../../../src/services/auth/token-store';
import {
  createFetchMock,
  errorResponse,
  jsonResponse,
  NOW,
  sessionResponse,
  tokenValidFor,
  type FetchMock,
} from './client-test-helpers';

describe('authClient', () => {
  let fetchFn: FetchMock;
  let tokenStore: ReturnType<typeof createTokenStore>;
  let sleep: jest.Mock<Promise<void>, [number]>;

  const build = () => createAuthClient({ fetchFn, tokenStore, sleep });

  beforeEach(() => {
    fetchFn = createFetchMock();
    sleep = jest.fn<Promise<void>, [number]>(async () => undefined);
    tokenStore = createTokenStore({ storage: createMemoryStorage(), now: () => NOW });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('login', () => {
    it('posts credentials with cookies enabled and stores the access token', async () => {
      const token = tokenValidFor(3600);
      fetchFn.mockResolvedValue(sessionResponse(token));

      await expect(build().login('a@example.com', 'pw')).resolves.toBe(token);
      expect(tokenStore.get()).toBe(token);
      expect(fetchFn).toHaveBeenCalledWith('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@example.com', password: 'pw' }),
      });
    });

    it('throws an AuthRequestError carrying the server error code', async () => {
      fetchFn.mockResolvedValue(errorResponse(401, 'INVALID_CREDENTIALS'));

      const error = await build()
        .login('a@example.com', 'bad')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AuthRequestError);
      expect(error).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
      expect(tokenStore.get()).toBeNull();
    });

    it('reports a non-JSON error body as UNKNOWN_ERROR', async () => {
      fetchFn.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      });

      await expect(build().login('a@example.com', 'pw')).rejects.toMatchObject({
        status: 502,
        code: 'UNKNOWN_ERROR',
      });
    });

    it('rejects a 200 response without an access token', async () => {
      fetchFn.mockResolvedValue(jsonResponse(200, { success: true, data: {} }));
      await expect(build().login('a@example.com', 'pw')).rejects.toMatchObject({
        code: 'MALFORMED_RESPONSE',
      });
    });
  });

  describe('refresh', () => {
    it('stores and returns the new access token', async () => {
      const token = tokenValidFor(3600);
      fetchFn.mockResolvedValue(sessionResponse(token));

      await expect(build().refresh()).resolves.toBe(token);
      expect(tokenStore.get()).toBe(token);
      expect(fetchFn).toHaveBeenCalledWith('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
    });

    it('clears the stored token and returns null when the server rejects the cookie', async () => {
      tokenStore.save(tokenValidFor(3600));
      fetchFn.mockResolvedValue(errorResponse(401, 'INVALID_REFRESH_TOKEN'));

      await expect(build().refresh()).resolves.toBeNull();
      expect(tokenStore.get()).toBeNull();
    });

    it.each([
      ['rate-limited', errorResponse(429, 'RATE_LIMITED')],
      ['a server error', errorResponse(500, 'INTERNAL_ERROR')],
      ['a gateway error', errorResponse(502, 'UNKNOWN_ERROR')],
      ['a 200 without a token', jsonResponse(200, { success: true, data: {} })],
    ])('returns null but keeps the token when %s', async (_label, response) => {
      // Only a 401 means the session is gone; anything else is the server's problem, not ours.
      const token = tokenValidFor(3600);
      tokenStore.save(token);
      fetchFn.mockResolvedValue(response);

      await expect(build().refresh()).resolves.toBeNull();
      expect(tokenStore.get()).toBe(token);
      expect(console.warn).toHaveBeenCalledWith(
        '%s',
        expect.stringMatching(/^\S+ authClient\.refresh: /),
      );
    });

    it('retries after a REFRESH_RACE, by when the other tab has stored the rotated cookie', async () => {
      const token = tokenValidFor(3600);
      fetchFn
        .mockResolvedValueOnce(errorResponse(409, 'REFRESH_RACE'))
        .mockResolvedValueOnce(sessionResponse(token));

      await expect(build().refresh()).resolves.toBe(token);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
      expect(tokenStore.get()).toBe(token);
    });

    it('gives up after repeated races without signing the user out', async () => {
      const token = tokenValidFor(3600);
      tokenStore.save(token);
      fetchFn.mockResolvedValue(errorResponse(409, 'REFRESH_RACE'));

      await expect(build().refresh()).resolves.toBeNull();
      expect(fetchFn).toHaveBeenCalledTimes(3);
      // A race is not a rejected session: the cookie in the jar is still good.
      expect(tokenStore.get()).toBe(token);
    });

    it('returns null and logs on network errors, keeping the current token', async () => {
      const token = tokenValidFor(3600);
      tokenStore.save(token);
      fetchFn.mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(build().refresh()).resolves.toBeNull();
      expect(tokenStore.get()).toBe(token);
      expect(console.warn).toHaveBeenCalledWith(
        '%s',
        expect.stringMatching(/^\S+ authClient\.refresh: /),
      );
    });

    it('logs an error message containing format specifiers literally', async () => {
      fetchFn.mockRejectedValue(new TypeError('boom %s%o'));

      await expect(build().refresh()).resolves.toBeNull();
      const line = format(...(console.warn as jest.Mock).mock.calls[0]);
      expect(line).toContain('authClient.refresh: request failed: boom %s%o');
    });
  });

  describe('logout', () => {
    it('clears the token even when the request fails', async () => {
      tokenStore.save(tokenValidFor(3600));
      fetchFn.mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(build().logout()).resolves.toBeUndefined();
      expect(tokenStore.get()).toBeNull();
      expect(fetchFn).toHaveBeenCalledWith('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    });
  });
});
