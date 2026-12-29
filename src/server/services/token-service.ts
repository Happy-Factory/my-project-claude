import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { ERROR_CODES } from '../../api/contract';
import { MS_PER_SECOND } from '../../utils/time';
import { AppError, unauthorized } from '../http/errors';
import { logWarn } from '../http/log';

export interface TokenServiceOptions {
  secret: string;
  accessTtlSec: number;
  /** Injected so tests can control expiry without fake timers. */
  now?: () => number;
}

export interface AccessClaims {
  userId: string;
}

export interface TokenService {
  issueAccessToken: (userId: string) => Promise<string>;
  verifyAccessToken: (token: string) => Promise<AccessClaims>;
  generateRefreshToken: () => string;
  hashRefreshToken: (token: string) => string;
}

const ALGORITHM = 'HS256';

export const createTokenService = ({
  secret,
  accessTtlSec,
  now = Date.now,
}: TokenServiceOptions): TokenService => {
  const key = new TextEncoder().encode(secret);

  const issueAccessToken = (userId: string): Promise<string> => {
    const iat = Math.floor(now() / MS_PER_SECOND);
    return (
      new SignJWT({})
        .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
        .setSubject(userId)
        .setIssuedAt(iat)
        .setExpirationTime(iat + accessTtlSec)
        // jti makes every token unique, so a future denylist can target a single token.
        .setJti(randomUUID())
        .sign(key)
    );
  };

  const verifyAccessToken = async (token: string): Promise<AccessClaims> => {
    try {
      // Pinning the algorithm blocks alg=none and algorithm-confusion attacks.
      const { payload } = await jwtVerify(token, key, {
        algorithms: [ALGORITHM],
        currentDate: new Date(now()),
      });
      if (typeof payload.sub !== 'string' || payload.sub === '') {
        throw unauthorized(ERROR_CODES.INVALID_TOKEN, 'Access token is invalid or expired');
      }
      return { userId: payload.sub };
    } catch (error) {
      if (error instanceof AppError) throw error;
      // Only jose's error code: the token is a credential and must not reach the logs.
      const reason = (error as { code?: string }).code ?? (error as Error).name;
      logWarn('verifyAccessToken', `rejected access token (${reason})`);
      throw unauthorized(ERROR_CODES.INVALID_TOKEN, 'Access token is invalid or expired');
    }
  };

  // 256 bits of randomness is unguessable, so a fast sha256 (not bcrypt) is enough to store it.
  const generateRefreshToken = (): string => randomBytes(32).toString('base64url');
  const hashRefreshToken = (token: string): string =>
    createHash('sha256').update(token).digest('hex');

  return { issueAccessToken, verifyAccessToken, generateRefreshToken, hashRefreshToken };
};
