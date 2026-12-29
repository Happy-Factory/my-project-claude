const countFormatter = new Intl.NumberFormat('ja-JP');

export const formatCount = (value: number): string => countFormatter.format(value);

/**
 * Returns null instead of throwing: a bad timestamp from the API should hide one row,
 * not break the whole profile page.
 */
export const formatJoinedDate = (iso: string): string | null => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    // Fixed '%s' format: the input must not be read as format specifiers.
    console.warn(
      '%s',
      `${new Date().toISOString()} formatJoinedDate: invalid date "${iso}", row hidden`,
    );
    return null;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月`;
};

export const getInitials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  // Names without spaces (e.g. Japanese) would otherwise yield a single long "initial".
  if (words.length === 1) return Array.from(words[0])[0].toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0].toUpperCase())
    .join('');
};
