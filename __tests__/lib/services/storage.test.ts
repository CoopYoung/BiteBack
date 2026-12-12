import '../../__mocks__/supabase-module-mock';
import { mockSupabase } from '../../__mocks__/supabase';
import { decode } from 'base64-arraybuffer';
import { uploadReceiptImage } from '@/lib/services/storage';
import { deleteReceiptImage, getReceiptImageUrl, saveReceiptImageBytes } from '@/lib/receiptImageStore';

jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: jest.fn().mockResolvedValue('aGVsbG8='),
}));

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: jest.fn(),
}));

import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync } from 'expo-image-manipulator';

const userId = 'user-1';
const receiptId = 'receipt-1';

function storageBucket(overrides?: {
  upload?: jest.Mock;
  remove?: jest.Mock;
  createSignedUrl?: jest.Mock;
}) {
  return {
    upload: overrides?.upload ?? jest.fn().mockResolvedValue({ error: null }),
    remove: overrides?.remove ?? jest.fn().mockResolvedValue({ error: null }),
    createSignedUrl:
      overrides?.createSignedUrl ??
      jest.fn().mockResolvedValue({ data: { signedUrl: 'https://signed.example/photo' }, error: null }),
  };
}

beforeEach(() => {
  mockSupabase.storage.from.mockReset();
  mockSupabase.storage.from.mockReturnValue(storageBucket());
  (manipulateAsync as jest.Mock).mockReset();
  (manipulateAsync as jest.Mock).mockResolvedValue({ uri: 'file:///compressed.jpg' });
  (FileSystem.readAsStringAsync as jest.Mock).mockClear();
  (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValue('aGVsbG8=');
});

describe('uploadReceiptImage', () => {
  it('compresses to jpeg and links the OCR-readable object key', async () => {
    const path = await uploadReceiptImage(userId, receiptId, 'file:///receipts/meal.png');

    expect(path).toBe(`${userId}/${receiptId}/original.jpg`);
    expect(manipulateAsync).toHaveBeenCalledWith(
      'file:///receipts/meal.png',
      [{ resize: { width: 1600 } }],
      { compress: 0.7, format: 'jpeg' }
    );
    const bucket = mockSupabase.storage.from.mock.results.at(-1)?.value as {
      upload: jest.Mock;
    };
    expect(bucket.upload).toHaveBeenCalledWith(
      path,
      decode('aGVsbG8='),
      { contentType: 'image/jpeg', upsert: true }
    );
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
  });

  it('uploads the original file when compression fails', async () => {
    (manipulateAsync as jest.Mock).mockRejectedValue(new Error('no canvas'));

    const path = await uploadReceiptImage(userId, receiptId, 'file:///meal.png');

    expect(path).toBe(`${userId}/${receiptId}/original.png`);
    const bucket = mockSupabase.storage.from.mock.results.at(-1)?.value as {
      upload: jest.Mock;
    };
    expect(bucket.upload.mock.calls[0]?.[2]).toEqual({
      contentType: 'image/png',
      upsert: true,
    });
  });

  it('reads blob and data URIs without the native file system', async () => {
    (manipulateAsync as jest.Mock).mockRejectedValue(new Error('skip'));
    const fetchMock = jest.fn(async () => new Response(decode('aGVsbG8=')));
    const originalFetch = global.fetch;
    global.fetch = fetchMock;

    try {
      await uploadReceiptImage(userId, receiptId, 'blob:http://localhost/photo');
      expect(fetchMock).toHaveBeenCalledWith('blob:http://localhost/photo');
      expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();

      (manipulateAsync as jest.Mock).mockRejectedValue(new Error('skip'));
      const dataPath = await uploadReceiptImage(
        userId,
        receiptId,
        'data:image/png;base64,aGVsbG8='
      );
      expect(dataPath).toBe(`${userId}/${receiptId}/original.jpg`);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('throws when the photo cannot be read or storage rejects it', async () => {
    (manipulateAsync as jest.Mock).mockRejectedValue(new Error('skip'));
    const fetchMock = jest.fn(async () => new Response(null, { status: 404 }));
    const originalFetch = global.fetch;
    global.fetch = fetchMock;
    await expect(
      uploadReceiptImage(userId, receiptId, 'https://cdn.example/meal.jpg')
    ).rejects.toThrow('Could not read the receipt photo');
    global.fetch = originalFetch;

    mockSupabase.storage.from.mockReturnValue(
      storageBucket({ upload: jest.fn().mockResolvedValue({ error: { message: 'quota' } }) })
    );
    await expect(
      uploadReceiptImage(userId, receiptId, 'file:///meal.jpg')
    ).rejects.toThrow('Failed to upload image: quota');
  });
});

describe('saveReceiptImageBytes', () => {
  it('rejects an empty file before calling storage', async () => {
    await expect(saveReceiptImageBytes(userId, receiptId, new ArrayBuffer(0), 'jpg')).rejects.toThrow(
      'empty file'
    );
    expect(mockSupabase.storage.from).not.toHaveBeenCalled();
  });
});

describe('getReceiptImageUrl', () => {
  it('returns a signed URL for a storage key', async () => {
    const url = await getReceiptImageUrl(`${userId}/${receiptId}/original.jpg`);
    expect(url).toBe('https://signed.example/photo');
  });

  it('rejects keys that are not receipt photos', async () => {
    await expect(getReceiptImageUrl('file:///meal.jpg')).rejects.toThrow(
      'Receipt photo is not in storage'
    );
  });
});

describe('deleteReceiptImage', () => {
  it('removes the object key from a signed or public URL', async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.storage.from.mockReturnValue(storageBucket({ remove }));

    await deleteReceiptImage(
      `https://project.supabase.co/storage/v1/object/public/receipt-images/${userId}/${receiptId}/original.jpg`
    );

    expect(remove).toHaveBeenCalledWith([`${userId}/${receiptId}/original.jpg`]);
  });

  it('does nothing when the reference is not in the receipt bucket', async () => {
    const remove = jest.fn();
    mockSupabase.storage.from.mockReturnValue(storageBucket({ remove }));

    await deleteReceiptImage('https://example.com/other.jpg');

    expect(remove).not.toHaveBeenCalled();
  });

  it('throws when storage cannot delete the photo', async () => {
    mockSupabase.storage.from.mockReturnValue(
      storageBucket({ remove: jest.fn().mockResolvedValue({ error: { message: 'denied' } }) })
    );

    await expect(
      deleteReceiptImage(`${userId}/${receiptId}/original.jpg`)
    ).rejects.toThrow('Failed to delete receipt photo: denied');
  });
});
