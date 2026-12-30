import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import { REVIEW_BODY_MAX, formatReviewSummary, type ReviewSummary } from '@/lib/reviews';
import { HiddenBadge } from '@/components/HiddenBadge';
import { isHidden } from '@/lib/moderation';
import { formatDate } from '@/lib/utils';
import type { RestaurantReview } from '@/types';

interface RestaurantReviewsProps {
  reviews: RestaurantReview[];
  summary: ReviewSummary;
  mine: RestaurantReview | null;
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onRetry: () => void;
  onLoadMore?: () => void;
  onSubmit: (rating: number, body: string) => void;
  onDelete: () => void;
  currentUserId?: string;
  onReport?: (review: RestaurantReview) => void;
  onAppeal?: (review: RestaurantReview) => void;
  onOpenAuthor?: (userId: string) => void;
}

const STARS = [1, 2, 3, 4, 5];

export function RestaurantReviews({
  reviews,
  summary,
  mine,
  isLoading,
  isSaving,
  error,
  hasMore = false,
  isLoadingMore = false,
  onRetry,
  onLoadMore,
  onSubmit,
  onDelete,
  currentUserId,
  onReport,
  onAppeal,
  onOpenAuthor,
}: RestaurantReviewsProps) {
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [body, setBody] = useState(mine?.body ?? '');

  useEffect(() => {
    setRating(mine?.rating ?? 0);
    setBody(mine?.body ?? '');
  }, [mine?.id, mine?.rating, mine?.body]);

  const renderReview = ({ item }: { item: RestaurantReview }) => (
    <View style={styles.review} testID={`review-${item.id}`}>
      <TouchableOpacity
        testID={`review-author-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.display_name || 'diner'} profile`}
        disabled={!onOpenAuthor || !item.user_id}
        onPress={() => {
          if (item.user_id) onOpenAuthor?.(item.user_id);
        }}
        style={styles.author}
      >
        <Text style={styles.reviewMeta}>
          {item.display_name || 'Diner'}, {item.rating} of 5
        </Text>
      </TouchableOpacity>
      {item.body ? <Text style={styles.reviewBody}>{item.body}</Text> : null}
      <Text style={styles.reviewDate}>{formatDate(item.created_at)}</Text>
      {isHidden(item.hidden_at) ? <HiddenBadge testID={`review-hidden-${item.id}`} /> : null}
      {onAppeal && isHidden(item.hidden_at) && item.user_id === currentUserId ? (
        <TouchableOpacity
          testID={`review-appeal-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel="Appeal hidden review"
          style={styles.author}
          onPress={() => onAppeal(item)}
        >
          <Text style={styles.deleteText}>Appeal</Text>
        </TouchableOpacity>
      ) : null}
      {onReport && item.user_id !== currentUserId ? (
        <TouchableOpacity
          testID={`review-report-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel="Report review"
          style={styles.author}
          onPress={() => onReport(item)}
        >
          <Text style={styles.deleteText}>Report</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={styles.card} testID="restaurant-reviews">
      <Text style={styles.title}>Reviews</Text>
      {isLoading ? <ActivityIndicator color={COLORS.white} /> : null}
      {error ? (
        <View style={styles.errorBlock}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={onRetry} style={styles.retryButton} testID="reviews-retry">
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {!isLoading && !error ? (
        <Text style={styles.summary} testID="reviews-summary">
          {formatReviewSummary(summary)}
        </Text>
      ) : null}
      {!isLoading && !error && summary.count > 0 ? (
        <View style={styles.distribution} testID="reviews-distribution">
          {([5, 4, 3, 2, 1] as const).map((star) => (
            <Text
              key={star}
              style={styles.distributionItem}
              numberOfLines={1}
              accessibilityLabel={`${star} ${star === 1 ? 'star' : 'stars'} ${summary.distribution?.[star] ?? 0}`}
            >
              {`${star}: ${summary.distribution?.[star] ?? 0}`}
            </Text>
          ))}
        </View>
      ) : null}

      <FlatList
        data={STARS}
        horizontal
        scrollEnabled={false}
        keyExtractor={(star) => String(star)}
        renderItem={({ item: star }) => (
          <TouchableOpacity
            testID={`review-star-${star}`}
            onPress={() => setRating(star)}
            disabled={isSaving}
            accessibilityRole="button"
            accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`}
            style={styles.starButton}
          >
            <Text style={[styles.star, star <= rating ? styles.starOn : styles.starOff]}>{star}</Text>
          </TouchableOpacity>
        )}
      />

      <TextInput
        testID="review-body"
        style={styles.input}
        placeholder="How was the value?"
        placeholderTextColor={COLORS.gray400}
        value={body}
        onChangeText={setBody}
        editable={!isSaving}
        maxLength={REVIEW_BODY_MAX}
        multiline
      />

      <TouchableOpacity
        testID="review-submit"
        style={[styles.submit, (isSaving || rating < 1) && styles.disabled]}
        disabled={isSaving || rating < 1}
        onPress={() => onSubmit(rating, body)}
      >
        <Text style={styles.submitText}>{mine ? 'Update review' : 'Post review'}</Text>
      </TouchableOpacity>

      {mine ? (
        <TouchableOpacity testID="review-delete" onPress={onDelete} disabled={isSaving}>
          <Text style={styles.deleteText}>Remove review</Text>
        </TouchableOpacity>
      ) : null}

      {reviews.length > 0 ? (
        <FlatList
          data={reviews}
          keyExtractor={(item) => item.id}
          renderItem={renderReview}
          scrollEnabled={false}
        />
      ) : null}
      {isLoadingMore ? <ActivityIndicator color={COLORS.white} /> : null}
      {hasMore && onLoadMore ? (
        <TouchableOpacity testID="reviews-load-more" onPress={onLoadMore} disabled={isLoadingMore}>
          <Text style={styles.retryText}>More reviews</Text>
        </TouchableOpacity>
      ) : null}
      {!hasMore && reviews.length > 0 ? (
        <Text testID="reviews-end" style={styles.reviewDate}>
          No more reviews
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  summary: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  distribution: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.xs,
  },
  distributionItem: {
    flex: 1,
    color: COLORS.gray200,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  errorBlock: {
    gap: THEME.spacing.sm,
  },
  errorText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  retryButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  retryText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  starButton: {
    minWidth: THEME.minTouch,
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: THEME.spacing.sm,
  },
  star: {
    fontSize: THEME.fonts.xl,
  },
  starOn: {
    color: COLORS.good,
  },
  starOff: {
    color: COLORS.gray600,
  },
  input: {
    backgroundColor: COLORS.gray900,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    minHeight: THEME.spacing.xxl,
  },
  submit: {
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingVertical: THEME.spacing.sm,
    alignItems: 'center',
  },
  submitText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  disabled: {
    opacity: 0.6,
  },
  deleteText: {
    color: COLORS.poor,
    fontSize: THEME.fonts.sm,
  },
  review: {
    paddingTop: THEME.spacing.sm,
    gap: THEME.spacing.xs,
  },
  author: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  reviewMeta: {
    color: COLORS.link,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  reviewBody: {
    color: COLORS.gray200,
    fontSize: THEME.fonts.base,
  },
  reviewDate: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
});
