import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { unauthorized } from '../http/errors';
import { logWarn } from '../http/log';
import type { RefreshTokenRepository, UserRepository } from '../repositories/types';
import type { TokenService } from './token-service';

/**
 * Compared against when the email is unknown, so that path costs as much as a real check.
 * Cost 12 matches the existing hashes in the User table.
 */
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
  now?: () => number;
  verifyPassword?: (plain: string, hash: string) => Promise<boolean>;
}

export interface AuthService {
  login: (email: string, password: string) => Promise<Session>;
  refresh: (refreshToken: string | undefined) => Promise<Session>;
  logout: (refreshToken: string | undefined) => Promise<void>;
}

const invalidCredentials = () =>
  // One message for both cases, so the response doesn't reveal which emails are registered.
  unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect');
const invalidRefreshToken = () =>
  unauthorized('INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');

export const createAuthService = ({
  users,
  refreshTokens,
  tokenService,
  refreshTtlSec,
  now = Date.now,
  verifyPassword = (plain, hash) => bcrypt.compare(plain, hash),
}: AuthServiceDeps): AuthService => {
  const issueSession = async (userId: string, familyId: string): Promise<Session> => {
    const refreshToken = tokenService.generateRefreshToken();
    const refreshExpiresAt = new Date(now() + refreshTtlSec * 1000);
    await refreshTokens.create({
      userId,
      familyId,
      tokenHash: tokenService.hashRefreshToken(refreshToken),
      expiresAt: refreshExpiresAt,
    });
    const accessToken = await tokenService.issueAccessToken(userId);
    return { accessToken, refreshToken, refreshExpiresAt };
  };

  const login = async (email: string, password: string): Promise<Session> => {
    const user = await users.findByEmail(email);
    const matches = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !matches) throw invalidCredentials();
    return issueSession(user.id, randomUUID());
  };

  const refresh = async (refreshToken: string | undefined): Promise<Session> => {
    if (!refreshToken) throw invalidRefreshToken();
    const record = await refreshTokens.findByHash(tokenService.hashRefreshToken(refreshToken));
    if (!record) throw invalidRefreshToken();

    const at = new Date(now());
    if (record.revokedAt !== null) {
      // A rotated-out token coming back means it was copied. We can't tell the thief from the
      // user, so the whole chain dies and both must log in again.
      await refreshTokens.revokeFamily(record.familyId, at);
      logWarn('refresh', `revoked token reused; revoked family for user ${record.userId}`);
      throw invalidRefreshToken();
    }
    if (record.expiresAt.getTime() <= at.getTime()) throw invalidRefreshToken();

    if (!(await refreshTokens.revoke(record.id, at))) {
      // Another request revoked it between our read and write: same signal as reuse.
      await refreshTokens.revokeFamily(record.familyId, at);
      logWarn('refresh', `concurrent refresh with one token; revoked family for ${record.userId}`);
      throw invalidRefreshToken();
    }
    return issueSession(record.userId, record.familyId);
  };

  const logout = async (refreshToken: string | undefined): Promise<void> => {
    if (!refreshToken) return;
    const record = await refreshTokens.findByHash(tokenService.hashRefreshToken(refreshToken));
    if (record && record.revokedAt === null) await refreshTokens.revoke(record.id, new Date(now()));
  };

  return { login, refresh, logout };
};
