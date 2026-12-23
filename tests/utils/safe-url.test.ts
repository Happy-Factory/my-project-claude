import { toSafeHttpUrl } from '../../src/utils/safe-url';

describe('toSafeHttpUrl', () => {
  it.each(['https://example.com/taro', 'http://example.com/', 'HTTPS://EXAMPLE.COM/a?b=1#c'])(
    'http / https の URL はそのまま返す: %s',
    (url) => {
      expect(toSafeHttpUrl(url)).toBe(url);
    },
  );

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
  ])('危険なスキームは null を返す: %s', (url) => {
    expect(toSafeHttpUrl(url)).toBeNull();
  });

  it.each(['', 'not a url', '/relative/path', '//evil.example.com'])(
    '絶対 URL として解釈できない値は null を返す: %s',
    (url) => {
      expect(toSafeHttpUrl(url)).toBeNull();
    },
  );

  it('undefined は null を返す', () => {
    expect(toSafeHttpUrl(undefined)).toBeNull();
  });
});
