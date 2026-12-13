/** Single place for server logs so every line carries the [DEBUG] prefix and a timestamp. */
export const logWarn = (fn: string, message: string): void => {
  console.warn(`[DEBUG] ${new Date().toISOString()} ${fn}: ${message}`);
};

export const logError = (fn: string, message: string, error: unknown): void => {
  console.error(`[DEBUG] ${new Date().toISOString()} ${fn}: ${message}`, error);
};
