import AsyncStorage from '@react-native-async-storage/async-storage';
import { dropCached, withOfflineCache } from '@/lib/api/cache';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
  __esModule: true,
}));

beforeEach(() => {
  (AsyncStorage.getItem as jest.Mock).mockReset();
  (AsyncStorage.setItem as jest.Mock).mockReset();
  (AsyncStorage.removeItem as jest.Mock).mockReset();
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
  (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
});

describe('withOfflineCache', () => {
  it('stores the successful result under the given key', async () => {
    const result = await withOfflineCache('cache:demo', async () => ({ ok: true }), 'Failed to load');

    expect(result).toEqual({ ok: true });
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('cache:demo', JSON.stringify({ ok: true }));
  });

  it('returns the cached payload when the read throws', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify({ ok: false }));

    const result = await withOfflineCache(
      'cache:demo',
      async () => {
        throw new Error('offline');
      },
      'Failed to load',
    );

    expect(result).toEqual({ ok: false });
    expect(AsyncStorage.getItem).toHaveBeenCalledWith('cache:demo');
  });

  it('ignores an unreadable cache when asked and throws the original error', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('not-json');

    await expect(
      withOfflineCache(
        'cache:demo',
        async () => {
          throw new Error('offline');
        },
        'Failed to load',
        { skipUnreadableCache: true },
      ),
    ).rejects.toThrow('Failed to load: offline');
  });

  it('ignores an unreadable cache even when skip is not set', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('not-json');

    await expect(
      withOfflineCache(
        'cache:demo',
        async () => {
          throw new Error('offline');
        },
        'Failed to load',
      ),
    ).rejects.toThrow('Failed to load: offline');
  });

  it('throws when there is nothing cached', async () => {
    await expect(
      withOfflineCache(
        'cache:demo',
        async () => {
          throw new Error('offline');
        },
        'Failed to load',
      ),
    ).rejects.toThrow('Failed to load: offline');
  });
});

describe('dropCached', () => {
  it('removes the key and ignores a storage failure', async () => {
    (AsyncStorage.removeItem as jest.Mock).mockRejectedValue(new Error('full'));

    await expect(dropCached('cache:demo')).resolves.toBeUndefined();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('cache:demo');
  });
});