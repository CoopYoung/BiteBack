import { supabase } from '@/lib/supabase';
import { demoCreatePost, demoMyPostLikes, demoRecentPosts, demoSetPostLike, isDemoMode } from '@/lib/demo';
import { Post } from '@/types';
import { withOfflineCache } from '@/lib/api/cache';

/**
 * Publish a score so share-count badges can be awarded.
 */
export async function createPost(
  userId: string,
  params: { receiptId?: string; caption: string; imageUrl?: string }
): Promise<Post> {
  if (isDemoMode()) return demoCreatePost(userId, params);
  try {
    const { data, error } = await supabase
      .from('posts')
      .insert({
        user_id: userId,
        receipt_id: params.receiptId ?? null,
        caption: params.caption,
        image_url: params.imageUrl ?? null,
      })
      .select()
      .single();

    if (error) throw error;
    return data as Post;
  } catch (error) {
    throw new Error(
      `Failed to create post: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Recent community posts. Falls back to the AsyncStorage cache.
 */
export async function fetchRecentPosts(limit: number = 20): Promise<Post[]> {
  if (isDemoMode()) return demoRecentPosts(limit);
  const cacheKey = `cache:posts:${limit}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase
        .from('posts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return (data ?? []) as Post[];
    },
    'Failed to fetch posts',
  );
}

/** Post ids the signed-in diner has liked. */
export async function fetchMyPostLikes(userId: string): Promise<string[]> {
  if (isDemoMode()) return demoMyPostLikes(userId);
  try {
    const { data, error } = await supabase
      .from('post_likes')
      .select('post_id')
      .eq('user_id', userId);
    if (error) throw error;
    return (data ?? []).map((row) => String((row as { post_id: string }).post_id));
  } catch (error) {
    throw new Error(
      `Failed to fetch likes: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Like or unlike a community post. A second like is a no-op.
 * The posts.likes_count column is updated by the database.
 */
export async function setPostLike(userId: string, postId: string, liked: boolean): Promise<void> {
  if (isDemoMode()) {
    demoSetPostLike(userId, postId, liked);
    return;
  }
  try {
    if (liked) {
      const { error } = await supabase.from('post_likes').insert({
        user_id: userId,
        post_id: postId,
      });
      const duplicate = (error as { code?: string } | null)?.code === '23505';
      if (error && !duplicate) throw error;
      return;
    }
    const { error } = await supabase
      .from('post_likes')
      .delete()
      .eq('user_id', userId)
      .eq('post_id', postId);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update like: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
