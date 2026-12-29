import { RefObject } from 'react';
import { Platform, View } from 'react-native';
import { captureShareCard, sharePng, sharePngOnWeb, SHARE_CARD_FILENAME } from '@/lib/shareImage';

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(),
}));

jest.mock('react-native-view-shot/src/RNViewShot.web', () => ({
  __esModule: true,
  default: { captureRef: jest.fn() },
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

const webCapture = (
  jest.requireMock('react-native-view-shot/src/RNViewShot.web') as {
    default: { captureRef: jest.Mock };
  }
).default.captureRef;

describe('captureShareCard', () => {
  it('captures a png file on native', async () => {
    (captureRef as jest.Mock).mockResolvedValue('file:///card.png');
    const view = { current: {} as View };

    await expect(captureShareCard(view)).resolves.toBe('file:///card.png');
    expect(captureRef).toHaveBeenCalledWith(
      view.current,
      expect.objectContaining({ format: 'png', result: 'tmpfile' })
    );
  });

  it('asks the web capture for a data uri', async () => {
    const original = Platform.OS;
    Platform.OS = 'web';
    (captureRef as jest.Mock).mockClear();
    const element = { id: 'share-card-root' } as HTMLElement;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { getElementById: () => element },
    });
    webCapture.mockResolvedValue('data:image/png;base64,aaa');
    const view = { current: {} as View };

    await expect(captureShareCard(view)).resolves.toBe('data:image/png;base64,aaa');
    expect(webCapture).toHaveBeenCalledWith(
      element,
      expect.objectContaining({ result: 'data-uri' })
    );
    expect(captureRef).not.toHaveBeenCalled();
    Platform.OS = original;
    Reflect.deleteProperty(globalThis, 'document');
  });

  it('rejects a missing card on web', async () => {
    const original = Platform.OS;
    Platform.OS = 'web';
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { getElementById: () => null },
    });
    const view = { current: {} as View };
    await expect(captureShareCard(view)).rejects.toThrow('Share card is not ready');
    Platform.OS = original;
    Reflect.deleteProperty(globalThis, 'document');
  });

  it('rejects a missing view', async () => {
    const view: RefObject<View | null> = { current: null };
    await expect(captureShareCard(view)).rejects.toThrow('Share card is not ready');
  });
});

describe('sharePng', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('opens the native share sheet', async () => {
    Platform.OS = 'ios';
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Sharing.shareAsync as jest.Mock).mockResolvedValue(undefined);

    await expect(sharePng('file:///card.png')).resolves.toBe('shared');
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///card.png',
      expect.objectContaining({ mimeType: 'image/png' })
    );
  });

  it('reports when the device cannot share files', async () => {
    Platform.OS = 'ios';
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValue(false);

    await expect(sharePng('file:///card.png')).rejects.toThrow(
      'Sharing is not available on this device'
    );
  });
});

describe('sharePngOnWeb', () => {
  const originalFetch = global.fetch;
  // Node 20 has no global navigator. Node 21+ does. Stub only when missing.
  const navigatorWasMissing = typeof globalThis.navigator === 'undefined';
  let originalCanShare: PropertyDescriptor | undefined;
  let originalShare: PropertyDescriptor | undefined;

  const restoreNavigatorShareProperties = () => {
    if (typeof globalThis.navigator === 'undefined') return;
    if (originalCanShare) {
      Object.defineProperty(globalThis.navigator, 'canShare', originalCanShare);
    } else {
      Reflect.deleteProperty(globalThis.navigator, 'canShare');
    }
    if (originalShare) {
      Object.defineProperty(globalThis.navigator, 'share', originalShare);
    } else {
      Reflect.deleteProperty(globalThis.navigator, 'share');
    }
  };

  beforeAll(() => {
    if (navigatorWasMissing) {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        writable: true,
        value: {},
      });
    }
    originalCanShare = Object.getOwnPropertyDescriptor(globalThis.navigator, 'canShare');
    originalShare = Object.getOwnPropertyDescriptor(globalThis.navigator, 'share');
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    restoreNavigatorShareProperties();
  });

  afterAll(() => {
    restoreNavigatorShareProperties();
    if (navigatorWasMissing) {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it('uses the Web Share API when the browser can send a file', async () => {
    global.fetch = jest.fn(async () => new Response('png'));
    const share = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'canShare', {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(globalThis.navigator, 'share', {
      configurable: true,
      value: share,
    });

    await expect(sharePngOnWeb('data:image/png;base64,aaa')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Bite Back' }));
  });

  it('downloads the png when file sharing is unavailable', async () => {
    global.fetch = jest.fn(async () => new Response('png'));
    Object.defineProperty(globalThis.navigator, 'canShare', {
      configurable: true,
      value: () => false,
    });
    const click = jest.fn();
    const anchor = { href: '', download: '', click, remove: jest.fn() };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        body: { appendChild: jest.fn() },
        createElement: () => anchor,
      },
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: jest.fn().mockReturnValue('blob:card'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: jest.fn(),
    });

    await expect(sharePngOnWeb('data:image/png;base64,aaa')).resolves.toBe('downloaded');
    expect(anchor.download).toBe(SHARE_CARD_FILENAME);
    expect(click).toHaveBeenCalled();
    Reflect.deleteProperty(globalThis, 'document');
  });

  it('throws when the page cannot download the image', async () => {
    global.fetch = jest.fn(async () => new Response('png'));
    Object.defineProperty(globalThis.navigator, 'canShare', {
      configurable: true,
      value: undefined,
    });
    Reflect.deleteProperty(globalThis, 'document');

    await expect(sharePngOnWeb('data:image/png;base64,aaa')).rejects.toThrow(
      'Could not download the share card'
    );
  });

  it('throws when the image cannot be read', async () => {
    global.fetch = jest.fn(async () => new Response(null, { status: 500 }));

    await expect(sharePngOnWeb('data:image/png;base64,aaa')).rejects.toThrow(
      'Could not read the share card'
    );
  });
});
