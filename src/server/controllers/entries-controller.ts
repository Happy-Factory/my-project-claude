import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ERROR_CODES, type EntryData } from '../../api/contract';
import { unauthorized } from '../http/errors';
import { ok } from '../http/response';
import { parseBody } from '../http/validate';
import type { AuthLocals } from '../middleware/require-auth';
import { EntryOwnerNotFoundError, type EntryRepository } from '../repositories/types';

/** One day: a single entry longer than this is almost certainly a mistyped unit or value. */
export const MAX_ENTRY_DURATION_SEC = 24 * 60 * 60;

const createEntrySchema = z.object({
  project_id: z.uuid(),
  duration: z.number().int().min(1).max(MAX_ENTRY_DURATION_SEC),
});

export interface EntriesControllerDeps {
  entries: EntryRepository;
  authenticate: RequestHandler;
  /** Per-user limit; must run after `authenticate`, which sets the user id it keys on. */
  limitCreate: RequestHandler;
}

export const createEntriesRouter = ({
  entries,
  authenticate,
  limitCreate,
}: EntriesControllerDeps): Router => {
  const router = Router();

  router.post('/entries', authenticate, limitCreate, async (req, res) => {
    const { userId } = res.locals as AuthLocals;
    const body = parseBody(createEntrySchema, req.body);
    // A token stays valid until it expires, so a deleted user can still present one. The insert
    // is the check: a missing owner fails the foreign key, which the repository reports.
    const entry = await entries
      .create({ userId, projectId: body.project_id, duration: body.duration })
      .catch((error: unknown) => {
        if (error instanceof EntryOwnerNotFoundError)
          throw unauthorized(ERROR_CODES.UNAUTHORIZED, 'User no longer exists');
        throw error;
      });
    const data: EntryData = {
      id: entry.id,
      project_id: entry.projectId,
      duration: entry.duration,
    };
    res.status(201).json(ok(data));
  });

  return router;
};
