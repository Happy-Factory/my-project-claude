import { Router, type CookieOptions, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { SessionData } from '../../api/contract';
import { MS_PER_SECOND } from '../../utils/time';
import { AppError } from '../http/errors';
import { ok } from '../http/response';
import { parseBody } from '../http/validate';
import type { AuthService, Session } from '../services/auth-service';

export const REFRESH_COOKIE = 'refresh_token';

// httpOnly keeps it out of reach of XSS; the narrow path means it's only sent to /auth/*.
const COOKIE_BASE: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/api/v1/auth',
};

const loginSchema = z.object({
  // Lowercased so the lookup matches however the user typed it; the DB stores only lowercase
  // (CHECK "User_email_lowercase"), so this is the one form a stored address can have.
  email: z.email().max(254).toLowerCase(),
  // The upper bound stops multi-megabyte passwords from being fed to bcrypt.
  password: z.string().min(1).max(1024),
});

export interface AuthControllerDeps {
  authService: AuthService;
  accessTtlSec: number;
  refreshTtlSec: number;
  /** Separate limiters, so a page that refreshes often doesn't eat into the login budget. */
  limitLogin: RequestHandler;
  limitRefresh: RequestHandler;
}

export const createAuthRouter = ({
  authService,
  accessTtlSec,
  refreshTtlSec,
  limitLogin,
  limitRefresh,
}: AuthControllerDeps): Router => {
  const router = Router();

  const sendSession = (res: Response, session: Session) => {
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...COOKIE_BASE,
      maxAge: refreshTtlSec * MS_PER_SECOND,
    });
    const data: SessionData = {
      accessToken: session.accessToken,
      tokenType: 'Bearer',
      expiresIn: accessTtlSec,
    };
    res.status(200).json(ok(data));
  };

  const clearCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, COOKIE_BASE);

  const readCookie = (cookies: unknown): string | undefined => {
    const value = (cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
    return typeof value === 'string' ? value : undefined;
  };

  router.post('/login', limitLogin, async (req, res) => {
    const { email, password } = parseBody(loginSchema, req.body);
    sendSession(res, await authService.login(email, password));
  });

  router.post('/refresh', limitRefresh, async (req, res) => {
    try {
      sendSession(res, await authService.refresh(readCookie(req.cookies)));
    } catch (error) {
      // Drop the cookie only when the server rejected the session (401): a dead cookie would make
      // the client retry forever. Not on a 409 race (the browser already holds the sibling tab's
      // fresh cookie) nor on a 500 (an outage must not turn into a forced re-login).
      const sessionRejected = error instanceof AppError && error.status === 401;
      if (sessionRejected) clearCookie(res);
      throw error;
    }
  });

  router.post('/logout', async (req, res) => {
    await authService.logout(readCookie(req.cookies));
    clearCookie(res);
    res.status(204).end();
  });

  return router;
};
