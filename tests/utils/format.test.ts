import { formatCount, formatJoinedDate, getInitials } from '../../src/utils/format';

describe('formatCount', () => {
  it('3 桁ごとに区切る', () => {
    expect(formatCount(1234567)).toBe('1,234,567');
  });

  it('0 はそのまま表示する', () => {
    expect(formatCount(0)).toBe('0');
  });
});

describe('formatJoinedDate', () => {
  it('ISO 日付を「YYYY年M月」に整形する', () => {
    expect(formatJoinedDate('2024-04-15T09:00:00Z')).toBe('2024年4月');
  });

  it('不正な日付は null を返し、原因をログに残す', () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(formatJoinedDate('not-a-date')).toBeNull();
    expect(spy).toHaveBeenCalledWith(
      '%s',
      expect.stringMatching(/^\S+ formatJoinedDate: invalid date "not-a-date"/),
    );

    spy.mockRestore();
  });
});

describe('getInitials', () => {
  it('スペース区切りの名前は各単語の頭文字を使う', () => {
    expect(getInitials('Taro Yamada')).toBe('TY');
  });

  it('区切りのない名前は先頭 1 文字を使う', () => {
    expect(getInitials('山田太郎')).toBe('山');
  });

  it('空白だけの名前は ? を返す', () => {
    expect(getInitials('   ')).toBe('?');
  });
});
