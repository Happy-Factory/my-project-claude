/**
 * Single place for server logs so every line carries the [DEBUG] prefix and a timestamp.
 * The format string is fixed to '%s' because messages can carry request data (req.path):
 * a '%o' in them would otherwise be read as a specifier and swallow the next argument.
 */
export const logWarn = (fn: string, message: string): void => {
  console.warn('%s', `[DEBUG] ${new Date().toISOString()} ${fn}: ${message}`);
};

export const logError = (fn: string, message: string, error: unknown): void => {
  console.error('%s', `[DEBUG] ${new Date().toISOString()} ${fn}: ${message}`, error);
};
