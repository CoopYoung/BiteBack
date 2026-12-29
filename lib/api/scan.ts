import { supabase } from '@/lib/supabase';
import {
  demoLookupNutrition,
  demoParseReceipt,
  isDemoMode,
} from '@/lib/demo';
import {
  emptyParsedReceipt,
  type ParsedReceipt,
  type ReceiptParseStatus,
} from '@/lib/scanVision';
import { isReceiptImagePath } from '@/lib/receiptImage';
import type { NutritionMatch } from '@/lib/usdaNutrition';

export interface ScanInvokeResult {
  receipt: ParsedReceipt;
}

function asConfidence(value: unknown): 'high' | 'medium' | 'low' | null {
  if (value === 'high' || value === 'medium' || value === 'low') return value;
  return null;
}

function asStatus(value: unknown): ReceiptParseStatus {
  if (
    value === 'ok' ||
    value === 'manual' ||
    value === 'unconfigured' ||
    value === 'failed' ||
    value === 'not_receipt' ||
    value === 'rate_limited'
  ) {
    return value;
  }
  return 'failed';
}

function asParsedReceipt(value: unknown, fallbackMessage: string): ParsedReceipt {
  if (!value || typeof value !== 'object') {
    return emptyParsedReceipt('failed', fallbackMessage);
  }
  const row = value as Record<string, unknown>;
  const items = Array.isArray(row.items)
    ? row.items
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          const item = entry as Record<string, unknown>;
          const name = typeof item.name === 'string' ? item.name : '';
          if (!name.trim()) return null;
          return {
            name: name.trim(),
            price: typeof item.price === 'number' ? item.price : Number(item.price) || 0,
            quantity: typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1,
            calories: typeof item.calories === 'number' ? item.calories : null,
            estimated: item.estimated === true,
            foodDescription: typeof item.foodDescription === 'string' ? item.foodDescription : null,
            fdcId: typeof item.fdcId === 'number' ? item.fdcId : null,
            confidence: asConfidence(item.confidence),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item != null)
    : [];
  return {
    restaurantName: typeof row.restaurantName === 'string' ? row.restaurantName : '',
    city: typeof row.city === 'string' ? row.city : '',
    date: typeof row.date === 'string' ? row.date : null,
    items,
    subtotal: typeof row.subtotal === 'number' ? row.subtotal : null,
    tax: typeof row.tax === 'number' ? row.tax : null,
    tip: typeof row.tip === 'number' ? row.tip : null,
    total: typeof row.total === 'number' ? row.total : null,
    rawText: typeof row.rawText === 'string' ? row.rawText : '',
    status: asStatus(row.status),
    message: typeof row.message === 'string' ? row.message : fallbackMessage,
  };
}

function functionErrorPayload(error: unknown, data: unknown): { status: ReceiptParseStatus; message: string } {
  const fromData = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const errorCode = typeof fromData?.error === 'string' ? fromData.error : '';
  const message =
    typeof fromData?.message === 'string' && fromData.message.trim()
      ? fromData.message
      : 'Could not read this receipt. Enter the details yourself.';
  if (errorCode === 'unconfigured' || /not set up|FunctionsRelayError|not found/i.test(String(error))) {
    return {
      status: 'unconfigured',
      message: 'Receipt reading is not set up yet. Enter the details yourself.',
    };
  }
  if (errorCode === 'rate_limited') {
    return { status: 'rate_limited', message };
  }
  if (errorCode === 'not_receipt') {
    return { status: 'not_receipt', message };
  }
  const text =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : String(error ?? '');
  if (/404|not found|Failed to send a request to the Edge Function|FunctionsRelayError/i.test(text)) {
    return {
      status: 'unconfigured',
      message: 'Receipt reading is not set up yet. Enter the details yourself.',
    };
  }
  return { status: 'failed', message };
}

async function readLocalImageBase64(uri: string): Promise<{ base64: string; mimeType: string } | null> {
  try {
    if (uri.startsWith('data:')) {
      const mime = uri.slice(5, uri.indexOf(';')) || 'image/jpeg';
      const base64 = uri.slice(uri.indexOf(',') + 1);
      return { base64, mimeType: mime };
    }
    if (
      typeof document !== 'undefined' ||
      uri.startsWith('blob:') ||
      uri.startsWith('http://') ||
      uri.startsWith('https://')
    ) {
      const response = await fetch(uri);
      if (!response.ok) return null;
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let index = 0; index < bytes.length; index += 1) {
        binary += String.fromCharCode(bytes[index] ?? 0);
      }
      const mime = response.headers.get('content-type') || 'image/jpeg';
      return { base64: btoa(binary), mimeType: mime };
    }
    const FileSystem = require('expo-file-system/legacy') as {
      readAsStringAsync: (path: string, options: { encoding: string }) => Promise<string>;
    };
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
    const mime = uri.toLowerCase().endsWith('.png')
      ? 'image/png'
      : uri.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    return { base64, mimeType: mime };
  } catch {
    return null;
  }
}

/** Scan a receipt photo through the scan-receipt Edge Function. */
export async function scanReceiptImage(input: {
  imageUri: string;
  imagePath?: string | null;
}): Promise<ParsedReceipt> {
  if (isDemoMode()) return demoParseReceipt();
  try {
    const imagePath = input.imagePath?.trim() ?? '';
    const body: Record<string, string> = {};
    if (imagePath && isReceiptImagePath(imagePath)) {
      body.imagePath = imagePath;
    } else {
      const local = await readLocalImageBase64(input.imageUri);
      if (!local) {
        return emptyParsedReceipt(
          'failed',
          'Could not read this receipt. Enter the details yourself.',
        );
      }
      body.imageBase64 = local.base64;
      body.mimeType = local.mimeType;
    }

    const { data, error } = await supabase.functions.invoke('scan-receipt', { body });
    if (error) {
      const mapped = functionErrorPayload(error, data);
      return emptyParsedReceipt(mapped.status, mapped.message);
    }
    const parsed = asParsedReceipt(
      data,
      'Check the scanned values before saving. You can edit every field.',
    );
    if (parsed.status !== 'ok' && parsed.items.length === 0 && !parsed.restaurantName) {
      return {
        ...parsed,
        status: parsed.status === 'manual' ? 'failed' : parsed.status,
        message:
          parsed.message || 'Could not read this receipt. Enter the details yourself.',
      };
    }
    return { ...parsed, status: parsed.status === 'manual' ? 'ok' : parsed.status };
  } catch {
    return emptyParsedReceipt(
      'unconfigured',
      'Receipt reading is not set up yet. Enter the details yourself.',
    );
  }
}

function asNutritionMatch(value: unknown): NutritionMatch | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const calories = typeof row.calories === 'number' ? row.calories : Number(row.calories);
  if (!Number.isFinite(calories) || calories < 0) return null;
  const description =
    typeof row.description === 'string'
      ? row.description
      : typeof row.foodDescription === 'string'
        ? row.foodDescription
        : '';
  return {
    calories: Math.round(calories),
    ...(typeof row.protein === 'number' ? { protein: row.protein } : {}),
    ...(typeof row.carbs === 'number' ? { carbs: row.carbs } : {}),
    ...(typeof row.fat === 'number' ? { fat: row.fat } : {}),
    description: description || 'Estimated food',
    fdcId: typeof row.fdcId === 'number' ? row.fdcId : null,
    confidence: asConfidence(row.confidence) ?? 'low',
    dataType: typeof row.dataType === 'string' ? row.dataType : null,
    estimated: true,
  };
}

export async function lookupNutritionItems(
  items: Array<{ name: string; quantity?: number }>,
): Promise<Map<string, NutritionMatch>> {
  const results = new Map<string, NutritionMatch>();
  if (items.length === 0) return results;
  if (isDemoMode()) {
    for (const item of items) {
      const match = demoLookupNutrition(item.name);
      if (match) results.set(item.name, match);
    }
    return results;
  }
  try {
    const { data, error } = await supabase.functions.invoke('nutrition-lookup', {
      body: {
        items: items.map((item) => ({
          name: item.name,
          quantity: item.quantity && item.quantity > 0 ? item.quantity : 1,
        })),
      },
    });
    if (error || !data || typeof data !== 'object') return results;
    const rows = Array.isArray((data as { items?: unknown }).items)
      ? ((data as { items: unknown[] }).items ?? [])
      : [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const name = typeof (row as { name?: unknown }).name === 'string' ? (row as { name: string }).name : '';
      const match = asNutritionMatch(row);
      if (name && match) results.set(name, match);
    }
    return results;
  } catch {
    return results;
  }
}
