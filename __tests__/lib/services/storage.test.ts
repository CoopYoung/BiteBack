import '../../__mocks__/supabase-module-mock';
import { mockSupabase } from '../../__mocks__/supabase';
import { decode } from 'base64-arraybuffer';
import { uploadReceiptImage } from '@/lib/services/storage';
import {
  deleteReceiptImage,
  getReceiptImageUrl,
  removeUserReceiptImages,
  saveReceiptImageBytes,
} from '@/lib/receiptImageStore';

jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: jest.fn().mockResolvedValue('aGVsbG8='),
}));

import * as FileSystem from 'expo-file-system/legacy';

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
  (FileSystem.readAsStringAsync as jest.Mock).mockClear();
  (FileSystem.readAsStringAsync as jest.Mock).mockResolvedValue('aGVsbG8=');
});

describe('uploadReceiptImage', () => {
  it('stores the captured file under the OCR-readable object key', async () => {
    const path = await uploadReceiptImage(userId, receiptId, 'file:///receipts/meal.png');

    expect(path).toBe(`${userId}/${receiptId}/original.png`);
    const bucket = mockSupabase.storage.from.mock.results.at(-1)?.value as {
      upload: jest.Mock;
    };
    expect(bucket.upload).toHaveBeenCalledWith(path, decode('aGVsbG8='), {
      contentType: 'image/png',
      upsert: true,
    });
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
  });

  it('reads blob and data URIs without the native file system', async () => {
    const fetchMock = jest.fn(async () => new Response(decode('aGVsbG8=')));
    const originalFetch = global.fetch;
    global.fetch = fetchMock;

    try {
      await uploadReceiptImage(userId, receiptId, 'blob:http://localhost/photo');
      expect(fetchMock).toHaveBeenCalledWith('blob:http://localhost/photo');
      expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();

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

describe('removeUserReceiptImages', () => {
  it('lists past the default page of 100 folders', async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      name: `folder-${index}`,
      id: null,
    }));
    const list = jest.fn(async (prefix: string, options?: { offset?: number }) => {
      if (prefix === userId) {
        const offset = options?.offset ?? 0;
        if (offset === 0) return { data: firstPage, error: null };
        if (offset === 100) return { data: [{ name: 'folder-100', id: null }], error: null };
        return { data: [], error: null };
      }
      return { data: [{ name: 'original.jpg', id: 'file-1' }], error: null };
    });
    const remove = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.storage.from.mockReturnValue({
      list,
      remove,
      upload: jest.fn(),
      createSignedUrl: jest.fn(),
    });
    Object.assign(mockSupabase.auth, {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: userId } },
        error: null,
      }),
    });

    await removeUserReceiptImages();

    const removed = remove.mock.calls.flatMap((call) => call[0] as string[]);
    expect(removed).toHaveLength(101);
    expect(removed).toContain(`${userId}/folder-0/original.jpg`);
    expect(removed).toContain(`${userId}/folder-100/original.jpg`);
    expect(list).toHaveBeenCalledWith(userId, { limit: 100, offset: 0 });
    expect(list).toHaveBeenCalledWith(userId, { limit: 100, offset: 100 });
  });
});
