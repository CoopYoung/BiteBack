import { isNetworkError } from '@/lib/errorMessages';
import { isOnline } from '@/lib/connectivity';
import { createClientRequestId, isUuid } from '@/lib/uuid';
import type { PossibleDuplicateReceipt } from '@/types';

function platformOS(): string {
  try {
    const rn = require('react-native') as { Platform?: { OS?: string } };
    if (rn.Platform?.OS) return rn.Platform.OS;
  } catch {
    // Integration tests run in Node, where React Native is not loaded.
  }
  return typeof document !== 'undefined' ? 'web' : 'native';
}

export { createClientRequestId, isUuid };

export const SCAN_QUEUE_AUTO_RETRY_LIMIT = 3;
export const SCAN_QUEUE_BACKOFF_BASE_MS = 1000;
export const SCAN_QUEUE_STORAGE_UNAVAILABLE =
  'This device cannot store a receipt offline. Stay on this screen and save again when you are online.';

const QUEUE_DIR = 'scan-queue';
const QUEUE_FILE = 'queue.json';
const WEB_STORAGE_PREFIX = 'biteback:scan-queue:';

export interface QueuedScanLineItem {
  item_name: string;
  price: number;
  quantity: number;
  calories?: number | null;
}

export interface QueuedScanSave {
  clientRequestId: string;
  userId: string;
  draftReceiptId: string | null;
  restaurantName: string;
  locationCity: string;
  locationLat?: number | null;
  locationLng?: number | null;
  subtotal: number;
  tax: number;
  total: number;
  totalCalories: number;
  receiptDate: string | null;
  imageHash: string | null;
  imageUri: string | null;
  lineItems: QueuedScanLineItem[];
  createdAt: string;
  attemptCount: number;
  nextAttemptAt: number;
  needsManualRetry: boolean;
  lastError: string | null;
  duplicateMatches: PossibleDuplicateReceipt[] | null;
  skipDuplicateCheck: boolean;
}

export interface ScanQueueFileStore {
  readQueue(userId: string): Promise<QueuedScanSave[]>;
  writeQueue(userId: string, entries: QueuedScanSave[]): Promise<void>;
  copyImage(userId: string, clientRequestId: string, sourceUri: string): Promise<string | null>;
  deleteImage(userId: string, clientRequestId: string): Promise<void>;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let memoryStore: ScanQueueFileStore | null = null;
let fileStoreOverride: ScanQueueFileStore | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeScanQueue(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Delay before the next automatic sync: base * 2^attempt. */
export function scanQueueBackoffMs(
  attemptCount: number,
  baseMs: number = SCAN_QUEUE_BACKOFF_BASE_MS,
): number {
  const attempt = Math.max(0, attemptCount);
  return baseMs * 2 ** attempt;
}

export function shouldAutoRetry(entry: QueuedScanSave, now: number = Date.now()): boolean {
  if (entry.needsManualRetry) return false;
  if (entry.duplicateMatches && entry.duplicateMatches.length > 0 && !entry.skipDuplicateCheck) {
    return false;
  }
  return entry.nextAttemptAt <= now;
}

/**
 * Earliest time an automatic retry can run. Null when every remaining entry
 * is waiting on a manual retry or a duplicate decision.
 */
export function nextScanQueueRetryAt(
  entries: QueuedScanSave[],
  now: number = Date.now(),
): number | null {
  let earliest: number | null = null;
  for (const entry of entries) {
    if (entry.needsManualRetry) continue;
    if (entry.duplicateMatches && entry.duplicateMatches.length > 0 && !entry.skipDuplicateCheck) {
      continue;
    }
    const when = entry.nextAttemptAt <= now ? now : entry.nextAttemptAt;
    if (earliest == null || when < earliest) earliest = when;
  }
  return earliest;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error ?? '');
}

/** True when a save failed because the device is offline or the network dropped. */
export function isQueueableSaveFailure(error?: unknown): boolean {
  if (!isOnline()) return true;
  if (error === undefined) return false;
  if (isNetworkError(error)) return true;
  const text = errorText(error).toLowerCase();
  if (!text) return false;
  return (
    text.includes('failed to fetch') ||
    text.includes('network request failed') ||
    text.includes('networkerror') ||
    text.includes('network error') ||
    text.includes('load failed') ||
    text.includes('econnrefused') ||
    text.includes('econnreset') ||
    text.includes('enotfound') ||
    text.includes('etimedout') ||
    text.includes('the internet connection appears to be offline') ||
    text.includes('err_internet_disconnected') ||
    text.includes('err_network_changed') ||
    text.includes('err_connection')
  );
}

function asQueuedScan(value: unknown, userId: string): QueuedScanSave | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.clientRequestId !== 'string' || row.clientRequestId.length === 0) return null;
  if (row.userId !== userId) return null;
  if (typeof row.restaurantName !== 'string') return null;
  const lineItems: QueuedScanLineItem[] = [];
  if (Array.isArray(row.lineItems)) {
    for (const item of row.lineItems) {
      if (!item || typeof item !== 'object') continue;
      const line = item as Record<string, unknown>;
      if (typeof line.item_name !== 'string') continue;
      lineItems.push({
        item_name: line.item_name,
        price: typeof line.price === 'number' ? line.price : Number(line.price) || 0,
        quantity: typeof line.quantity === 'number' ? line.quantity : Number(line.quantity) || 1,
        calories:
          line.calories == null
            ? null
            : typeof line.calories === 'number'
              ? line.calories
              : Number(line.calories) || null,
      });
    }
  }
  const duplicates = Array.isArray(row.duplicateMatches)
    ? (row.duplicateMatches as PossibleDuplicateReceipt[])
    : null;
  return {
    clientRequestId: row.clientRequestId,
    userId,
    draftReceiptId: typeof row.draftReceiptId === 'string' ? row.draftReceiptId : null,
    restaurantName: row.restaurantName,
    locationCity: typeof row.locationCity === 'string' ? row.locationCity : '',
    locationLat: typeof row.locationLat === 'number' ? row.locationLat : null,
    locationLng: typeof row.locationLng === 'number' ? row.locationLng : null,
    subtotal: typeof row.subtotal === 'number' ? row.subtotal : Number(row.subtotal) || 0,
    tax: typeof row.tax === 'number' ? row.tax : Number(row.tax) || 0,
    total: typeof row.total === 'number' ? row.total : Number(row.total) || 0,
    totalCalories:
      typeof row.totalCalories === 'number' ? row.totalCalories : Number(row.totalCalories) || 0,
    receiptDate: typeof row.receiptDate === 'string' ? row.receiptDate : null,
    imageHash: typeof row.imageHash === 'string' ? row.imageHash : null,
    imageUri: typeof row.imageUri === 'string' ? row.imageUri : null,
    lineItems,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : new Date().toISOString(),
    attemptCount: typeof row.attemptCount === 'number' ? row.attemptCount : 0,
    nextAttemptAt: typeof row.nextAttemptAt === 'number' ? row.nextAttemptAt : 0,
    needsManualRetry: row.needsManualRetry === true,
    lastError: typeof row.lastError === 'string' ? row.lastError : null,
    duplicateMatches: duplicates,
    skipDuplicateCheck: row.skipDuplicateCheck === true,
  };
}

function parseQueue(raw: string | null, userId: string): QueuedScanSave[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row) => asQueuedScan(row, userId))
      .filter((row): row is QueuedScanSave => row != null);
  } catch {
    return [];
  }
}

/** True when stored queue text exists but is not a JSON array. */
export function isCorruptQueueJson(raw: string | null): boolean {
  if (raw == null || raw === '') return false;
  try {
    return !Array.isArray(JSON.parse(raw));
  } catch {
    return true;
  }
}

function corruptBackupName(base: string, now: number = Date.now()): string {
  return `${base}.${now}.corrupt`;
}

function webStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function createMemoryStore(): ScanQueueFileStore {
  const queues = new Map<string, QueuedScanSave[]>();
  const images = new Map<string, string>();
  return {
    async readQueue(userId) {
      return (queues.get(userId) ?? []).map((entry) => ({ ...entry, lineItems: [...entry.lineItems] }));
    },
    async writeQueue(userId, entries) {
      queues.set(
        userId,
        entries.map((entry) => ({ ...entry, lineItems: [...entry.lineItems] })),
      );
    },
    async copyImage(userId, clientRequestId, sourceUri) {
      images.set(`${userId}:${clientRequestId}`, sourceUri);
      return sourceUri;
    },
    async deleteImage(userId, clientRequestId) {
      images.delete(`${userId}:${clientRequestId}`);
    },
  };
}

function createWebStore(): ScanQueueFileStore | null {
  const storage = webStorage();
  if (!storage) return null;
  return {
    async readQueue(userId) {
      const key = `${WEB_STORAGE_PREFIX}${userId}`;
      const raw = storage.getItem(key);
      if (isCorruptQueueJson(raw)) {
        storage.setItem(corruptBackupName(key), raw ?? '');
        storage.removeItem(key);
        return [];
      }
      return parseQueue(raw, userId);
    },
    async writeQueue(userId, entries) {
      storage.setItem(`${WEB_STORAGE_PREFIX}${userId}`, JSON.stringify(entries));
    },
    async copyImage(_userId, _clientRequestId, sourceUri) {
      if (sourceUri.startsWith('data:')) return sourceUri;
      try {
        const response = await fetch(sourceUri);
        if (!response.ok) return sourceUri;
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            resolve(typeof reader.result === 'string' ? reader.result : sourceUri);
          };
          reader.onerror = () => reject(new Error('Could not read the receipt photo'));
          reader.readAsDataURL(blob);
        });
        return dataUrl;
      } catch {
        return sourceUri;
      }
    },
    async deleteImage() {
      // The photo lives inside the JSON queue on web.
    },
  };
}

function createNativeStore(): ScanQueueFileStore | null {
  try {
    // Loaded only on native so other API calls do not pull in expo-file-system.
    const FileSystem = require('expo-file-system/legacy') as {
      documentDirectory: string | null;
      makeDirectoryAsync: (path: string, options?: { intermediates?: boolean }) => Promise<void>;
      readAsStringAsync: (path: string) => Promise<string>;
      writeAsStringAsync: (path: string, contents: string) => Promise<void>;
      copyAsync: (options: { from: string; to: string }) => Promise<void>;
      moveAsync: (options: { from: string; to: string }) => Promise<void>;
      deleteAsync: (path: string, options?: { idempotent?: boolean }) => Promise<void>;
      getInfoAsync: (path: string) => Promise<{ exists: boolean }>;
    };
    const root = FileSystem.documentDirectory;
    if (!root) return null;

    const userDir = (userId: string) => `${root}${QUEUE_DIR}/${userId}/`;
    const queuePath = (userId: string) => `${userDir(userId)}${QUEUE_FILE}`;
    const imagePath = (userId: string, clientRequestId: string) =>
      `${userDir(userId)}${clientRequestId}.jpg`;

    const ensureDir = async (userId: string) => {
      await FileSystem.makeDirectoryAsync(userDir(userId), { intermediates: true });
    };

    return {
      async readQueue(userId) {
        try {
          const path = queuePath(userId);
          const info = await FileSystem.getInfoAsync(path);
          if (!info.exists) return [];
          const raw = await FileSystem.readAsStringAsync(path);
          if (isCorruptQueueJson(raw)) {
            await FileSystem.moveAsync({ from: path, to: corruptBackupName(path) });
            return [];
          }
          return parseQueue(raw, userId);
        } catch {
          return [];
        }
      },
      async writeQueue(userId, entries) {
        await ensureDir(userId);
        await FileSystem.writeAsStringAsync(queuePath(userId), JSON.stringify(entries));
      },
      async copyImage(userId, clientRequestId, sourceUri) {
        try {
          await ensureDir(userId);
          const dest = imagePath(userId, clientRequestId);
          await FileSystem.copyAsync({ from: sourceUri, to: dest });
          return dest;
        } catch {
          return sourceUri;
        }
      },
      async deleteImage(userId, clientRequestId) {
        try {
          await FileSystem.deleteAsync(imagePath(userId, clientRequestId), { idempotent: true });
        } catch {
          // A missing photo does not block deleting the queue row.
        }
      },
    };
  } catch {
    return null;
  }
}

function resolveStore(): ScanQueueFileStore {
  if (fileStoreOverride) return fileStoreOverride;
  if (platformOS() === 'web') {
    const web = createWebStore();
    if (web) return web;
    if (!memoryStore) memoryStore = createMemoryStore();
    return memoryStore;
  }
  const native = createNativeStore();
  if (native) return native;
  const web = createWebStore();
  if (web) return web;
  throw new Error(SCAN_QUEUE_STORAGE_UNAVAILABLE);
}

export function setScanQueueStoreForTests(store: ScanQueueFileStore | null): void {
  fileStoreOverride = store;
}

// Queue writes are read-modify-write. Without a lock, an enqueue that lands
// while a sync removes another entry (or two enqueues at once) can read the
// same snapshot and the later write drops the other change.
let queueLock: Promise<unknown> = Promise.resolve();

export function resetScanQueueForTests(): void {
  fileStoreOverride = null;
  memoryStore = null;
  queueLock = Promise.resolve();
}

function withQueueLock<T>(work: () => Promise<T>): Promise<T> {
  const run = queueLock.then(work, work);
  queueLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function loadUserQueue(userId: string): Promise<QueuedScanSave[]> {
  if (!userId) return [];
  return resolveStore().readQueue(userId);
}

async function saveUserQueue(userId: string, entries: QueuedScanSave[]): Promise<void> {
  await resolveStore().writeQueue(
    userId,
    entries.filter((entry) => entry.userId === userId),
  );
  emit();
}

export async function listQueuedScans(userId: string): Promise<QueuedScanSave[]> {
  const entries = await loadUserQueue(userId);
  return entries.filter((entry) => entry.userId === userId);
}

export async function queuedScanCount(userId: string): Promise<number> {
  return (await listQueuedScans(userId)).length;
}

export async function enqueueScanSave(
  input: Omit<
    QueuedScanSave,
    | 'attemptCount'
    | 'nextAttemptAt'
    | 'needsManualRetry'
    | 'lastError'
    | 'duplicateMatches'
    | 'skipDuplicateCheck'
    | 'createdAt'
    | 'imageUri'
  > & { imageUri?: string | null; createdAt?: string },
): Promise<QueuedScanSave> {

  return withQueueLock(async () => {
    if (!input.userId) throw new Error('missing user');
    const store = resolveStore();
    const existing = await store.readQueue(input.userId);
    const already = existing.find((entry) => entry.clientRequestId === input.clientRequestId);
    if (already) return already;

    let imageUri = input.imageUri ?? null;
    if (imageUri) {
      imageUri = await store.copyImage(input.userId, input.clientRequestId, imageUri);
    }

    const entry: QueuedScanSave = {
      clientRequestId: input.clientRequestId,
      userId: input.userId,
      draftReceiptId: input.draftReceiptId,
      restaurantName: input.restaurantName,
      locationCity: input.locationCity,
      locationLat: input.locationLat ?? null,
      locationLng: input.locationLng ?? null,
      subtotal: input.subtotal,
      tax: input.tax,
      total: input.total,
      totalCalories: input.totalCalories,
      receiptDate: input.receiptDate,
      imageHash: input.imageHash,
      imageUri,
      lineItems: input.lineItems.map((item) => ({ ...item })),
      createdAt: input.createdAt ?? new Date().toISOString(),
      attemptCount: 0,
      nextAttemptAt: 0,
      needsManualRetry: false,
      lastError: null,
      duplicateMatches: null,
      skipDuplicateCheck: false,
    };
    await saveUserQueue(input.userId, [entry, ...existing]);
    return entry;
  });
}

async function updateQueuedScanUnlocked(
  userId: string,
  clientRequestId: string,
  patch: Partial<QueuedScanSave>,
): Promise<QueuedScanSave | null> {
  const entries = await loadUserQueue(userId);
  const index = entries.findIndex(
    (entry) => entry.clientRequestId === clientRequestId && entry.userId === userId,
  );
  if (index < 0) return null;
  const current = entries[index];
  if (!current) return null;
  const next: QueuedScanSave = {
    ...current,
    ...patch,
    clientRequestId: current.clientRequestId,
    userId: current.userId,
    lineItems: patch.lineItems ? patch.lineItems.map((item) => ({ ...item })) : current.lineItems,
  };
  const copy = [...entries];
  copy[index] = next;
  await saveUserQueue(userId, copy);
  return next;
}

export async function updateQueuedScan(
  userId: string,
  clientRequestId: string,
  patch: Partial<QueuedScanSave>,
): Promise<QueuedScanSave | null> {

  return withQueueLock(async () => {
    const entries = await loadUserQueue(userId);
    const index = entries.findIndex(
      (entry) => entry.clientRequestId === clientRequestId && entry.userId === userId,
    );
    if (index < 0) return null;
    const current = entries[index];
    if (!current) return null;
    const next: QueuedScanSave = {
      ...current,
      ...patch,
      clientRequestId: current.clientRequestId,
      userId: current.userId,
      lineItems: patch.lineItems ? patch.lineItems.map((item) => ({ ...item })) : current.lineItems,
    };
    const copy = [...entries];
    copy[index] = next;
    await saveUserQueue(userId, copy);
    return next;
  });
}

export async function removeQueuedScan(userId: string, clientRequestId: string): Promise<void> {

  return withQueueLock(async () => {
    const store = resolveStore();
    const entries = await store.readQueue(userId);
    const next = entries.filter(
      (entry) => !(entry.clientRequestId === clientRequestId && entry.userId === userId),
    );
    await store.deleteImage(userId, clientRequestId);
    await saveUserQueue(userId, next);
  });
}

export async function markQueuedScanFailure(
  userId: string,
  clientRequestId: string,
  error: unknown,
  now: number = Date.now(),
): Promise<QueuedScanSave | null> {

  return withQueueLock(async () => {
    const entries = await loadUserQueue(userId);
    const current = entries.find(
      (entry) => entry.clientRequestId === clientRequestId && entry.userId === userId,
    );
    if (!current) return null;
    const attemptCount = current.attemptCount + 1;
    const needsManualRetry = attemptCount >= SCAN_QUEUE_AUTO_RETRY_LIMIT;
    return updateQueuedScanUnlocked(userId, clientRequestId, {
      attemptCount,
      needsManualRetry,
      nextAttemptAt: needsManualRetry ? now : now + scanQueueBackoffMs(attemptCount - 1),
      lastError: errorText(error) || 'Could not sync this receipt',
    });
  });
}

export function queuedScanToPendingReceipt(entry: QueuedScanSave): {
  id: string;
  user_id: string;
  restaurant_name: string;
  location_city?: string;
  subtotal: number;
  tax: number;
  total: number;
  total_calories: number;
  calories_per_dollar: number;
  value_score: number;
  image_hash?: string | null;
  receipt_date?: string | null;
  created_at: string;
  pending_sync: true;
  client_request_id: string;
} {
  const score = entry.total > 0 ? entry.totalCalories / entry.total : 0;
  return {
    id: `pending:${entry.clientRequestId}`,
    user_id: entry.userId,
    restaurant_name: entry.restaurantName,
    location_city: entry.locationCity,
    subtotal: entry.subtotal,
    tax: entry.tax,
    total: entry.total,
    total_calories: entry.totalCalories,
    calories_per_dollar: parseFloat(score.toFixed(2)),
    value_score: Math.round(score),
    image_hash: entry.imageHash,
    receipt_date: entry.receiptDate,
    created_at: entry.createdAt,
    pending_sync: true,
    client_request_id: entry.clientRequestId,
  };
}
