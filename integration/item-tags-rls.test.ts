import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, type TestUser } from './helpers';

describe('item tag vote policies', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('counts one vote per diner and keeps votes private', async () => {
    const ada = await createTestUser();
    const nia = await createTestUser();
    created.push(ada, nia);

    const { data: first, error: firstError } = await ada.client
      .from('item_tag_votes')
      .insert({
        user_id: ada.id,
        item_name: ' Taco ',
        restaurant_name: 'Taco Bell',
        tag: 'Spicy',
        vote: 1,
      })
      .select('item_name, restaurant_name, tag')
      .single();
    expect(firstError).toBeNull();
    expect(first).toEqual({
      item_name: 'taco',
      restaurant_name: 'taco bell',
      tag: 'spicy',
    });

    const { error: duplicate } = await ada.client.from('item_tag_votes').insert({
      user_id: ada.id,
      item_name: 'taco',
      restaurant_name: 'taco bell',
      tag: 'spicy',
      vote: 1,
    });
    expect(duplicate).not.toBeNull();

    const { data: afterAda, error: adaTallyError } = await nia.client
      .from('item_tag_tallies')
      .select('up_votes, down_votes')
      .eq('item_name', 'taco')
      .eq('restaurant_name', 'taco bell')
      .eq('tag', 'spicy')
      .single();
    expect(adaTallyError).toBeNull();
    expect(afterAda).toEqual({ up_votes: 1, down_votes: 0 });

    const { error: niaVoteError } = await nia.client.from('item_tag_votes').insert({
      user_id: nia.id,
      item_name: 'taco',
      restaurant_name: 'taco bell',
      tag: 'spicy',
      vote: 1,
    });
    expect(niaVoteError).toBeNull();

    const { data: afterBoth } = await ada.client
      .from('item_tag_tallies')
      .select('up_votes')
      .eq('item_name', 'taco')
      .eq('tag', 'spicy')
      .single();
    expect(afterBoth?.up_votes).toBe(2);

    const { data: hiddenVotes } = await ada.client
      .from('item_tag_votes')
      .select('id')
      .eq('user_id', nia.id);
    expect(hiddenVotes).toEqual([]);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: publicTally, error: publicError } = await anon
      .from('item_tag_tallies')
      .select('up_votes')
      .eq('tag', 'spicy');
    expect(publicError).toBeNull();
    expect(publicTally).toEqual([{ up_votes: 2 }]);

    const { error: anonVote } = await anon.from('item_tag_votes').insert({
      user_id: ada.id,
      item_name: 'taco',
      restaurant_name: 'taco bell',
      tag: 'fresh',
      vote: 1,
    });
    expect(anonVote).not.toBeNull();
  });
});