/**
 * @jest-environment node
 */
import { SignJWT } from 'jose';
import { createTokenService } from '../../../src/server/services/token-service';
import { AppError } from '../../../src/server/http/errors';

const SECRET = 'test-secret-that-is-at-least-32-bytes-long!!';
const T0 = Date.UTC(2026, 11, 13, 0, 0, 0);

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('tokenService', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  const build = (now = () => T0) => createTokenService({ secret: SECRET, accessTtlSec: 3600, now });

  it('round-trips an access token to the user id', async () => {
    const service = build();
    const token = await service.issueAccessToken('user-1');

    await expect(service.verifyAccessToken(token)).resolves.toEqual({ userId: 'user-1' });
  });

  it('sets sub, iat, exp and a unique jti', async () => {
    const service = build();
    const [a, b] = await Promise.all([
      service.issueAccessToken('user-1'),
      service.issueAccessToken('user-1'),
    ]);
    const payload = JSON.parse(Buffer.from(a.split('.')[1], 'base64url').toString());

    expect(payload).toMatchObject({ sub: 'user-1', iat: T0 / 1000, exp: T0 / 1000 + 3600 });
    expect(typeof payload.jti).toBe('string');
    expect(a).not.toBe(b);
  });

  it('rejects an expired token', async () => {
    const token = await build().issueAccessToken('user-1');
    const later = build(() => T0 + 3601 * 1000);

    await expect(later.verifyAccessToken(token)).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_TOKEN',
    });
  });

  it('rejects a token signed with another secret', async () => {
    const other = createTokenService({
      secret: 'another-secret-that-is-at-least-32-bytes!!',
      accessTtlSec: 3600,
      now: () => T0,
    });
    const token = await other.issueAccessToken('user-1');

    await expect(build().verifyAccessToken(token)).rejects.toBeInstanceOf(AppError);
  });

  it('rejects a tampered payload', async () => {
    const [header, , signature] = (await build().issueAccessToken('user-1')).split('.');
    const forged = `${header}.${b64({ sub: 'admin', exp: T0 / 1000 + 3600 })}.${signature}`;

    await expect(build().verifyAccessToken(forged)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects alg=none tokens', async () => {
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
      sub: 'user-1',
      exp: T0 / 1000 + 3600,
    })}.`;

    await expect(build().verifyAccessToken(unsigned)).rejects.toMatchObject({ status: 401 });
  });

  it.each([
    ['no sub', {}],
    ['an empty sub', { sub: '' }],
    ['a non-string sub', { sub: 42 }],
  ])('rejects a correctly signed token with %s', async (_label, claims) => {
    // A valid signature alone must not authenticate: without a subject there is no user.
    const token = await new SignJWT(claims as Record<string, unknown>)
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setExpirationTime(T0 / 1000 + 3600)
      .sign(new TextEncoder().encode(SECRET));

    await expect(build().verifyAccessToken(token)).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_TOKEN',
    });
  });

  it('never logs the token when verification fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(build().verifyAccessToken('garbage.token.value')).rejects.toBeDefined();

    expect(JSON.stringify(warn.mock.calls)).not.toContain('garbage.token.value');
  });

  it('generates distinct 256-bit refresh tokens and hashes them to sha256 hex', () => {
    const service = build();
    const a = service.generateRefreshToken();
    const b = service.generateRefreshToken();

    expect(a).not.toBe(b);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
    expect(service.hashRefreshToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(service.hashRefreshToken(a)).toBe(service.hashRefreshToken(a));
  });
});
