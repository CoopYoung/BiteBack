import '../__mocks__/supabase-module-mock';
import { mockSupabase } from '../__mocks__/supabase';
import { resolveReceiptImageUrl, retryReceiptPhoto, storeReceiptPhoto } from '@/lib/api';

jest.mock('@/lib/services/receipt', () => ({
  createDraftReceipt: jest.fn(),
}));

jest.mock('@/lib/services/storage', () => ({
  uploadReceiptImage: jest.fn(),
}));

import { createDraftReceipt } from '@/lib/services/receipt';
import { uploadReceiptImage } from '@/lib/services/storage';

describe('storeReceiptPhoto', () => {
  beforeEach(() => {
    (createDraftReceipt as jest.Mock).mockResolvedValue('receipt-1');
    (uploadReceiptImage as jest.Mock).mockReset();
  });

  it('returns the draft and the stored object key', async () => {
    (uploadReceiptImage as jest.Mock).mockResolvedValue('user-1/receipt-1/original.jpg');

    await expect(storeReceiptPhoto('user-1', 'file:///meal.jpg')).resolves.toEqual({
      receiptId: 'receipt-1',
      imagePath: 'user-1/receipt-1/original.jpg',
    });
    expect(uploadReceiptImage).toHaveBeenCalledWith('user-1', 'receipt-1', 'file:///meal.jpg');
  });

  it('keeps the draft when the upload fails', async () => {
    (uploadReceiptImage as jest.Mock).mockRejectedValue(new Error('offline'));

    await expect(storeReceiptPhoto('user-1', 'file:///meal.jpg')).resolves.toEqual({
      receiptId: 'receipt-1',
      imagePath: null,
    });
  });

  it('surfaces a draft insert failure', async () => {
    (createDraftReceipt as jest.Mock).mockRejectedValue(new Error('RLS violation'));

    await expect(storeReceiptPhoto('user-1', 'file:///meal.jpg')).rejects.toThrow(
      'Failed to store receipt photo: RLS violation'
    );
  });
});

describe('retryReceiptPhoto', () => {
  it('uploads onto an existing receipt', async () => {
    (uploadReceiptImage as jest.Mock).mockResolvedValue('user-1/receipt-1/original.jpg');

    await expect(retryReceiptPhoto('user-1', 'receipt-1', 'file:///meal.jpg')).resolves.toBe(
      'user-1/receipt-1/original.jpg'
    );
  });

  it('wraps a second upload failure', async () => {
    (uploadReceiptImage as jest.Mock).mockRejectedValue(new Error('quota'));

    await expect(retryReceiptPhoto('user-1', 'receipt-1', 'file:///meal.jpg')).rejects.toThrow(
      'Failed to store receipt photo: quota'
    );
  });
});

describe('resolveReceiptImageUrl', () => {
  it('returns the signed URL for a stored photo', async () => {
    mockSupabase.storage.from.mockReturnValue({
      createSignedUrl: jest.fn().mockResolvedValue({
        data: { signedUrl: 'https://signed.example/photo' },
        error: null,
      }),
    });

    await expect(
      resolveReceiptImageUrl('user-1/receipt-1/original.jpg')
    ).resolves.toBe('https://signed.example/photo');
  });

  it('rejects a path that is not a receipt photo', async () => {
    await expect(resolveReceiptImageUrl('file:///meal.jpg')).rejects.toThrow(
      'Receipt photo is not in storage'
    );
  });
});
