/**
 * @jest-environment node
 */
import express from 'express';
import request from 'supertest';
import { AppError } from '../../../src/server/http/errors';
import { errorHandler } from '../../../src/server/http/response';

// Real body-parser errors only produce the 4xx shapes (covered in the auth API tests). Errors from
// elsewhere can look similar, so a route that throws arbitrary values pins down where the line is.
const appThrowing = (error: unknown) => {
  const app = express();
  app.get('/boom', () => {
    throw error;
  });
  app.use(errorHandler);
  return app;
};

const bodyParserLike = (overrides: Record<string, unknown>) =>
  Object.assign(new Error('secret internal detail'), {
    type: 'entity.parse.failed',
    status: 400,
    expose: true,
    ...overrides,
  });

describe('errorHandler', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['a plain Error', new Error('secret internal detail')],
    ['a non-Error value', 'secret internal detail'],
    // body-parser leaves expose false for its own failures (e.g. stream.not.readable).
    ['a body error not meant for the client', bodyParserLike({ expose: false })],
    ['an exposed body error with a 5xx status', bodyParserLike({ status: 500 })],
    ['a body error whose status is not a number', bodyParserLike({ status: '400' })],
    ['a body error without a type', bodyParserLike({ type: undefined })],
  ])('answers 500 without leaking details for %s, and logs it', async (_label, error) => {
    const res = await request(appThrowing(error)).get('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
    // Unlike client mistakes, these are server faults someone must be able to find in the logs.
    expect(console.error).toHaveBeenCalledWith(
      '%s',
      expect.stringContaining('unhandled error on GET /boom'),
      error,
    );
  });

  it('treats an exposed 4xx body error as the client’s fault without logging it', async () => {
    const res = await request(appThrowing(bodyParserLike({}))).get('/boom');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(console.error).not.toHaveBeenCalled();
  });

  it('sets Retry-After when an AppError says how long to wait', async () => {
    const res = await request(
      appThrowing(new AppError(429, 'RATE_LIMITED', 'Too many requests', undefined, 120)),
    ).get('/boom');

    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBe('120');
    expect(res.body).toMatchObject({ success: false, error: { code: 'RATE_LIMITED' } });
  });

  it('sends no Retry-After for an AppError without a wait', async () => {
    const res = await request(appThrowing(new AppError(401, 'UNAUTHORIZED', 'No'))).get('/boom');

    expect(res.headers['retry-after']).toBeUndefined();
  });
});
