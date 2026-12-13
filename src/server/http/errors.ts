export type FieldErrors = Record<string, string[]>;

/**
 * Errors meant to reach the client. Anything else is treated as a bug and becomes a 500, so
 * internal messages (SQL, stack traces) never leak into responses.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: FieldErrors,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const unauthorized = (code: string, message: string): AppError =>
  new AppError(401, code, message);
