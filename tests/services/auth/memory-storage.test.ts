import { createMemoryStorage } from '../../../src/services/auth/memory-storage';

describe('createMemoryStorage', () => {
  it('stores, reads and removes values like Web Storage', () => {
    const storage = createMemoryStorage();

    expect(storage.getItem('k')).toBeNull();
    storage.setItem('k', 'v');
    expect(storage.getItem('k')).toBe('v');
    storage.removeItem('k');
    expect(storage.getItem('k')).toBeNull();
  });

  it('keeps instances independent', () => {
    const a = createMemoryStorage();
    a.setItem('k', 'v');
    expect(createMemoryStorage().getItem('k')).toBeNull();
  });
});
