import type { FetchLike, FetchResponse } from '../../../src/services/auth/auth-client';
import { createJwt } from './jwt-test-helpers';

export const NOW = Date.UTC(2026, 11, 13, 0, 0, 0);
export const tokenValidFor = (seconds: number, sub = 'user-1'): string =>
  createJwt({ sub, exp: NOW / 1000 + seconds });

export const jsonResponse = (status: number, body?: unknown): FetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

export const sessionResponse = (accessToken: string): FetchResponse =>
  jsonResponse(200, {
    success: true,
    data: { accessToken, tokenType: 'Bearer', expiresIn: 86400 },
  });

export const errorResponse = (status: number, code: string): FetchResponse =>
  jsonResponse(status, { success: false, error: { code, message: code } });

export type FetchMock = jest.Mock<ReturnType<FetchLike>, Parameters<FetchLike>>;
export const createFetchMock = (): FetchMock =>
  jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>();
