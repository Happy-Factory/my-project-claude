import { format } from 'node:util';
import { createTokenStore, type TokenStorage } from '../../../src/services/auth/token-store';
import { createJwt } from './jwt-test-helpers';

const NOW_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const NOW_SEC = NOW_MS / 1000;

const createMemoryStorage = (): TokenStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
};

describe('createTokenStore', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  it('保存した有効なトークンを取得できる', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, now: () => NOW_MS });
    const token = createJwt({ exp: NOW_SEC + 60 });

    store.save(token);

    expect(store.get()).toBe(token);
  });

  it('何も保存していなければ null を返す', () => {
    const store = createTokenStore({ storage: createMemoryStorage(), now: () => NOW_MS });

    expect(store.get()).toBeNull();
  });

  it('期限切れのトークンは null を返し、保存先から削除する', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, now: () => NOW_MS });

    store.save(createJwt({ exp: NOW_SEC - 1 }));

    expect(store.get()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('不正なトークンは null を返し、保存先から削除する', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, now: () => NOW_MS });

    store.save('broken');

    expect(store.get()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('leeway を指定すると期限直前のトークンも無効とみなす', () => {
    const store = createTokenStore({
      storage: createMemoryStorage(),
      now: () => NOW_MS,
      leewaySec: 60,
    });

    store.save(createJwt({ exp: NOW_SEC + 30 }));

    expect(store.get()).toBeNull();
  });

  it('leeway 内のトークンは get では null だが、まだ有効なので保存先からは削除しない', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, now: () => NOW_MS, leewaySec: 60 });
    const token = createJwt({ exp: NOW_SEC + 30 });
    store.save(token);

    expect(store.get()).toBeNull();
    // 先回りの refresh が一時的に失敗したとき、呼び出し側がこのトークンに戻れるように残す。
    expect(store.getUnexpired()).toBe(token);
  });

  it('getUnexpired は期限切れのトークンには null を返し、保存先から削除する', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, now: () => NOW_MS, leewaySec: 60 });
    store.save(createJwt({ exp: NOW_SEC - 1 }));

    expect(store.getUnexpired()).toBeNull();
    expect(storage.getItem('auth.accessToken')).toBeNull();
  });

  it('clear で保存したトークンを削除する', () => {
    const storage = createMemoryStorage();
    const store = createTokenStore({ storage, now: () => NOW_MS });

    store.save(createJwt({ exp: NOW_SEC + 60 }));
    store.clear();

    expect(store.get()).toBeNull();
  });

  it('保存キーを変えると別のトークンとして扱う', () => {
    const storage = createMemoryStorage();
    const access = createTokenStore({ storage, key: 'access', now: () => NOW_MS });
    const refresh = createTokenStore({ storage, key: 'refresh', now: () => NOW_MS });
    const token = createJwt({ exp: NOW_SEC + 60 });

    access.save(token);

    expect(access.get()).toBe(token);
    expect(refresh.get()).toBeNull();
  });

  it('保存先が例外を投げても呼び出し元に伝えず、ログに残す', () => {
    const failing: TokenStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const store = createTokenStore({ storage: failing, now: () => NOW_MS });

    expect(() => store.save(createJwt({ exp: NOW_SEC + 60 }))).not.toThrow();
    expect(store.get()).toBeNull();
    expect(() => store.clear()).not.toThrow();
    expect(console.warn).toHaveBeenCalledWith(
      '%s',
      expect.stringMatching(/^\S+ tokenStore\.\w+: storage failed: .*QuotaExceededError/),
      expect.any(Error),
    );
  });

  it('Error 以外の値が投げられても、その内容をログに残す', () => {
    const failing: TokenStorage = {
      getItem: () => null,
      setItem: () => {
        // Some polyfills and injected stubs throw plain strings rather than Error objects.
        throw 'denied';
      },
      removeItem: () => {},
    };
    const store = createTokenStore({ storage: failing, now: () => NOW_MS });

    store.save(createJwt({ exp: NOW_SEC + 60 }));

    expect(console.warn).toHaveBeenCalledWith('%s', expect.stringContaining('denied'), 'denied');
  });

  it('例外メッセージ中の書式指定子 (%s など) を解釈せずそのままログに出し、例外も出力する', () => {
    const error = new Error('quota %s%o');
    const failing: TokenStorage = {
      getItem: () => null,
      setItem: () => {
        throw error;
      },
      removeItem: () => {},
    };
    const store = createTokenStore({ storage: failing, now: () => NOW_MS });

    store.save(createJwt({ exp: NOW_SEC + 60 }));

    // console runs its arguments through util.format, so check what would actually be printed.
    const line = format(...(console.warn as jest.Mock).mock.calls[0]);
    expect(line).toContain('storage failed: quota %s%o');
    expect(line).toContain('Error: quota %s%o');
  });

  it('オプションを省略すると localStorage を使う', () => {
    const store = createTokenStore();
    const token = createJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });

    store.save(token);

    expect(localStorage.getItem('auth.accessToken')).toBe(token);
    expect(store.get()).toBe(token);
  });
});
