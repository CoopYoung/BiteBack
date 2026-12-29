import { Platform } from 'react-native';
import { hashReceiptImage } from '@/lib/receiptHash';

jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
}));

import * as FileSystem from 'expo-file-system/legacy';

const originalOs = Platform.OS;

afterEach(() => {
  Platform.OS = originalOs;
  jest.restoreAllMocks();
});

describe('hashReceiptImage', () => {
  it('returns null for a blank uri', async () => {
    await expect(hashReceiptImage('')).resolves.toBeNull();
    await expect(hashReceiptImage('   ')).resolves.toBeNull();
    await expect(hashReceiptImage(null)).resolves.toBeNull();
  });

  it('reads the native MD5 from expo-file-system', async () => {
    Platform.OS = 'ios';
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
      exists: true,
      isDirectory: false,
      md5: 'D41D8CD98F00B204E9800998ECF8427E',
    });

    await expect(hashReceiptImage('file:///receipt.jpg')).resolves.toBe(
      'd41d8cd98f00b204e9800998ecf8427e',
    );
    expect(FileSystem.getInfoAsync).toHaveBeenCalledWith('file:///receipt.jpg', { md5: true });
  });

  it('returns null when the native file is missing', async () => {
    Platform.OS = 'android';
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
      exists: false,
      isDirectory: false,
    });

    await expect(hashReceiptImage('file:///missing.jpg')).resolves.toBeNull();
  });

  it('returns null when the native read throws', async () => {
    Platform.OS = 'ios';
    (FileSystem.getInfoAsync as jest.Mock).mockRejectedValue(new Error('unreadable'));

    await expect(hashReceiptImage('file:///receipt.jpg')).resolves.toBeNull();
  });

  it('hashes web bytes with SHA-256', async () => {
    Platform.OS = 'web';
    const bytes = new TextEncoder().encode('receipt-photo');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const expected = Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('');
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => copy,
    } as Response);

    await expect(hashReceiptImage('blob:https://biteback.test/photo')).resolves.toBe(expected);
  });

  it('hashes a data URI on web', async () => {
    Platform.OS = 'web';
    const payload = Buffer.from('hello').toString('base64');
    const bytes = Uint8Array.from(Buffer.from('hello'));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const expected = Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('');

    await expect(hashReceiptImage(`data:image/jpeg;base64,${payload}`)).resolves.toBe(expected);
  });

  it('returns null when the web fetch fails', async () => {
    Platform.OS = 'web';
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      arrayBuffer: async () => new ArrayBuffer(0),
    } as Response);

    await expect(hashReceiptImage('https://biteback.test/photo.jpg')).resolves.toBeNull();
  });
});
