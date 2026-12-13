import { Router, type RequestHandler } from 'express';
import { ERROR_CODES, type MeData } from '../../api/contract';
import { unauthorized } from '../http/errors';
import { ok } from '../http/response';
import type { AuthLocals } from '../middleware/require-auth';
import type { UserRepository } from '../repositories/types';

export interface MeControllerDeps {
  users: UserRepository;
  authenticate: RequestHandler;
}

export const createMeRouter = ({ users, authenticate }: MeControllerDeps): Router => {
  const router = Router();

  router.get('/me', authenticate, async (_req, res) => {
    const { userId } = res.locals as AuthLocals;
    const user = await users.findById(userId);
    // A valid token for a deleted user: the session is meaningless, so treat it as signed out.
    if (!user) throw unauthorized(ERROR_CODES.UNAUTHORIZED, 'User no longer exists');
    const data: MeData = {
      id: user.id,
      email: user.email,
      createdAt: user.createdAt.toISOString(),
    };
    res.json(ok(data));
  });

  return router;
};
