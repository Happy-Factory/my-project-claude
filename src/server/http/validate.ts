import type { z } from 'zod';
import { ERROR_CODES, type FieldErrors } from '../../api/contract';
import { AppError } from './errors';

export const validationError = (message: string, details: FieldErrors): AppError =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, details);

const parseWith = <S extends z.ZodType>(schema: S, input: unknown, message: string): z.infer<S> => {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const details: FieldErrors = {};
  result.error.issues.forEach((issue) => {
    const field = issue.path.join('.') || '_';
    (details[field] ??= []).push(issue.message);
  });
  throw validationError(message, details);
};

export const parseBody = <S extends z.ZodType>(schema: S, body: unknown): z.infer<S> =>
  parseWith(schema, body ?? {}, 'Request body is invalid');

export const parseQuery = <S extends z.ZodType>(schema: S, query: unknown): z.infer<S> =>
  parseWith(schema, query ?? {}, 'Query parameters are invalid');

export const parseParams = <S extends z.ZodType>(schema: S, params: unknown): z.infer<S> =>
  parseWith(schema, params ?? {}, 'Path parameters are invalid');
