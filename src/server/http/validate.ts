import type { z } from 'zod';
import { AppError, type FieldErrors } from './errors';

export const parseBody = <S extends z.ZodType>(schema: S, body: unknown): z.infer<S> => {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;

  const details: FieldErrors = {};
  result.error.issues.forEach((issue) => {
    const field = issue.path.join('.') || '_';
    (details[field] ??= []).push(issue.message);
  });
  throw new AppError(400, 'VALIDATION_ERROR', 'Request body is invalid', details);
};
