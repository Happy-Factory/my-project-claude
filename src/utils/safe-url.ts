const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * Returns the URL unchanged only when it parses as an absolute http(s) URL, otherwise null.
 * Use it before putting user-supplied URLs into href/src: React does not block
 * `javascript:` or `data:` URLs at runtime. Parsing with URL (rather than a prefix check)
 * normalizes case, leading whitespace and embedded tabs the same way the browser does.
 */
export const toSafeHttpUrl = (raw: string | undefined): string | null => {
  if (!raw) return null;
  try {
    return ALLOWED_PROTOCOLS.has(new URL(raw).protocol) ? raw : null;
  } catch {
    return null;
  }
};
