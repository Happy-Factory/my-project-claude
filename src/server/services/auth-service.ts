import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ERROR_CODES } from '../../api/contract';
import { MS_PER_SECOND } from '../../utils/time';
import { AppError, unauthorized } from '../http/errors';
import { logWarn } from '../http/log';
import type {
  NewRefreshToken,
  RefreshTokenRepository,
  UserRepository,
} from '../repositories/types';
import { createLoginThrottle, type LoginThrottle } from './login-throttle';
import type { TokenService } from './token-service';

/**
 * Compared against when the email is unknown, so that path costs as much as a real check.
 * Cost 12 matches the existing hashes in the User table.
 */
// nosemgrep: generic.secrets.security.detected-bcrypt-hash.detected-bcrypt-hash -- dummy hash for timing parity, grants no access
const DUMMY_PASSWORD_HASH = '$2b$12$9nU6cnTqQJq16jgk/2VDy.8/be/4taoCES/4SKIevRUVbw6k1bzWq';

export interface Session {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface AuthServiceDeps {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  tokenService: TokenService;
  refreshTtlSec: number;
  /**
   * How long after rotation a returning token counts as a race between tabs sharing one cookie
   * jar rather than as theft. Long enough for a sibling tab's response to land, short enough that
   * a copied token can't wait it out.
   */
  reuseGraceSec?: number;
  now?: () => number;
  verifyPassword?: (plain: string, hash: string) => Promise<boolean>;
  /** Failed logins per account (email); defaults to 5 per 15 minutes. */
  loginThrottle?: LoginThrottle;
}

export interface AuthService {
  login: (email: string, password: string) => Promise<Session>;
  refresh: (refreshToken: string | undefined) => Promise<Session>;
  logout: (refreshToken: string | undefined) => Promise<void>;
}

const invalidCredentials = () =>
  // One message for both cases, so the response doesn't reveal which emails are registered.
  unauthorized(ERROR_CODES.INVALID_CREDENTIALS, 'Email or password is incorrect');
const invalidRefreshToken = () =>
  unauthorized(ERROR_CODES.INVALID_REFRESH_TOKEN, 'Refresh token is invalid or expired');
// 409, not 401: the session is fine, and the client should retry with the cookie it now holds.
const refreshRace = () =>
  new AppError(409, ERROR_CODES.REFRESH_RACE, 'Refresh token was just rotated by another request');

const loginLocked = (retryAfterSec: number) =>
  new AppError(
    429,
    ERROR_CODES.RATE_LIMITED,
    'Too many failed logins for this account, try again later',
    undefined,
    retryAfterSec,
  );

const DEFAULT_REUSE_GRACE_SEC = 10;
// Enough tries for typos, far too few for guessing.
const DEFAULT_LOGIN_THROTTLE = { maxFailures: 5, windowSec: 15 * 60 };

/** The plaintext goes to the client once; only `row` (with the hash) is ever stored. */
interface IssuedRefreshToken extends Omit<Session, 'accessToken'> {
  row: NewRefreshToken;
}

export const createAuthService = ({
  users,
  refreshTokens,
  tokenService,
  refreshTtlSec,
  reuseGraceSec = DEFAULT_REUSE_GRACE_SEC,
  now = Date.now,
  verifyPassword = (plain, hash) => bcrypt.compare(plain, hash),
  loginThrottle = createLoginThrottle({ ...DEFAULT_LOGIN_THROTTLE, now }),
}: AuthServiceDeps): AuthService => {
  const newRefreshToken = (userId: string, familyId: string): IssuedRefreshToken => {
    const refreshToken = tokenService.generateRefreshToken();
    const refreshExpiresAt = new Date(now() + refreshTtlSec * MS_PER_SECOND);
    const row: NewRefreshToken = {
      userId,
      familyId,
      tokenHash: tokenService.hashRefreshToken(refreshToken),
      expiresAt: refreshExpiresAt,
    };
    return { refreshToken, refreshExpiresAt, row };
  };

  const toSession = async (
    userId: string,
    { refreshToken, refreshExpiresAt }: Omit<Session, 'accessToken'>,
  ): Promise<Session> => ({
    accessToken: await tokenService.issueAccessToken(userId),
    refreshToken,
    refreshExpiresAt,
  });

  const login = async (email: string, password: string): Promise<Session> => {
    // Before the lookup and bcrypt: a locked account must cost nothing and reveal nothing, and
    // unknown emails are locked the same way so a 429 doesn't tell which ones are registered.
    const waitSec = loginThrottle.retryAfterSec(email);
    if (waitSec !== null) throw loginLocked(waitSec);

    const user = await users.findByEmail(email);
    const matches = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !matches) {
      loginThrottle.recordFailure(email);
      throw invalidCredentials();
    }
    loginThrottle.reset(email);
    const next = newRefreshToken(user.id, randomUUID());
    await refreshTokens.create(next.row);
    return toSession(user.id, next);
  };

  const refresh = async (refreshToken: string | undefined): Promise<Session> => {
    if (!refreshToken) throw invalidRefreshToken();
    const record = await refreshTokens.findByHash(tokenService.hashRefreshToken(refreshToken));
    if (!record) throw invalidRefreshToken();

    const at = new Date(now());
    if (record.revokedAt !== null) {
      // A race only if the token was rotated (a live successor exists), not logged out or killed.
      // Nothing is issued for the stale token, so a thief inside the window gains nothing.
      const withinGrace = at.getTime() - record.revokedAt.getTime() < reuseGraceSec * MS_PER_SECOND;
      if (withinGrace && (await refreshTokens.hasActiveToken(record.familyId, at))) {
        throw refreshRace();
      }
      // A rotated-out token coming back means it was copied. We can't tell the thief from the
      // user, so the whole chain dies and both must log in again.
      await refreshTokens.revokeFamily(record.familyId, at);
      logWarn('refresh', `revoked token reused; revoked family for user ${record.userId}`);
      throw invalidRefreshToken();
    }
    if (record.expiresAt.getTime() <= at.getTime()) throw invalidRefreshToken();

    const next = newRefreshToken(record.userId, record.familyId);
    if (!(await refreshTokens.rotate(record.id, at, next.row))) {
      // Another request rotated it between our read and write: the tightest race of all.
      logWarn('refresh', `concurrent refresh with one token for user ${record.userId}`);
      throw refreshRace();
    }
    return toSession(record.userId, next);
  };

  const logout = async (refreshToken: string | undefined): Promise<void> => {
    if (!refreshToken) return;
    const record = await refreshTokens.findByHash(tokenService.hashRefreshToken(refreshToken));
    if (record && record.revokedAt === null) await refreshTokens.revoke(record.id, new Date(now()));
  };

  return { login, refresh, logout };
};
