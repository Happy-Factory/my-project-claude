import { format } from 'node:util';
import { logError, logWarn } from '../../../src/server/http/log';

/** What console actually prints: it runs its arguments through util.format. */
const printed = (spy: jest.SpyInstance): string => format(...spy.mock.calls[0]);

describe('server log helpers', () => {
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('logWarn prints the prefix, function name and message', () => {
    logWarn('main', 'API listening');

    expect(printed(warnSpy)).toMatch(/^\[DEBUG\] \S+ main: API listening$/);
  });

  it('logWarn prints format specifiers in the message literally', () => {
    logWarn('refresh', 'user %s%d%o');

    expect(printed(warnSpy)).toContain('refresh: user %s%d%o');
  });

  it('logError keeps format specifiers from a request path literally and still prints the error', () => {
    // req.path is attacker-controlled: "/api/%o%o" must not swallow the error argument.
    const error = new Error('boom');

    logError('errorHandler', 'unhandled error on GET /api/%o%o', error);

    const line = printed(errorSpy);
    expect(line).toContain('errorHandler: unhandled error on GET /api/%o%o');
    expect(line).toContain('Error: boom');
  });
});
