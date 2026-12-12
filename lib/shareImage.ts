import { RefObject } from 'react';
import { Platform, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

export const SHARE_CARD_FILENAME = 'bite-back-card.png';
export const SHARE_CARD_ELEMENT_ID = 'share-card-root';

interface WebViewShot {
  captureRef: (
    view: HTMLElement,
    options: { format: 'png'; quality: number; result: 'data-uri' }
  ) => Promise<string>;
}

export async function captureShareCard(view: RefObject<View | null>): Promise<string> {
  if (Platform.OS === 'web') return captureShareCardOnWeb();

  const node = view.current;
  if (!node) throw new Error('Share card is not ready');

  return captureRef(node, {
    format: 'png',
    quality: 1,
    result: 'tmpfile',
  });
}

/**
 * The package's public captureRef calls findNodeHandle, which react-native-web
 * rejects. The web build of the same package captures an element with html2canvas.
 */
function captureShareCardOnWeb(): Promise<string> {
  const root = globalThis.document?.getElementById(SHARE_CARD_ELEMENT_ID);
  if (!root) throw new Error('Share card is not ready');

  const loaded = require('react-native-view-shot/src/RNViewShot.web') as {
    default?: WebViewShot;
    captureRef?: WebViewShot['captureRef'];
  };
  const capture = loaded.default?.captureRef ?? loaded.captureRef;
  if (!capture) throw new Error('Share card is not ready');
  return capture(root, { format: 'png', quality: 1, result: 'data-uri' });
}

export async function sharePng(uri: string): Promise<'shared' | 'downloaded'> {
  if (Platform.OS === 'web') return sharePngOnWeb(uri);

  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error('Sharing is not available on this device');

  await Sharing.shareAsync(uri, {
    mimeType: 'image/png',
    UTI: 'public.png',
    dialogTitle: 'Share your Bite Back card',
  });
  return 'shared';
}

/**
 * Web has no expo-sharing sheet. Use the Web Share API when it can send a
 * file, and otherwise download the PNG.
 */
export async function sharePngOnWeb(uri: string): Promise<'shared' | 'downloaded'> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Could not read the share card');

  const blob = await response.blob();
  const file = new File([blob], SHARE_CARD_FILENAME, { type: 'image/png' });
  const payload = {
    files: [file],
    title: 'Bite Back',
    text: 'My best calories per dollar',
  };

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare(payload) &&
    typeof navigator.share === 'function'
  ) {
    await navigator.share(payload);
    return 'shared';
  }

  if (typeof document === 'undefined') {
    throw new Error('Could not download the share card');
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = SHARE_CARD_FILENAME;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return 'downloaded';
}
