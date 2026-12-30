import { Platform } from 'react-native';
import {
  applyOrientation,
  decodeJpeg,
  encodeJpeg,
  readJpegOrientation,
  type RgbImage,
} from '@/lib/jpegResize';
import { checkReceiptPhotoRgb, skippedReceiptPhotoCheck, type ReceiptPhotoCheck } from '@/lib/receiptPhotoCheck';

function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = i + 1 < bytes.length ? bytes[i + 1] ?? 0 : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] ?? 0 : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += alphabet[(triple >> 18) & 63] + alphabet[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? alphabet[triple & 63] : '=';
  }
  return out;
}

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s/g, '');
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let buffer = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    if (char === '=') break;
    const value = alphabet.indexOf(char);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function canUseCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function loadHtmlImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read the receipt photo'));
    image.src = uri;
  });
}

async function rgbFromCanvas(uri: string): Promise<RgbImage | null> {
  if (!canUseCanvas()) return null;
  const image = await loadHtmlImage(uri);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (!context || image.width < 1 || image.height < 1) return null;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, image.width, image.height).data;
  const data = new Uint8Array(image.width * image.height * 3);
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
    data[j] = pixels[i] ?? 0;
    data[j + 1] = pixels[i + 1] ?? 0;
    data[j + 2] = pixels[i + 2] ?? 0;
  }
  return { width: image.width, height: image.height, data };
}

async function readUriBytes(uri: string): Promise<Uint8Array | null> {
  try {
    if (uri.startsWith('data:')) {
      const comma = uri.indexOf(',');
      if (comma < 0) return null;
      return base64ToBytes(uri.slice(comma + 1));
    }
    if (Platform.OS === 'web' || uri.startsWith('blob:')) {
      const response = await fetch(uri);
      if (!response.ok) return null;
      return new Uint8Array(await response.arrayBuffer());
    }
    const FileSystem = require('expo-file-system/legacy') as {
      readAsStringAsync: (path: string, options: { encoding: string }) => Promise<string>;
      EncodingType: { Base64: string };
    };
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return base64ToBytes(base64);
  } catch {
    return null;
  }
}

function rgbFromJpegBytes(bytes: Uint8Array): RgbImage | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const decoded = decodeJpeg(bytes);
  if (!decoded) return null;
  return applyOrientation(decoded, readJpegOrientation(bytes));
}

export async function loadReceiptPhotoRgb(uri: string): Promise<RgbImage | null> {
  const source = uri.trim();
  if (!source) return null;
  try {
    if (canUseCanvas() && (Platform.OS === 'web' || source.startsWith('blob:') || source.startsWith('data:') || source.startsWith('http'))) {
      const fromCanvas = await rgbFromCanvas(source);
      if (fromCanvas) return fromCanvas;
    }
    const bytes = await readUriBytes(source);
    if (!bytes) return null;
    return rgbFromJpegBytes(bytes);
  } catch {
    return null;
  }
}

export async function inspectReceiptPhotoUri(uri: string): Promise<ReceiptPhotoCheck> {
  const image = await loadReceiptPhotoRgb(uri);
  if (!image) return skippedReceiptPhotoCheck();
  return checkReceiptPhotoRgb(image);
}

export function rgbToJpegDataUri(image: RgbImage, quality = 85): string {
  return `data:image/jpeg;base64,${bytesToBase64(encodeJpeg(image, quality))}`;
}

export async function writeReceiptPhotoRgb(image: RgbImage): Promise<string> {
  const dataUri = rgbToJpegDataUri(image, 85);
  if (Platform.OS === 'web' || canUseCanvas()) return dataUri;
  try {
    const FileSystem = require('expo-file-system/legacy') as {
      cacheDirectory: string | null;
      writeAsStringAsync: (path: string, data: string, options: { encoding: string }) => Promise<void>;
      EncodingType: { Base64: string };
    };
    const directory = FileSystem.cacheDirectory;
    if (!directory) return dataUri;
    const comma = dataUri.indexOf(',');
    const outUri = `${directory}receipt-precheck-${Date.now()}-${Math.floor(Math.random() * 1e6)}.jpg`;
    await FileSystem.writeAsStringAsync(outUri, dataUri.slice(comma + 1), {
      encoding: FileSystem.EncodingType.Base64,
    });
    return outUri;
  } catch {
    return dataUri;
  }
}
