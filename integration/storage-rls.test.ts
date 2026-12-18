import { createClient } from '@supabase/supabase-js';
import { deleteOwnAccount, deleteOwnReceipt } from '@/lib/api';
import { RECEIPT_IMAGE_BUCKET } from '@/lib/receiptImage';
import { getReceiptImageUrl, saveReceiptImageBytes } from '@/lib/receiptImageStore';
import { createDraftReceipt, deleteReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07,
  0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27,
  0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34,
  0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b,
  0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x7f, 0xff, 0xd9,
]);

function jpegBytes(): ArrayBuffer {
  return new Uint8Array(JPEG).buffer;
}

describe('receipt image storage policies', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the owner store and read a private photo, and blocks everyone else', async () => {
    const owner = await createTestUser('Austin');
    const stranger = await createTestUser('Austin');
    created.push(owner, stranger);
    await useApiAs(owner);

    const receiptId = await createDraftReceipt(owner.id, 'file:///local-only.jpg');
    const path = await saveReceiptImageBytes(owner.id, receiptId, jpegBytes(), 'jpg');
    expect(path).toBe(`${owner.id}/${receiptId}/original.jpg`);

    const { data: row } = await owner.client
      .from('receipts')
      .select('image_url')
      .eq('id', receiptId)
      .single();
    expect(row?.image_url).toBe(path);

    const signed = await getReceiptImageUrl(path);
    const downloaded = await fetch(signed);
    expect(downloaded.ok).toBe(true);

    const { data: publicUrl } = service.storage.from(RECEIPT_IMAGE_BUCKET).getPublicUrl(path);
    const anonymous = await fetch(publicUrl.publicUrl);
    expect(anonymous.ok).toBe(false);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: anonFile, error: anonError } = await anon.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .download(path);
    expect(anonFile).toBeNull();
    expect(anonError).not.toBeNull();

    const { data: strangerFile, error: strangerError } = await stranger.client.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .download(path);
    expect(strangerFile).toBeNull();
    expect(strangerError).not.toBeNull();

    await useApiAs(stranger);
    await expect(saveReceiptImageBytes(owner.id, receiptId, jpegBytes(), 'jpg')).rejects.toThrow(
      /Failed to upload image/
    );
  });

  it('removes the photo when that receipt is deleted and leaves other photos', async () => {
    const owner = await createTestUser();
    created.push(owner);
    await useApiAs(owner);

    const firstId = await createDraftReceipt(owner.id);
    const secondId = await createDraftReceipt(owner.id);
    const firstPath = await saveReceiptImageBytes(owner.id, firstId, jpegBytes(), 'jpg');
    const secondPath = await saveReceiptImageBytes(owner.id, secondId, jpegBytes(), 'png');

    await deleteReceipt(firstId);

    const { data: firstFolder } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(`${owner.id}/${firstId}`);
    expect(firstFolder ?? []).toEqual([]);

    const { data: secondFolder } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(`${owner.id}/${secondId}`);
    expect(secondFolder?.map((file) => file.name)).toContain('original.png');

    const { data: stillSigned, error: signedError } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .createSignedUrl(secondPath, 60);
    expect(signedError).toBeNull();
    expect(stillSigned?.signedUrl).toContain('original.png');
    expect(firstPath.endsWith('/original.jpg')).toBe(true);
  });

  it('lets only the owner delete an unfinished draft and its photo', async () => {
    const owner = await createTestUser();
    const stranger = await createTestUser();
    created.push(owner, stranger);
    await useApiAs(owner);

    const receiptId = await createDraftReceipt(owner.id);
    const path = await saveReceiptImageBytes(owner.id, receiptId, jpegBytes(), 'jpg');

    const { data: hidden } = await stranger.client
      .from('receipts')
      .select('id')
      .eq('id', receiptId);
    expect(hidden).toEqual([]);

    const { data: strangerDelete } = await stranger.client
      .from('receipts')
      .delete()
      .eq('id', receiptId)
      .select('id');
    expect(strangerDelete ?? []).toEqual([]);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: anonDelete } = await anon
      .from('receipts')
      .delete()
      .eq('id', receiptId)
      .select('id');
    expect(anonDelete ?? []).toEqual([]);

    await stranger.client.storage.from(RECEIPT_IMAGE_BUCKET).remove([path]);
    const { data: stillStored } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(`${owner.id}/${receiptId}`);
    expect(stillStored?.map((file) => file.name)).toContain('original.jpg');

    const { data: row } = await owner.client
      .from('receipts')
      .select('id')
      .eq('id', receiptId)
      .single();
    expect(row?.id).toBe(receiptId);

    await deleteOwnReceipt(receiptId);

    const { data: gone } = await owner.client.from('receipts').select('id').eq('id', receiptId);
    expect(gone).toEqual([]);
    const { data: folder } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(`${owner.id}/${receiptId}`);
    expect(folder ?? []).toEqual([]);
  });

  it('removes the photo when the account is deleted', async () => {
    const owner = await createTestUser();
    created.push(owner);
    await useApiAs(owner);

    const receiptId = await createDraftReceipt(owner.id);
    await saveReceiptImageBytes(owner.id, receiptId, jpegBytes(), 'jpg');

    await deleteOwnAccount();

    const { data: folder } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(owner.id);
    expect(folder ?? []).toEqual([]);
  });

  it('removes more receipt folders than one storage list page', async () => {
    const owner = await createTestUser();
    created.push(owner);
    const bytes = jpegBytes();
    const folderCount = 101;
    for (let start = 0; start < folderCount; start += 20) {
      const batch = Array.from(
        { length: Math.min(20, folderCount - start) },
        (_, offset) => start + offset
      );
      await Promise.all(
        batch.map((index) =>
          owner.client.storage.from(RECEIPT_IMAGE_BUCKET).upload(
            `${owner.id}/folder-${index}/original.jpg`,
            bytes,
            { contentType: 'image/jpeg', upsert: true }
          )
        )
      );
    }

    await useApiAs(owner);
    await deleteOwnAccount();

    const { data: folder, error } = await service.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(owner.id, { limit: 200 });
    expect(error).toBeNull();
    expect(folder ?? []).toEqual([]);
  }, 120000);
});
