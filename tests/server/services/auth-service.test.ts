/**
 * @jest-environment node
 */
import { createAuthService } from '../../../src/server/services/auth-service';
import { createTokenService } from '../../../src/server/services/token-service';
import {
  createFakeRefreshTokenRepository,
  createFakeUserRepository,
  TEST_PASSWORD,
  TEST_USER,
  type FakeRefreshTokenRepository,
} from '../fakes';

const T0 = Date.UTC(2026, 11, 13, 0, 0, 0);
const REFRESH_TTL_SEC = 30 * 24 * 3600;

describe('authService', () => {
  let now: number;
  let refreshTokens: FakeRefreshTokenRepository;
  let verifyPassword: jest.Mock;

  const build = () => {
    const tokenService = createTokenService({
      secret: 'test-secret-that-is-at-least-32-bytes-long!!',
      accessTtlSec: 3600,
      now: () => now,
    });
    return {
      tokenService,
      auth: createAuthService({
        users: createFakeUserRepository([TEST_USER]),
        refreshTokens,
        tokenService,
        refreshTtlSec: REFRESH_TTL_SEC,
        now: () => now,
        verifyPassword,
      }),
    };
  };

  beforeEach(() => {
    now = T0;
    refreshTokens = createFakeRefreshTokenRepository();
    const bcrypt = jest.requireActual('bcryptjs');
    verifyPassword = jest.fn((plain: string, hash: string) => bcrypt.compare(plain, hash));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('login', () => {
    it('issues an access token and stores only the hash of the refresh token', async () => {
      const { auth, tokenService } = build();
      const session = await auth.login(TEST_USER.email, TEST_PASSWORD);

      await expect(tokenService.verifyAccessToken(session.accessToken)).resolves.toEqual({
        userId: TEST_USER.id,
      });
      expect(refreshTokens.rows).toHaveLength(1);
      expect(refreshTokens.rows[0]).toMatchObject({
        userId: TEST_USER.id,
        tokenHash: tokenService.hashRefreshToken(session.refreshToken),
        expiresAt: new Date(T0 + REFRESH_TTL_SEC * 1000),
      });
      expect(JSON.stringify(refreshTokens.rows)).not.toContain(session.refreshToken);
    });

    it('rejects a wrong password with a generic error', async () => {
      await expect(build().auth.login(TEST_USER.email, 'wrong')).rejects.toMatchObject({
        status: 401,
        code: 'INVALID_CREDENTIALS',
      });
      expect(refreshTokens.rows).toHaveLength(0);
    });

    it('rejects an unknown email with the same error, still running a hash comparison', async () => {
      await expect(build().auth.login('nobody@example.com', TEST_PASSWORD)).rejects.toMatchObject({
        status: 401,
        code: 'INVALID_CREDENTIALS',
      });
      // Skipping bcrypt for unknown emails would let response time reveal which emails exist.
      expect(verifyPassword).toHaveBeenCalledTimes(1);
      expect(verifyPassword.mock.calls[0][1]).toMatch(/^\$2b\$12\$/);
    });
  });

  describe('refresh', () => {
    it('rotates: revokes the presented token and issues a new one in the same family', async () => {
      const { auth } = build();
      const first = await auth.login(TEST_USER.email, TEST_PASSWORD);
      const second = await auth.refresh(first.refreshToken);

      expect(second.refreshToken).not.toBe(first.refreshToken);
      expect(refreshTokens.rows).toHaveLength(2);
      expect(refreshTokens.rows[0].revokedAt).toEqual(new Date(T0));
      expect(refreshTokens.rows[1].revokedAt).toBeNull();
      expect(refreshTokens.rows[1].familyId).toBe(refreshTokens.rows[0].familyId);
    });

    it('revokes the whole family when a revoked token is reused', async () => {
      const { auth } = build();
      const first = await auth.login(TEST_USER.email, TEST_PASSWORD);
      const second = await auth.refresh(first.refreshToken);

      await expect(auth.refresh(first.refreshToken)).rejects.toMatchObject({ status: 401 });
      // The legitimate holder of `second` is logged out too: we can't tell who the thief is.
      await expect(auth.refresh(second.refreshToken)).rejects.toMatchObject({ status: 401 });
      expect(refreshTokens.rows.every((row) => row.revokedAt !== null)).toBe(true);
    });

    it('leaves other families (other devices) untouched on reuse', async () => {
      const { auth } = build();
      const deviceA = await auth.login(TEST_USER.email, TEST_PASSWORD);
      const deviceB = await auth.login(TEST_USER.email, TEST_PASSWORD);
      await auth.refresh(deviceA.refreshToken);
      await expect(auth.refresh(deviceA.refreshToken)).rejects.toBeDefined();

      await expect(auth.refresh(deviceB.refreshToken)).resolves.toBeDefined();
    });

    it('rejects an expired refresh token', async () => {
      const { auth } = build();
      const session = await auth.login(TEST_USER.email, TEST_PASSWORD);
      now = T0 + REFRESH_TTL_SEC * 1000;

      await expect(auth.refresh(session.refreshToken)).rejects.toMatchObject({
        status: 401,
        code: 'INVALID_REFRESH_TOKEN',
      });
    });

    it('rejects an unknown or missing token', async () => {
      const { auth } = build();
      await expect(auth.refresh('not-a-real-token')).rejects.toMatchObject({ status: 401 });
      await expect(auth.refresh(undefined)).rejects.toMatchObject({ status: 401 });
    });

    it('treats a lost race on the same token as reuse', async () => {
      const { auth } = build();
      const session = await auth.login(TEST_USER.email, TEST_PASSWORD);
      const results = await Promise.allSettled([
        auth.refresh(session.refreshToken),
        auth.refresh(session.refreshToken),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    });
  });

  describe('logout', () => {
    it('revokes the presented token so it can no longer refresh', async () => {
      const { auth } = build();
      const session = await auth.login(TEST_USER.email, TEST_PASSWORD);
      await auth.logout(session.refreshToken);

      await expect(auth.refresh(session.refreshToken)).rejects.toMatchObject({ status: 401 });
    });

    it('is a no-op for missing or unknown tokens', async () => {
      const { auth } = build();
      await expect(auth.logout(undefined)).resolves.toBeUndefined();
      await expect(auth.logout('unknown')).resolves.toBeUndefined();
    });
  });
});
