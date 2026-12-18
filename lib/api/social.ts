import { supabase } from '@/lib/supabase';
import {
  demoCreatePost,
  demoCreatePostComment,
  demoDeletePostComment,
  demoMyPostLikes,
  demoPostComments,
  demoRecentPosts,
  demoSetPostLike,
  isDemoMode,
} from '@/lib/demo';
import { commentBody } from '@/lib/comments';
import { Post, PostComment } from '@/types';
import { withOfflineCache } from '@/lib/api/cache';

type PostRow = Post & {
  author?: { display_name?: string | null } | { display_name?: string | null }[] | null;
};

function attachAuthor(row: PostRow): Post {
  const joined = Array.isArray(row.author) ? row.author[0] : row.author;
  const name = typeof joined?.display_name === 'string' ? joined.display_name.trim() : '';
  const { author: _author, ...post } = row;
  if (!name) return post;
  return { ...post, author_name: name };
}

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
        .select(
          'id, user_id, receipt_id, caption, image_url, calories_per_dollar, likes_count, comments_count, created_at, author:users!posts_user_id_fkey(display_name)'
        )
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return ((data ?? []) as PostRow[]).map(attachAuthor);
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

/** Comments on one community post, oldest first. */
export async function fetchPostComments(postId: string): Promise<PostComment[]> {
  if (isDemoMode()) return demoPostComments(postId);
  try {
    const { data, error } = await supabase
      .from('post_comments')
      .select('id, post_id, user_id, body, display_name, created_at')
      .eq('post_id', postId)
      .order('created_at', { ascending: true })
      .limit(30);
    if (error) throw error;
    return (data ?? []) as PostComment[];
  } catch (error) {
    throw new Error(
      `Failed to fetch comments: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Add a comment. The database stores the author's current display name
 * and recounts posts.comments_count.
 */
export async function createPostComment(
  userId: string,
  postId: string,
  body: string
): Promise<PostComment> {
  const text = commentBody(body);
  if (!text) throw new Error('Failed to create comment: comment body required');
  if (isDemoMode()) return demoCreatePostComment(userId, postId, text);
  try {
    const { data, error } = await supabase
      .from('post_comments')
      .insert({ user_id: userId, post_id: postId, body: text })
      .select('id, post_id, user_id, body, display_name, created_at')
      .single();
    if (error) throw error;
    return data as PostComment;
  } catch (error) {
    throw new Error(
      `Failed to create comment: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Remove the signed-in diner's comment. */
export async function deleteOwnPostComment(userId: string, commentId: string): Promise<void> {
  if (isDemoMode()) {
    demoDeletePostComment(userId, commentId);
    return;
  }
  try {
    const { error } = await supabase
      .from('post_comments')
      .delete()
      .eq('id', commentId)
      .eq('user_id', userId);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to delete comment: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
