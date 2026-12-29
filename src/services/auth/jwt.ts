import { MS_PER_SECOND } from '../../utils/time';

export type JwtPayload = Record<string, unknown> & { exp?: unknown };

export interface ExpiryOptions {
  /** Injected so tests and callers with a server-synced clock control "now". */
  now?: () => number;
  /** Treat the token as expired this many seconds early to absorb client/server clock skew. */
  leewaySec?: number;
}

// RFC 7515 forbids padding, but some issuers emit it anyway; rejecting it would log users out.
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+={0,2}$/;

/** header.payload.signature */
const JWT_SEGMENT_COUNT = 3;
/** Base64 encodes in 4-character blocks; atob needs the input padded to a whole block. */
const BASE64_BLOCK_SIZE = 4;

const warn = (fn: string, reason: string): void => {
  // The token itself is a credential, so only the reason is logged.
  // Fixed '%s' format: the reason must not be read as format specifiers.
  console.warn('%s', `${new Date().toISOString()} ${fn}: ${reason}`);
};

const decodeBase64Url = (segment: string): string => {
  const base64 = segment.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(
    base64.length + ((BASE64_BLOCK_SIZE - (base64.length % BASE64_BLOCK_SIZE)) % BASE64_BLOCK_SIZE),
    '=',
  );
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  // atob yields one char per byte; JWT payloads are UTF-8, so multibyte names need decoding.
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
};

/**
 * Reads the payload without verifying the signature: the client holds no key, so the server
 * stays the authority. Use the result for UI decisions only, never for access control.
 *
 * Returns null instead of throwing so a corrupted stored token logs the user out rather than
 * crashing the app.
 */
export const decodeJwt = (token: string): JwtPayload | null => {
  const segments = token.split('.');
  if (segments.length !== JWT_SEGMENT_COUNT) {
    warn('decodeJwt', `expected ${JWT_SEGMENT_COUNT} segments, got ${segments.length}`);
    return null;
  }

  const [, payloadSegment] = segments;
  if (!BASE64URL_PATTERN.test(payloadSegment)) {
    warn('decodeJwt', 'payload is not base64url');
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(payloadSegment));
  } catch (error) {
    // Only the error type: JSON.parse messages quote the input, which would leak claims.
    const kind = error instanceof Error ? error.name : typeof error;
    warn('decodeJwt', `payload could not be decoded (${kind})`);
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    warn('decodeJwt', 'payload is not a JSON object');
    return null;
  }
  return parsed as JwtPayload;
};

/** Tokens without a usable exp count as expired: failing closed avoids sending stale credentials. */
export const isTokenExpired = (
  token: string,
  { now = Date.now, leewaySec = 0 }: ExpiryOptions = {},
): boolean => {
  const payload = decodeJwt(token);
  if (payload === null) return true;

  if (typeof payload.exp !== 'number') {
    warn('isTokenExpired', 'exp claim is missing or not a number');
    return true;
  }
  const nowSec = now() / MS_PER_SECOND;
  // A negative leeway would extend the token's life past exp, defeating the fail-closed rule.
  return payload.exp - Math.max(0, leewaySec) <= nowSec;
};
