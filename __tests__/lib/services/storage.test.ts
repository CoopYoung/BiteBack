import '../../__mocks__/supabase-module-mock';
import { mockSupabase } from '../../__mocks__/supabase';
import { deleteReceiptImage, uploadReceiptImage } from '@/lib/services/storage';

jest.mock('expo-file-system', () => ({
  readAsStringAsync: jest.fn().mockResolvedValue('aGVsbG8='),
}));

function bucketMock(overrides?: {
  upload?: jest.Mock;
  remove?: jest.Mock;
}) {
  return {
    upload: overrides?.upload ?? jest.fn().mockResolvedValue({ error: null }),
    getPublicUrl: jest.fn().mockReturnValue({
      data: { publicUrl: 'https://example.com/test-image.jpg' },
    }),
    remove: overrides?.remove ?? jest.fn().mockResolvedValue({ error: null }),
  };
}

beforeEach(() => {
  mockSupabase.storage.from.mockReset();
  mockSupabase.storage.from.mockReturnValue(bucketMock());
});

describe('uploadReceiptImage', () => {
  it('uploads under the user folder and returns the public URL', async () => {
    const url = await uploadReceiptImage('user-1', 'file:///receipts/meal.png');

    expect(url).toBe('https://example.com/test-image.jpg');
    expect(mockSupabase.storage.from).toHaveBeenCalledWith('receipt-images');
    const bucket = mockSupabase.storage.from.mock.results.at(-1)?.value as {
      upload: jest.Mock;
    };
    expect(bucket.upload).toHaveBeenCalled();
    const filePath = bucket.upload.mock.calls[0]?.[0] as string;
    expect(filePath.startsWith('user-1/')).toBe(true);
    expect(filePath.endsWith('.png')).toBe(true);
  });

  it('throws when storage rejects the upload', async () => {
    mockSupabase.storage.from.mockReturnValue({
      upload: jest.fn().mockResolvedValue({ error: { message: 'quota' } }),
      getPublicUrl: jest.fn(),
      remove: jest.fn(),
    });

    await expect(uploadReceiptImage('user-1', 'file:///meal.jpg')).rejects.toThrow(
      'Failed to upload image: quota'
    );
  });
});

describe('deleteReceiptImage', () => {
  it('removes the object path after the bucket prefix', async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.storage.from.mockReturnValue({
      upload: jest.fn(),
      getPublicUrl: jest.fn(),
      remove,
    });

    await deleteReceiptImage(
      'https://project.supabase.co/storage/v1/object/public/receipt-images/user-1/meal.jpg'
    );

    expect(remove).toHaveBeenCalledWith(['user-1/meal.jpg']);
  });

  it('does nothing when the URL is not in the receipt bucket', async () => {
    const remove = jest.fn();
    mockSupabase.storage.from.mockReturnValue({
      upload: jest.fn(),
      getPublicUrl: jest.fn(),
      remove,
    });

    await deleteReceiptImage('https://example.com/other.jpg');

    expect(remove).not.toHaveBeenCalled();
  });
});
