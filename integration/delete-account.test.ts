import { deleteOwnAccount } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('delete_own_account', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('deletes the caller and leaves other accounts in place', async () => {
    const owner = await createTestUser('Austin');
    const bystander = await createTestUser('Austin');
    created.push(owner, bystander);
    await useApiAs(owner);

    const receiptId = await createDraftReceipt(owner.id, 'file:///gone.jpg');

    await deleteOwnAccount();

    const { data: profiles } = await service.from('users').select('id').eq('id', owner.id);
    expect(profiles).toEqual([]);

    const { data: receipts } = await service
      .from('receipts')
      .select('id')
      .eq('id', receiptId);
    expect(receipts).toEqual([]);

    const { data: authUser, error: authError } = await service.auth.admin.getUserById(owner.id);
    expect(authUser.user).toBeNull();
    expect(authError).not.toBeNull();

    const { data: stillThere } = await service
      .from('users')
      .select('id')
      .eq('id', bystander.id)
      .single();
    expect(stillThere?.id).toBe(bystander.id);
  });

  it('rejects an anonymous call', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const { error } = await anon.rpc('delete_own_account');
    expect(error).not.toBeNull();
  });
});
