import { supabase } from '@/lib/supabase';
import { isDemoMode, demoFetchScanQuota, demoScanReceipt } from '@/lib/demo';
import { isOnline } from '@/lib/connectivity';
import type { ParsedReceipt } from '@/lib/receiptParser';
import {
  isScanErrorCode,
  scanFallbackMessage,
  type ScanErrorCode,
  type ScanTier,
} from '@/lib/scanLogic/scanErrors';
import { isReceiptImagePath } from '@/lib/receiptImage';
import { isDroppedScanItemName } from '@/lib/scanLogic/scanSchema';

export interface ScanQuota {
  scansUsed: number;
  scansRemaining: number;
  dailyCap: number;
  tier: ScanTier;
}

interface ScanFunctionResponse {
  ok?: boolean;
  cached?: boolean;
  error?: unknown;
  message?: unknown;
  receipt?: unknown;
  quota?: unknown;
}

function asQuota(value: unknown): ScanQuota | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const scansUsed = Number(row.scansUsed ?? row.scans_used);
  const scansRemaining = Number(row.scansRemaining ?? row.scans_remaining);
  const dailyCap = Number(row.dailyCap ?? row.daily_cap);
  const tier = row.tier === 'premium' ? 'premium' : row.tier === 'free' ? 'free' : null;
  if (!tier || !Number.isFinite(scansUsed) || !Number.isFinite(scansRemaining) || !Number.isFinite(dailyCap)) {
    return null;
  }
  return { scansUsed, scansRemaining, dailyCap, tier };
}

function asParsedReceipt(value: unknown): ParsedReceipt | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    restaurantName: typeof row.restaurantName === 'string' ? row.restaurantName : '',
    city: typeof row.city === 'string' ? row.city : '',
    date: typeof row.date === 'string' ? row.date : null,
    items: items
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const item = entry as Record<string, unknown>;
        const name = typeof item.name === 'string' ? item.name : '';
        if (!name || isDroppedScanItemName(name)) return null;
        return {
          name,
          price: Number(item.price) || 0,
          quantity: Number(item.quantity) || 1,
          calories: typeof item.calories === 'number' ? item.calories : null,
        };
      })
      .filter((item): item is ParsedReceipt['items'][number] => item != null),
    subtotal: typeof row.subtotal === 'number' ? row.subtotal : null,
    tax: typeof row.tax === 'number' ? row.tax : null,
    tip: typeof row.tip === 'number' ? row.tip : null,
    total: typeof row.total === 'number' ? row.total : null,
    rawText: typeof row.rawText === 'string' ? row.rawText : '',
    scanError: null,
    scanMessage: null,
    scanTier: null,
    consistency:
      row.consistency === 'consistent' || row.consistency === 'inconsistent' || row.consistency === 'unknown'
        ? row.consistency
        : null,
    discount: typeof row.discount === 'number' ? row.discount : null,
    taxIncluded: row.taxIncluded === true,
    extractionConfidence:
      row.extractionConfidence === 'high' || row.extractionConfidence === 'medium' || row.extractionConfidence === 'low'
        ? row.extractionConfidence
        : null,
    extractionWarning: typeof row.extractionWarning === 'string' ? row.extractionWarning : null,
    retakeRecommended: row.retakeRecommended === true,
    dateNeedsConfirm: row.dateNeedsConfirm === true,
  };
}

function emptyScanReceipt(): ParsedReceipt {
  return {
    restaurantName: '',
    city: '',
    date: null,
    items: [],
    subtotal: null,
    tax: null,
    tip: null,
    total: null,
    rawText: '',
    scanError: null,
    scanMessage: null,
    scanTier: null,
    scanQuota: null,
    consistency: null,
    discount: null,
    taxIncluded: null,
    extractionConfidence: null,
    extractionWarning: null,
    retakeRecommended: null,
    dateNeedsConfirm: null,
  };
}

function fallbackReceipt(code: ScanErrorCode, tier: ScanTier | null, quota: ScanQuota | null): ParsedReceipt {
  return {
    ...emptyScanReceipt(),
    scanError: code,
    scanMessage: scanFallbackMessage(code, tier, quota?.dailyCap),
    scanTier: tier,
    scanQuota: quota,
  };
}

async function readImageBase64(uri: string): Promise<{ base64: string; mimeType: string } | null> {
  try {
    if (uri.startsWith('data:')) {
      const comma = uri.indexOf(',');
      const header = uri.slice(0, comma);
      const mime = header.match(/data:([^;]+)/)?.[1] ?? 'image/jpeg';
      return { base64: uri.slice(comma + 1), mimeType: mime };
    }
    const response = await fetch(uri);
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let index = 0; index < bytes.length; index += 1) {
      binary += String.fromCharCode(bytes[index] ?? 0);
    }
    const mimeType = response.headers.get('content-type') || 'image/jpeg';
    return { base64: btoa(binary), mimeType };
  } catch {
    return null;
  }
}

export async function fetchScanQuota(): Promise<ScanQuota | null> {
  if (isDemoMode()) return demoFetchScanQuota();
  try {
    const { data, error } = await supabase.rpc('get_my_scan_quota');
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return asQuota(row);
  } catch {
    return null;
  }
}

export async function scanReceiptPhoto(input: {
  imageUri: string;
  imagePath?: string | null;
  imageHash?: string | null;
  receiptId?: string | null;
}): Promise<ParsedReceipt> {
  if (isDemoMode()) return demoScanReceipt(input.imageUri, input.receiptId);
  if (!isOnline()) return fallbackReceipt('offline', null, null);

  try {
    const body: Record<string, unknown> = {};
    if (input.imageHash?.trim()) body.imageHash = input.imageHash.trim().toLowerCase();
    if (input.receiptId?.trim()) body.receiptId = input.receiptId.trim();
    if (input.imagePath && isReceiptImagePath(input.imagePath)) {
      body.imagePath = input.imagePath;
    } else {
      const encoded = await readImageBase64(input.imageUri);
      if (!encoded) return fallbackReceipt('unreadable', null, null);
      body.imageBase64 = encoded.base64;
      body.mimeType = encoded.mimeType;
    }

    const { data, error } = await supabase.functions.invoke('scan-receipt', { body });
    if (error) {
      const message = error.message?.toLowerCase() ?? '';
      if (message.includes('jwt') || message.includes('auth')) {
        return fallbackReceipt('unauthorized', null, null);
      }
      return fallbackReceipt('unavailable', null, null);
    }

    const payload = (data ?? {}) as ScanFunctionResponse;
    const quota = asQuota(payload.quota);
    const tier = quota?.tier ?? null;
    if (payload.ok && payload.receipt) {
      const receipt = asParsedReceipt(payload.receipt);
      if (receipt) {
        return { ...receipt, scanQuota: quota, scanTier: tier };
      }
    }
    const code = isScanErrorCode(payload.error) ? payload.error : 'unavailable';
    return fallbackReceipt(code, tier, quota);
  } catch {
    if (!isOnline()) return fallbackReceipt('offline', null, null);
    return fallbackReceipt('unavailable', null, null);
  }
}
