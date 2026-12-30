import { isUuid } from '@/lib/uuid';
import {
  enqueueScanSave,
  isQueueableSaveFailure,
  listQueuedScans,
  markQueuedScanFailure,
  nextScanQueueRetryAt,
  queuedScanCount,
  queuedScanToPendingReceipt,
  removeQueuedScan,
  SCAN_QUEUE_STORAGE_UNAVAILABLE,
  shouldAutoRetry,
  subscribeScanQueue,
  updateQueuedScan,
  type QueuedScanLineItem,
  type QueuedScanSave,
} from '@/lib/scanQueue';
import {
  findPossibleDuplicateReceipts,
  findReceiptByClientRequestId,
  replaceReceiptLineItems,
  retryReceiptPhoto,
  saveReceipt,
} from '@/lib/api/receipts';
import type { PossibleDuplicateReceipt, Receipt } from '@/types';

export type { QueuedScanLineItem, QueuedScanSave };
export {
  queuedScanCount,
  subscribeScanQueue,
  SCAN_QUEUE_STORAGE_UNAVAILABLE,
};

export interface QueueReceiptSaveInput {
  clientRequestId: string;
  userId: string;
  draftReceiptId?: string | null;
  restaurantName: string;
  locationCity?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  subtotal: number;
  tax: number;
  total: number;
  totalCalories: number;
  receiptDate?: string | null;
  imageHash?: string | null;
  imageUri?: string | null;
  lineItems: QueuedScanLineItem[];
}

export interface SyncQueuedScanResult {
  synced: Receipt[];
  pendingDuplicates: QueuedScanSave[];
  remaining: number;
  nextRetryAt: number | null;
}

let syncInFlight: Promise<SyncQueuedScanResult> | null = null;
let activeUserId: string | null = null;
let followUp: {
  userId: string;
  clientRequestIds: Set<string>;
  waiters: Array<(result: SyncQueuedScanResult) => void>;
} | null = null;

function syncAborted(userId: string): boolean {
  return activeUserId !== userId;
}

async function syncResultFor(
  userId: string,
  synced: Receipt[],
  pendingDuplicates: QueuedScanSave[],
): Promise<SyncQueuedScanResult> {
  const entries = userId ? await listQueuedScans(userId) : [];
  return {
    synced,
    pendingDuplicates,
    remaining: entries.length,
    nextRetryAt: nextScanQueueRetryAt(entries),
  };
}

export function setActiveScanQueueUser(userId: string | null): void {
  activeUserId = userId;
  if (!userId && followUp) {
    const pending = followUp;
    followUp = null;
    void syncResultFor(pending.userId, [], []).then((result) => {
      for (const waiter of pending.waiters) waiter(result);
    });
  }
}

export function getActiveScanQueueUser(): string | null {
  return activeUserId;
}

export async function fetchQueuedScans(userId: string): Promise<QueuedScanSave[]> {
  return listQueuedScans(userId);
}

export async function fetchQueuedScanCount(userId: string): Promise<number> {
  return queuedScanCount(userId);
}

export async function fetchPendingHistoryReceipts(userId: string): Promise<Receipt[]> {
  const entries = await listQueuedScans(userId);
  return entries.map((entry) => queuedScanToPendingReceipt(entry) as Receipt);
}

export async function queueReceiptSave(input: QueueReceiptSaveInput): Promise<QueuedScanSave> {
  try {
    return await enqueueScanSave({
      clientRequestId: input.clientRequestId,
      userId: input.userId,
      draftReceiptId: input.draftReceiptId ?? null,
      restaurantName: input.restaurantName,
      locationCity: input.locationCity ?? '',
      locationLat: input.locationLat ?? null,
      locationLng: input.locationLng ?? null,
      subtotal: input.subtotal,
      tax: input.tax,
      total: input.total,
      totalCalories: input.totalCalories,
      receiptDate: input.receiptDate ?? null,
      imageHash: input.imageHash ?? null,
      imageUri: input.imageUri ?? null,
      lineItems: input.lineItems,
    });
  } catch (error) {
    if (error instanceof Error && error.message === SCAN_QUEUE_STORAGE_UNAVAILABLE) {
      throw error;
    }
    throw new Error(
      error instanceof Error ? error.message : SCAN_QUEUE_STORAGE_UNAVAILABLE,
    );
  }
}

export async function deleteQueuedScan(userId: string, clientRequestId: string): Promise<void> {
  await removeQueuedScan(userId, clientRequestId);
}

async function persistSyncedReceipt(entry: QueuedScanSave): Promise<Receipt> {
  const receiptId = entry.draftReceiptId || entry.clientRequestId;
  const saved = await saveReceipt(receiptId, entry.userId, {
    restaurantName: entry.restaurantName,
    subtotal: entry.subtotal,
    tax: entry.tax,
    total: entry.total,
    totalCalories: entry.totalCalories,
    locationCity: entry.locationCity || undefined,
    locationLat: entry.locationLat,
    locationLng: entry.locationLng,
    imageHash: entry.imageHash,
    receiptDate: entry.receiptDate,
    clientRequestId: entry.clientRequestId,
  });

  if (entry.lineItems.length > 0) {
    await replaceReceiptLineItems(
      saved.id,
      entry.lineItems.map((item) => ({
        item_name: item.item_name,
        price: item.price,
        quantity: item.quantity,
        calories: item.calories,
      })),
    );
  }

  if (entry.imageUri) {
    await retryReceiptPhoto(entry.userId, saved.id, entry.imageUri);
  }

  return saved;
}

async function syncOne(
  userId: string,
  entry: QueuedScanSave,
  options: { manual?: boolean },
): Promise<{ receipt?: Receipt; duplicate?: QueuedScanSave }> {
  if (syncAborted(userId)) return {};
  if (entry.userId !== userId) return {};
  if (!options.manual && !shouldAutoRetry(entry)) return {};

  if (!entry.skipDuplicateCheck) {
    try {
      // Prefer the row this queued save already created (a previous attempt
      // may have written the receipt before its line items failed).
      let ownReceiptId: string | null = null;
      try {
        ownReceiptId = (await findReceiptByClientRequestId(userId, entry.clientRequestId))?.id ?? null;
      } catch {
        ownReceiptId = null;
      }
      const matches = await findPossibleDuplicateReceipts({
        restaurantName: entry.restaurantName,
        city: entry.locationCity,
        total: entry.total,
        createdAt: entry.createdAt,
        receiptDate: entry.receiptDate,
        imageHash: entry.imageHash,
        // A retry after the receipt row was written but its line items failed
        // must not flag that same row as a duplicate, even when the queued
        // entry has no draft id (the row id is then the client request id).
        excludeReceiptId:
          ownReceiptId ??
          (entry.draftReceiptId && isUuid(entry.draftReceiptId)
            ? entry.draftReceiptId
            : entry.clientRequestId),
      });
      if (matches.length > 0) {
        const updated = await updateQueuedScan(userId, entry.clientRequestId, {
          duplicateMatches: matches,
        });
        return { duplicate: updated ?? { ...entry, duplicateMatches: matches } };
      }
    } catch {
      // A failed duplicate check must not block syncing, same as the normal save flow.
    }
  }

  try {
    if (syncAborted(userId)) return {};
    const receipt = await persistSyncedReceipt(entry);
    if (syncAborted(userId)) return {};
    await removeQueuedScan(userId, entry.clientRequestId);
    return { receipt };
  } catch (error) {
    if (syncAborted(userId)) return {};
    await markQueuedScanFailure(userId, entry.clientRequestId, error);
    return {};
  }
}

async function runSync(
  userId: string,
  options: { manual?: boolean; clientRequestId?: string; clientRequestIds?: string[] } = {},
): Promise<SyncQueuedScanResult> {
  const synced: Receipt[] = [];
  const pendingDuplicates: QueuedScanSave[] = [];
  const onlyIds = options.clientRequestIds
    ? new Set(options.clientRequestIds)
    : options.clientRequestId
      ? new Set([options.clientRequestId])
      : null;
  const entries = await listQueuedScans(userId);
  for (const entry of entries) {
    if (syncAborted(userId)) break;
    if (onlyIds && !onlyIds.has(entry.clientRequestId)) continue;
    if (options.manual && onlyIds) {
      await updateQueuedScan(userId, entry.clientRequestId, {
        needsManualRetry: false,
        nextAttemptAt: 0,
      });
    }
    const latest =
      (await listQueuedScans(userId)).find((row) => row.clientRequestId === entry.clientRequestId) ??
      entry;
    const result = await syncOne(userId, latest, { manual: options.manual === true });
    if (result.receipt) synced.push(result.receipt);
    if (result.duplicate) pendingDuplicates.push(result.duplicate);
  }
  return syncResultFor(userId, synced, pendingDuplicates);
}

export async function syncQueuedScans(
  userId: string,
  options: { manual?: boolean; clientRequestId?: string; clientRequestIds?: string[] } = {},
): Promise<SyncQueuedScanResult> {
  if (!userId || syncAborted(userId)) {
    return syncResultFor(userId, [], []);
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = runSync(userId, options);

  try {
    const result = await syncInFlight;
    const pending = followUp;
    followUp = null;
    syncInFlight = null;
    if (pending && pending.userId === userId && !syncAborted(userId)) {
      const follow = await syncQueuedScans(userId, {
        manual: true,
        clientRequestIds: [...pending.clientRequestIds],
      });
      for (const waiter of pending.waiters) waiter(follow);
      return result;
    }
    if (pending) {
      const empty = await syncResultFor(pending.userId, [], []);
      for (const waiter of pending.waiters) waiter(empty);
    }
    return result;
  } catch (error) {
    syncInFlight = null;
    throw error;
  }
}

export async function retryQueuedScan(
  userId: string,
  clientRequestId: string,
  options: { saveAnyway?: boolean } = {},
): Promise<SyncQueuedScanResult> {
  if (options.saveAnyway) {
    await updateQueuedScan(userId, clientRequestId, {
      skipDuplicateCheck: true,
      duplicateMatches: null,
      needsManualRetry: false,
      nextAttemptAt: 0,
    });
  }
  if (syncInFlight) {
    if (!followUp || followUp.userId !== userId) {
      followUp = { userId, clientRequestIds: new Set(), waiters: [] };
    }
    followUp.clientRequestIds.add(clientRequestId);
    return new Promise((resolve) => {
      followUp?.waiters.push(resolve);
    });
  }
  return syncQueuedScans(userId, { manual: true, clientRequestId });
}

export async function dismissQueuedDuplicate(
  userId: string,
  clientRequestId: string,
): Promise<void> {
  await updateQueuedScan(userId, clientRequestId, {
    duplicateMatches: null,
    needsManualRetry: true,
  });
}

export function isQueueableReceiptSaveFailure(error?: unknown): boolean {
  return isQueueableSaveFailure(error);
}

export function pendingDuplicateMatches(entry: QueuedScanSave): PossibleDuplicateReceipt[] {
  return entry.duplicateMatches ?? [];
}
