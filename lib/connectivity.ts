import { isNetworkError } from '@/lib/errorMessages';

export const OFFLINE_FAILURE_THRESHOLD = 2;

type Listener = (online: boolean) => void;

let consecutiveFailures = 0;
let online = true;
let started = false;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener(online);
}

function setOnline(next: boolean): void {
  if (online === next) return;
  online = next;
  emit();
}

function browserIsOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Current connectivity. Starts online until failures or the browser say otherwise. */
export function isOnline(): boolean {
  if (browserIsOffline()) return false;
  return online;
}

export function subscribeConnectivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A completed request means the network is reachable. */
export function recordNetworkSuccess(): void {
  consecutiveFailures = 0;
  setOnline(true);
}

/**
 * Count a transport failure. Two failures in a row mark the app offline.
 * HTTP responses, including 4xx and 5xx, are not transport failures.
 */
export function recordNetworkFailure(error?: unknown): void {
  if (error !== undefined && !isNetworkError(error) && !(error instanceof TypeError)) {
    return;
  }
  consecutiveFailures += 1;
  if (consecutiveFailures >= OFFLINE_FAILURE_THRESHOLD) {
    setOnline(false);
  }
}

export function resetConnectivityForTests(): void {
  consecutiveFailures = 0;
  online = true;
  started = false;
}

function handleBrowserOnline(): void {
  consecutiveFailures = 0;
  setOnline(true);
}

function handleBrowserOffline(): void {
  setOnline(false);
}

/** Listen to navigator.onLine on web. Safe to call more than once. */
export function startConnectivityTracking(): void {
  if (started) return;
  started = true;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.addEventListener('online', handleBrowserOnline);
  window.addEventListener('offline', handleBrowserOffline);
  if (browserIsOffline()) setOnline(false);
}

export function stopConnectivityTracking(): void {
  if (!started) return;
  started = false;
  if (typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
  window.removeEventListener('online', handleBrowserOnline);
  window.removeEventListener('offline', handleBrowserOffline);
}

/**
 * Wrap fetch so API traffic updates connectivity.
 * A resolved response, including HTTP errors, counts as online.
 */
export function trackedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, init).then(
    (response) => {
      recordNetworkSuccess();
      return response;
    },
    (error: unknown) => {
      recordNetworkFailure(error instanceof Error ? error : new TypeError('Failed to fetch'));
      throw error;
    },
  );
}
