import AsyncStorage from '@react-native-async-storage/async-storage';
import { retryRead } from '@/lib/retry';
import { toUserMessage } from '@/lib/errorMessages';

interface OfflineCacheOptions {
  /** A corrupt cached value falls through to the original error. */
  skipUnreadableCache?: boolean;
}

function failureDetail(error: unknown): string {
  return toUserMessage(error, error instanceof Error ? error.message : String(error));
}

/**
 * Run a read, store the JSON result, and return the previous result when
 * the read throws. Cache keys and the fallback stay with the caller.
 */
export async function withOfflineCache<T>(
  cacheKey: string,
  load: () => Promise<T>,
  failureMessage: string,
  options?: OfflineCacheOptions,
): Promise<T> {
  try {
    const value = await retryRead(load);
    await AsyncStorage.setItem(cacheKey, JSON.stringify(value)).catch(() => {});
    return value;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) {
      if (options?.skipUnreadableCache) {
        try {
          return JSON.parse(cached) as T;
        } catch {
          // Unreadable cache. Surface the original failure.
        }
      } else {
        return JSON.parse(cached) as T;
      }
    }
    throw new Error(`${failureMessage}: ${failureDetail(error)}`);
  }
}

/** Drop one cached payload. A storage failure does not fail the write. */
export async function dropCached(cacheKey: string): Promise<void> {
  await AsyncStorage.removeItem(cacheKey).catch(() => {});
}
