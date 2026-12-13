import type { TokenStorage } from './token-store';

/**
 * Keeps the access token in memory instead of localStorage, so an XSS payload can't read it
 * back from storage. A reload loses it on purpose: the httpOnly refresh cookie restores it.
 */
export const createMemoryStorage = (): TokenStorage => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
};
