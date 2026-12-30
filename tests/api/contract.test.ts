import { CLIENT_ERROR_CODES, ERROR_CODES } from '../../src/api/contract';

describe('API contract error codes', () => {
  it('exports the client-raised codes with their literal string values', () => {
    // Arrange
    const expected = { UNKNOWN_ERROR: 'UNKNOWN_ERROR', MALFORMED_RESPONSE: 'MALFORMED_RESPONSE' };

    // Act
    const actual = { ...CLIENT_ERROR_CODES };

    // Assert
    expect(actual).toEqual(expected);
  });

  it('keeps client-only codes out of ERROR_CODES, which lists only what the server sends', () => {
    // Arrange
    const serverCodes = Object.values(ERROR_CODES);

    // Act
    const hasClientCode = serverCodes.some((code) =>
      (Object.values(CLIENT_ERROR_CODES) as string[]).includes(code),
    );

    // Assert
    expect(hasClientCode).toBe(false);
  });
});
