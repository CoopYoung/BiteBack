import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}

const url = required('EXPO_PUBLIC_SUPABASE_URL');
const anonKey = required('EXPO_PUBLIC_SUPABASE_ANON_KEY');
const serviceKey = required('SUPABASE_SERVICE_ROLE_KEY');

export const service = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

export interface TestUser {
  id: string;
  email: string;
  password: string;
  username: string;
  client: SupabaseClient;
}

let sequence = 0;

export async function createTestUser(city?: string): Promise<TestUser> {
  sequence += 1;
  const username = `u${Date.now().toString(36)}${sequence}`;
  const email = `${username}@biteback.test`;
  const password = 'password123';
  const client = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await client.auth.signUp({ email, password });
  if (error || !data.user || !data.session) {
    throw new Error(`signUp failed: ${error?.message ?? 'no session returned'}`);
  }

  const { error: profileError } = await client.from('users').insert({
    id: data.user.id,
    username,
    display_name: username,
    city: city ?? null,
  });
  if (profileError?.code === '23505' || (profileError?.message ?? '').includes('duplicate key')) {
    const { error: updateError } = await client
      .from('users')
      .update({ username, display_name: username, city: city ?? null })
      .eq('id', data.user.id);
    if (updateError) {
      throw new Error(`profile update failed: ${updateError.message}`);
    }
  } else if (profileError) {
    throw new Error(`profile insert failed: ${profileError.message}`);
  }

  return {
    id: data.user.id,
    email,
    password,
    username,
    client,
  };
}

/** Point the shared lib/api.ts client at this user. */
export async function useApiAs(user: TestUser): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error) {
    throw new Error(`api sign-in failed: ${error.message}`);
  }
}

export async function signOutApi(): Promise<void> {
  await supabase.auth.signOut();
}

export async function removeUser(id: string): Promise<void> {
  await service.from('users').delete().eq('id', id);
  await service.auth.admin.deleteUser(id);
}
