import { retryRead } from '@/lib/retry';

/** Run an idempotent API read with retry. Writes must not use this. */
export async function runRead<T>(load: () => Promise<T>): Promise<T> {
  return retryRead(load);
}
