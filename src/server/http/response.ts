import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, type FieldErrors } from './errors';
import { logError } from './log';

const API_VERSION = '1.0';

export function ok<T>(data: T) {
  return {
    success: true as const,
    data,
    timestamp: new Date().toISOString(),
    version: API_VERSION,
  };
}

export const fail = (code: string, message: string, details?: FieldErrors) => ({
  success: false as const,
  error: { code, message, ...(details ? { details } : {}) },
  timestamp: new Date().toISOString(),
});

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json(fail('NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

/** Shape of the error body-parser raises for unparsable JSON. */
const isJsonParseError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { type?: unknown }).type === 'entity.parse.failed';

// Express recognizes error handlers by arity, so the unused `next` must stay.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof AppError) {
    res.status(error.status).json(fail(error.code, error.message, error.details));
    return;
  }
  if (isJsonParseError(error)) {
    res.status(400).json(fail('INVALID_JSON', 'Request body is not valid JSON'));
    return;
  }
  logError('errorHandler', `unhandled error on ${req.method} ${req.path}`, error);
  res.status(500).json(fail('INTERNAL_ERROR', 'Something went wrong'));
};
