import { decodeJwt, isTokenExpired } from '../../../src/services/auth/jwt';
import { createJwt } from './jwt-test-helpers';

const NOW_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const NOW_SEC = NOW_MS / 1000;

const encodeSegment = (text: string): string => Buffer.from(text).toString('base64url');

// Restored in afterEach so a failing assertion can't leak the mock into later tests.
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('decodeJwt', () => {
  it('ペイロードのクレームを取り出す', () => {
    const token = createJwt({ sub: 'user-1', exp: NOW_SEC + 60 });

    expect(decodeJwt(token)).toEqual({ sub: 'user-1', exp: NOW_SEC + 60 });
  });

  it('base64url の文字（- と _）やマルチバイト文字を含むペイロードも読める', () => {
    const token = createJwt({ name: '山田太郎', note: '>>>???' });

    expect(decodeJwt(token)).toEqual({ name: '山田太郎', note: '>>>???' });
  });

  it('パディング（=）付きのペイロードも読める', () => {
    // 10 bytes of JSON, so the base64 form needs "==" padding.
    const payload = Buffer.from(JSON.stringify({ exp: 10 })).toString('base64');
    expect(payload).toMatch(/==$/);

    expect(decodeJwt(`header.${payload}.signature`)).toEqual({ exp: 10 });
  });

  it.each([
    ['区切りが足りない', 'header.payload'],
    ['base64url として不正', 'header.@@@.signature'],
    ['JSON として不正', `header.${encodeSegment('not json')}.sig`],
    ['ペイロードがオブジェクトでない', `header.${encodeSegment('123')}.sig`],
  ])('%s場合は null を返し、原因をログに残す', (_, token) => {
    expect(decodeJwt(token)).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith('%s', expect.stringMatching(/^\S+ decodeJwt: /));
  });

  it.each([
    ['区切りが足りない', 'secret-header.secret-payload'],
    // V8's JSON.parse quotes the offending input in its message for this shape of error.
    ['JSON として不正', `header.${encodeSegment('secret@example.com')}.sig`],
  ])('%s場合も、ログにトークンやペイロードの中身を含めない', (_, token) => {
    decodeJwt(token);

    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls.flat().join(' ')).not.toContain('secret');
  });
});

describe('isTokenExpired', () => {
  it('exp が現在より後なら有効', () => {
    expect(isTokenExpired(createJwt({ exp: NOW_SEC + 60 }), { now: () => NOW_MS })).toBe(false);
  });

  it('exp が現在以前なら期限切れ', () => {
    expect(isTokenExpired(createJwt({ exp: NOW_SEC }), { now: () => NOW_MS })).toBe(true);
  });

  it('leeway の秒数だけ早めに期限切れとみなす', () => {
    const token = createJwt({ exp: NOW_SEC + 30 });

    expect(isTokenExpired(token, { now: () => NOW_MS, leewaySec: 30 })).toBe(true);
    expect(isTokenExpired(token, { now: () => NOW_MS, leewaySec: 29 })).toBe(false);
  });

  it('負の leeway は 0 として扱い、期限切れのトークンを有効にしない', () => {
    const token = createJwt({ exp: NOW_SEC - 100 });

    expect(isTokenExpired(token, { now: () => NOW_MS, leewaySec: -300 })).toBe(true);
  });

  it('exp がない、または数値でないトークンは期限切れとみなす', () => {
    expect(isTokenExpired(createJwt({ sub: 'user-1' }), { now: () => NOW_MS })).toBe(true);
    expect(isTokenExpired(createJwt({ exp: 'tomorrow' }), { now: () => NOW_MS })).toBe(true);
  });

  it('不正なトークンは期限切れとみなす', () => {
    expect(isTokenExpired('broken', { now: () => NOW_MS })).toBe(true);
  });

  it('オプションを省略すると現在時刻を使う', () => {
    const farFuture = Math.floor(Date.now() / 1000) + 3600;

    expect(isTokenExpired(createJwt({ exp: farFuture }))).toBe(false);
  });
});
