/**
 * @jest-environment node
 */
import { loadConfig } from '../../src/server/config';

const VALID = {
  DATABASE_URL: 'postgres://localhost/db',
  JWT_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('applies defaults: 15m/30d tokens, port 3000, 100 auth requests/hour, no proxy', () => {
    expect(loadConfig(VALID)).toEqual({
      databaseUrl: VALID.DATABASE_URL,
      jwtSecret: VALID.JWT_SECRET,
      accessTtlSec: 900,
      refreshTtlSec: 2592000,
      port: 3000,
      authRateLimitPerHour: 100,
      trustProxy: false,
    });
  });

  it.each([
    ['1', 1],
    ['true', true],
    ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
  ])('passes TRUST_PROXY=%s to Express as %p', (raw, expected) => {
    expect(loadConfig({ ...VALID, TRUST_PROXY: raw }).trustProxy).toEqual(expected);
  });

  it('reads overrides from the environment', () => {
    const config = loadConfig({ ...VALID, ACCESS_TOKEN_TTL_SEC: '1800', PORT: '4000' });
    expect(config).toMatchObject({ accessTtlSec: 1800, port: 4000 });
  });

  it('refuses a secret shorter than 32 bytes, naming the variable but not its value', () => {
    const run = () => loadConfig({ ...VALID, JWT_SECRET: 'short-secret' });

    expect(run).toThrow(/JWT_SECRET/);
    expect(run).not.toThrow(/short-secret/);
  });

  it('counts bytes, not characters, for the secret length', () => {
    // 11 three-byte characters = 33 bytes, though only 11 characters long.
    expect(() => loadConfig({ ...VALID, JWT_SECRET: 'あ'.repeat(11) })).not.toThrow();
  });

  it('lists every missing variable at once', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL.*JWT_SECRET|JWT_SECRET.*DATABASE_URL/s);
  });
});
