import type { z } from 'zod';
import { ERROR_CODES, type FieldErrors } from '../../api/contract';
import { AppError } from './errors';

export const parseBody = <S extends z.ZodType>(schema: S, body: unknown): z.infer<S> => {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;

  const details: FieldErrors = {};
  result.error.issues.forEach((issue) => {
    const field = issue.path.join('.') || '_';
    (details[field] ??= []).push(issue.message);
  });
  throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Request body is invalid', details);
};
