import { supabase } from '@/lib/supabase';
import { ItemTag, ItemTagTally, ItemTagVote } from '@/types';
import { withOfflineCache } from '@/lib/api/cache';
import { isValidTag, normalizeTag, type TagVoteValue } from '@/lib/tags';
import { restaurantKey } from '@/lib/restaurantKeys';
import { assertAllowedUserText } from '@/lib/contentFilter';
import {
  demoCreateItemTag,
  demoFetchItemTagContext,
  demoSetItemTagVote,
  isDemoMode,
} from '@/lib/demo';

export interface ItemTagContext {
  tags: ItemTag[];
  tallies: ItemTagTally[];
  votes: ItemTagVote[];
}

/**
 * Tags on the receipt's line items, the crowd tally for those dishes,
 * and the signed-in user's votes.
 */
export async function fetchItemTagContext(
  restaurantName: string,
  lineItems: Array<{ id: string; itemName: string }>,
  userId?: string
): Promise<ItemTagContext> {
  const ids = lineItems.map((item) => item.id).filter((id) => id.length > 0);
  if (ids.length === 0) {
    return { tags: [], tallies: [], votes: [] };
  }
  if (isDemoMode()) return demoFetchItemTagContext(restaurantName, lineItems, userId);

  const itemNames = [...new Set(lineItems.map((item) => normalizeTag(item.itemName)).filter(Boolean))];
  const restaurant = restaurantKey(restaurantName);
  const cacheKey = `cache:item-tags:${userId ?? 'anon'}:${restaurant}:${[...ids].sort().join(',')}`;

  return withOfflineCache(
    cacheKey,
    async () => {
      const { data: tagRows, error: tagError } = await supabase
        .from('item_tags')
        .select('*')
        .in('line_item_id', ids);
      if (tagError) throw tagError;

      const tags = (tagRows ?? []) as ItemTag[];

      let tallies: ItemTagTally[] = [];
      if (itemNames.length > 0) {
        const { data, error } = await supabase
          .from('item_tag_tallies')
          .select('*')
          .eq('restaurant_name', restaurant)
          .in('item_name', itemNames);
        if (error) throw error;
        tallies = (data ?? []) as ItemTagTally[];
      }

      let votes: ItemTagVote[] = [];
      if (userId && itemNames.length > 0) {
        const { data, error } = await supabase
          .from('item_tag_votes')
          .select('*')
          .eq('user_id', userId)
          .eq('restaurant_name', restaurant)
          .in('item_name', itemNames);
        if (error) throw error;
        votes = (data ?? []) as ItemTagVote[];
      }

      return { tags, tallies, votes };
    },
    'Failed to fetch item tags',
  );
}

/**
 * Add a tag on the diner's own line item. A repeat insert returns the existing row.
 */
export async function createItemTag(lineItemId: string, tag: string): Promise<ItemTag> {
  const normalized = normalizeTag(tag);
  if (!isValidTag(normalized)) {
    throw new Error('Failed to add tag: use 1 to 24 characters');
  }
  assertAllowedUserText(normalized);
  if (isDemoMode()) return demoCreateItemTag(lineItemId, normalized);

  try {
    const { data, error } = await supabase
      .from('item_tags')
      .insert({
        line_item_id: lineItemId,
        tag: normalized,
        up_votes: 0,
        down_votes: 0,
      })
      .select()
      .single();

    if (!error) return data as ItemTag;

    const { data: existing, error: existingError } = await supabase
      .from('item_tags')
      .select('*')
      .eq('line_item_id', lineItemId)
      .eq('tag', normalized)
      .maybeSingle();

    if (existingError) throw existingError;
    if (!existing) throw error;
    return existing as ItemTag;
  } catch (error) {
    throw new Error(
      `Failed to add tag: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Set, change, or clear the signed-in user's vote for a dish at a restaurant.
 * One row per diner, dish, and tag. Zero deletes it. The tally trigger
 * counts distinct diners after locking the tally row.
 */
export async function setItemTagVote(input: {
  userId: string;
  restaurantName: string;
  itemName: string;
  tag: string;
  vote: TagVoteValue;
}): Promise<void> {
  const itemName = normalizeTag(input.itemName);
  const restaurantName = restaurantKey(input.restaurantName);
  const tag = normalizeTag(input.tag);
  if (!itemName || !isValidTag(tag)) {
    throw new Error('Failed to save tag vote: use 1 to 24 characters');
  }
  assertAllowedUserText(tag);
  if (isDemoMode()) {
    demoSetItemTagVote({ ...input, itemName, restaurantName, tag });
    return;
  }

  try {
    if (input.vote === 0) {
      const { error } = await supabase
        .from('item_tag_votes')
        .delete()
        .eq('user_id', input.userId)
        .eq('restaurant_name', restaurantName)
        .eq('item_name', itemName)
        .eq('tag', tag);
      if (error) throw error;
      return;
    }

    const { error } = await supabase.from('item_tag_votes').upsert(
      {
        user_id: input.userId,
        restaurant_name: restaurantName,
        item_name: itemName,
        tag,
        vote: input.vote,
      },
      { onConflict: 'user_id,item_name,restaurant_name,tag' }
    );
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to save tag vote: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
