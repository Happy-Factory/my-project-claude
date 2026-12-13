import type { RequestHandler } from 'express';
import { ERROR_CODES } from '../../api/contract';
import { unauthorized } from '../http/errors';
import type { TokenService } from '../services/token-service';

/** res.locals avoids augmenting Express's global Request type for one field. */
export interface AuthLocals {
  userId: string;
}

const BEARER_PATTERN = /^Bearer ([^\s]+)$/i;

export const requireAuth =
  (tokenService: TokenService): RequestHandler =>
  async (req, res, next) => {
    const match = BEARER_PATTERN.exec(req.headers.authorization ?? '');
    if (!match)
      throw unauthorized(ERROR_CODES.UNAUTHORIZED, 'Authorization: Bearer <token> is required');

    const { userId } = await tokenService.verifyAccessToken(match[1]);
    (res.locals as AuthLocals).userId = userId;
    next();
  };
