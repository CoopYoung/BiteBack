import { isOnline } from '@/lib/connectivity';
import {
  enqueueScanSave,
  isQueueableSaveFailure,
  listQueuedScans,
  markQueuedScanFailure,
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
}

let syncInFlight: Promise<SyncQueuedScanResult> | null = null;
let activeUserId: string | null = null;

export function setActiveScanQueueUser(userId: string | null): void {
  activeUserId = userId;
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
    try {
      await retryReceiptPhoto(entry.userId, saved.id, entry.imageUri);
    } catch {
      // The receipt is saved. A missing photo can be retried later from the receipt.
    }
  }

  return saved;
}

async function syncOne(
  userId: string,
  entry: QueuedScanSave,
  options: { manual?: boolean },
): Promise<{ receipt?: Receipt; duplicate?: QueuedScanSave }> {
  if (entry.userId !== userId) return {};
  if (!options.manual && !shouldAutoRetry(entry)) return {};

  if (!entry.skipDuplicateCheck) {
    try {
      const matches = await findPossibleDuplicateReceipts({
        restaurantName: entry.restaurantName,
        city: entry.locationCity,
        total: entry.total,
        createdAt: entry.createdAt,
        receiptDate: entry.receiptDate,
        imageHash: entry.imageHash,
        excludeReceiptId: entry.draftReceiptId,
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
    const receipt = await persistSyncedReceipt(entry);
    await removeQueuedScan(userId, entry.clientRequestId);
    return { receipt };
  } catch (error) {
    if (isQueueableSaveFailure(error) || !isOnline()) {
      await markQueuedScanFailure(userId, entry.clientRequestId, error);
      return {};
    }
    await markQueuedScanFailure(userId, entry.clientRequestId, error);
    return {};
  }
}

export async function syncQueuedScans(
  userId: string,
  options: { manual?: boolean; clientRequestId?: string } = {},
): Promise<SyncQueuedScanResult> {
  if (!userId || (activeUserId && activeUserId !== userId)) {
    return { synced: [], pendingDuplicates: [], remaining: userId ? await queuedScanCount(userId) : 0 };
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const synced: Receipt[] = [];
    const pendingDuplicates: QueuedScanSave[] = [];
    const entries = await listQueuedScans(userId);
    for (const entry of entries) {
      if (activeUserId && activeUserId !== userId) break;
      if (options.clientRequestId && entry.clientRequestId !== options.clientRequestId) continue;
      if (options.manual && options.clientRequestId) {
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
    return {
      synced,
      pendingDuplicates,
      remaining: await queuedScanCount(userId),
    };
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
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
