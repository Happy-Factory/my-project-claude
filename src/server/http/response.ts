import type { ErrorRequestHandler, RequestHandler } from 'express';
import {
  ERROR_CODES,
  type ErrorBody,
  type ErrorCode,
  type FieldErrors,
  type SuccessBody,
} from '../../api/contract';
import { AppError } from './errors';
import { logError } from './log';

const API_VERSION = '1.0';

export function ok<T>(data: T): SuccessBody<T> {
  return {
    success: true,
    data,
    timestamp: new Date().toISOString(),
    version: API_VERSION,
  };
}

export const fail = (code: ErrorCode, message: string, details?: FieldErrors): ErrorBody => ({
  success: false,
  error: { code, message, ...(details ? { details } : {}) },
  timestamp: new Date().toISOString(),
});

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json(fail(ERROR_CODES.NOT_FOUND, `No route for ${req.method} ${req.path}`));
};

interface BodyParserError {
  type: string;
  status: number;
}

/**
 * body-parser marks errors caused by the request itself with `expose`; those are the client's
 * fault (bad JSON, too large, unknown encoding) and must not be reported as a 500.
 */
const isBodyParserError = (error: unknown): error is BodyParserError => {
  const candidate = error as { type?: unknown; status?: unknown; expose?: unknown } | null;
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    candidate.expose === true &&
    typeof candidate.type === 'string' &&
    typeof candidate.status === 'number' &&
    candidate.status >= 400 &&
    candidate.status < 500
  );
};

const BODY_ERRORS: Record<string, { code: ErrorCode; message: string }> = {
  'entity.parse.failed': {
    code: ERROR_CODES.INVALID_JSON,
    message: 'Request body is not valid JSON',
  },
  'entity.too.large': { code: ERROR_CODES.PAYLOAD_TOO_LARGE, message: 'Request body is too large' },
};
const UNSUPPORTED_BODY = {
  code: ERROR_CODES.UNSUPPORTED_BODY,
  message: 'Request body could not be read',
};

// Express recognizes error handlers by arity, so the unused `next` must stay.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof AppError) {
    if (error.retryAfterSec !== undefined) res.set('Retry-After', String(error.retryAfterSec));
    res.status(error.status).json(fail(error.code, error.message, error.details));
    return;
  }
  if (isBodyParserError(error)) {
    const { code, message } = BODY_ERRORS[error.type] ?? UNSUPPORTED_BODY;
    res.status(error.status).json(fail(code, message));
    return;
  }
  logError('errorHandler', `unhandled error on ${req.method} ${req.path}`, error);
  res.status(500).json(fail(ERROR_CODES.INTERNAL_ERROR, 'Something went wrong'));
};
