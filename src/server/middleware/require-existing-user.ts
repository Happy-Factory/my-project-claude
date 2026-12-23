import type { RequestHandler } from 'express';
import { ERROR_CODES } from '../../api/contract';
import { unauthorized } from '../http/errors';
import type { UserRepository } from '../repositories/types';
import type { AuthLocals } from './require-auth';

/**
 * Runs after requireAuth. An access token outlives a deleted user until it expires, and such a
 * session is meaningless, so it gets the same 401 as GET /me instead of an empty result.
 */
export const requireExistingUser =
  (users: UserRepository): RequestHandler =>
  async (_req, res, next) => {
    const { userId } = res.locals as AuthLocals;
    if (!(await users.findById(userId))) {
      throw unauthorized(ERROR_CODES.UNAUTHORIZED, 'User no longer exists');
    }
    next();
  };
