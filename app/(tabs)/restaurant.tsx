import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Icon } from '@/components/Icon';
import { EmptyState } from '@/components/EmptyState';
import { BeTheFirst } from '@/components/BeTheFirst';
import { useAuth } from '@/contexts/AuthContext';
import { PriceOutlook } from '@/components/PriceOutlook';
import { RestaurantReviews } from '@/components/RestaurantReviews';
import {
  deleteRestaurantReview,
  fetchPriceOutlookData,
  fetchReceiptHistory,
  fetchRestaurantFavorites,
  fetchRestaurantReviews,
  fetchRestaurantSpots,
  fetchRestaurantRatingSummary,
  fetchItemRatingSummaries,
  fetchRestaurantBitterScore,
  fetchItemBitterScores,
  fetchRestaurantSparkline,
  saveRestaurantReview,
  setRestaurantFavorite,
  submitContentReport,
  type RestaurantReviewBundle,
  type TimeIdCursor,
  type ItemRatingSummary,
  type RatingSummary,
  type BitterScore,
} from '@/lib/api';
import { RatingChips } from '@/components/RatingChips';
import { BitterScaleBadge, BitterScaleBreakdown } from '@/components/BitterScaleBadge';
import { ScoreInfoSheet } from '@/components/ScoreInfoSheet';
import { ScreenHeader } from '@/components/ScreenHeader';
import { VerdictCard } from '@/components/VerdictCard';
import { ScoreSparkline } from '@/components/ScoreSparkline';
import { emptyRatingSummary } from '@/lib/ratings';
import { ReportSheet } from '@/components/ReportSheet';
import { CalorieEstimateNotice } from '@/components/CalorieEstimateNotice';
import { showAlert } from '@/lib/alert';
import { showToast } from '@/lib/toast';
import { ListSkeleton } from '@/components/ListSkeleton';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { writeFailureMessage } from '@/lib/writeErrors';
import { canShowCrowdScore } from '@/lib/coldStart';
import { buildRestaurantTrend, type PriceTrend } from '@/lib/prices';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { matchRestaurantCrowd, type RestaurantCrowd } from '@/lib/restaurants';
import { asNumber, formatCurrency, formatDate, getScoreColor } from '@/lib/utils';
import type { ContentReportReason, Receipt, RestaurantReview } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const VISIT_LIMIT = 20;

function cursorFrom(row: { id: string; created_at: string }): TimeIdCursor {
  return { id: row.id, createdAt: row.created_at };
}

function routeParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ?? '';
}

export default function RestaurantScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ name?: string; city?: string }>();
  const name = routeParam(params.name);
  const city = routeParam(params.city);

  const [crowd, setCrowd] = useState<RestaurantCrowd | null>(null);
  const [crowdError, setCrowdError] = useState<string | null>(null);
  const [isLoadingCrowd, setIsLoadingCrowd] = useState(true);
  const [visits, setVisits] = useState<Receipt[]>([]);
  const [visitError, setVisitError] = useState<string | null>(null);
  const [isLoadingVisits, setIsLoadingVisits] = useState(true);
  const [reviewBundle, setReviewBundle] = useState<RestaurantReviewBundle | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [isLoadingReviews, setIsLoadingReviews] = useState(true);
  const [isLoadingMoreReviews, setIsLoadingMoreReviews] = useState(false);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  const [isSavingReview, setIsSavingReview] = useState(false);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const [reportReview, setReportReview] = useState<RestaurantReview | null>(null);
  const reviewCursor = useRef<TimeIdCursor | null>(null);
  const REVIEW_PAGE = 20;
  const [restaurantTrend, setRestaurantTrend] = useState<PriceTrend | null>(null);
  const [outlookError, setOutlookError] = useState<string | null>(null);
  const [isLoadingOutlook, setIsLoadingOutlook] = useState(true);
  const [outlookAttempt, setOutlookAttempt] = useState(0);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isSavingFavorite, setIsSavingFavorite] = useState(false);
  const [ratingSummary, setRatingSummary] = useState<RatingSummary>(emptyRatingSummary());
  const [itemSummaries, setItemSummaries] = useState<ItemRatingSummary[]>([]);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [isLoadingRatings, setIsLoadingRatings] = useState(true);
  const [ratingAttempt, setRatingAttempt] = useState(0);
  const [bitterScore, setBitterScore] = useState<BitterScore | null>(null);
  const [itemBitterScores, setItemBitterScores] = useState<BitterScore[]>([]);
  const [bitterError, setBitterError] = useState<string | null>(null);
  const [isLoadingBitter, setIsLoadingBitter] = useState(true);
  const [bitterAttempt, setBitterAttempt] = useState(0);
  const [sparkline, setSparkline] = useState<(number | null)[]>([]);
  const [isScoreInfoOpen, setIsScoreInfoOpen] = useState(false);

  const loadFavorite = useCallback(async () => {
    if (!user?.id || name.length < 2) return;
    try {
      const favorites = await fetchRestaurantFavorites(user.id);
      setIsFavorite(favorites.some((favorite) => favorite.restaurant_key === restaurantKey(name)));
    } catch {
      setIsFavorite(false);
    }
  }, [name, user?.id]);

  useEffect(() => {
    void loadFavorite();
  }, [loadFavorite]);

  const handleFavorite = useCallback(() => {
    if (!user?.id || name.length < 2 || isSavingFavorite) return;
    const next = !isFavorite;
    setIsSavingFavorite(true);
    void (async () => {
      try {
        await setRestaurantFavorite(user.id, name, next);
        setIsFavorite(next);
        showToast('success', next ? 'Saved restaurant' : 'Removed saved restaurant');
      } catch {
        showToast('error', 'Could not update this favorite');
      } finally {
        setIsSavingFavorite(false);
      }
    })();
  }, [isFavorite, isSavingFavorite, name, user?.id]);

  const loadCrowd = useCallback(async () => {
    if (name.length < 2) return;
    setIsLoadingCrowd(true);
    setCrowdError(null);
    try {
      const spots = await fetchRestaurantSpots({ city: city || user?.city });
      setCrowd(matchRestaurantCrowd(spots, name, city || user?.city));
    } catch {
      setCrowdError('Could not load the crowd score');
    } finally {
      setIsLoadingCrowd(false);
    }
  }, [name, city, user?.city]);

  const loadVisits = useCallback(async () => {
    if (!user?.id || name.length < 2) return;
    setIsLoadingVisits(true);
    setVisitError(null);
    try {
      const page = await fetchReceiptHistory(user.id, { query: name, limit: VISIT_LIMIT });
      const key = restaurantKey(name);
      setVisits(
        page.filter(
          (receipt) =>
            restaurantKey(receipt.restaurant_name) === key && asNumber(receipt.total) > 0,
        ),
      );
    } catch {
      setVisitError('Could not load your visits');
    } finally {
      setIsLoadingVisits(false);
    }
  }, [user?.id, name]);

  const loadReviews = useCallback(async () => {
    if (name.length < 2) return;
    setIsLoadingReviews(true);
    setReviewError(null);
    try {
      const bundle = await fetchRestaurantReviews(name, user?.id);
      setReviewBundle(bundle);
      setReviewsHasMore(bundle.reviews.length === REVIEW_PAGE);
      const last = bundle.reviews[bundle.reviews.length - 1];
      reviewCursor.current = last ? cursorFrom(last) : null;
    } catch {
      setReviewError('Could not load reviews');
    } finally {
      setIsLoadingReviews(false);
    }
  }, [name, user?.id]);

  const loadMoreReviews = useCallback(() => {
    if (!reviewsHasMore || isLoadingReviews || isLoadingMoreReviews || name.length < 2) return;
    setIsLoadingMoreReviews(true);
    void (async () => {
      try {
        const bundle = await fetchRestaurantReviews(name, user?.id, { cursor: reviewCursor.current });
        setReviewBundle((current) => {
          const seen = new Set((current?.reviews ?? []).map((review) => review.id));
          const reviews = [...(current?.reviews ?? []), ...bundle.reviews.filter((review) => !seen.has(review.id))];
          const last = reviews[reviews.length - 1];
          reviewCursor.current = last ? cursorFrom(last) : reviewCursor.current;
          return {
            reviews,
            summary: bundle.summary,
            mine: bundle.mine ?? current?.mine ?? null,
          };
        });
        setReviewsHasMore(bundle.reviews.length === REVIEW_PAGE);
      } catch {
        setReviewError('Could not load reviews');
      } finally {
        setIsLoadingMoreReviews(false);
      }
    })();
  }, [isLoadingMoreReviews, isLoadingReviews, name, reviewsHasMore, user?.id]);

  const loadRatings = useCallback(async () => {
    if (name.length < 2) return;
    setIsLoadingRatings(true);
    setRatingError(null);
    try {
      const cityArg = city || user?.city;
      const [summary, items] = await Promise.all([
        fetchRestaurantRatingSummary(name, cityArg),
        fetchItemRatingSummaries(name, cityArg),
      ]);
      setRatingSummary(summary);
      setItemSummaries(items);
    } catch {
      setRatingError('Could not load meal ratings');
    } finally {
      setIsLoadingRatings(false);
    }
  }, [name, city, user?.city]);

  const loadBitter = useCallback(async () => {
    if (name.length < 2) return;
    setIsLoadingBitter(true);
    setBitterError(null);
    try {
      const cityArg = city || user?.city;
      const [restaurantScore, items, weeks] = await Promise.all([
        fetchRestaurantBitterScore(name, cityArg),
        fetchItemBitterScores(name, cityArg),
        fetchRestaurantSparkline(name, cityArg).catch(() => [] as (number | null)[]),
      ]);
      setBitterScore(restaurantScore);
      setItemBitterScores(items);
      setSparkline(weeks);
    } catch {
      setBitterError('Could not load the score');
    } finally {
      setIsLoadingBitter(false);
    }
  }, [name, city, user?.city]);

  const loadOutlook = useCallback(async () => {
    if (name.length < 2) return;
    setIsLoadingOutlook(true);
    setOutlookError(null);
    try {
      const data = await fetchPriceOutlookData(name, city);
      setRestaurantTrend(buildRestaurantTrend(data.history, data.medians));
    } catch {
      setOutlookError('Could not load price trends');
    } finally {
      setIsLoadingOutlook(false);
    }
  }, [name, city]);

  useEffect(() => {
    void loadCrowd();
  }, [loadCrowd]);

  useEffect(() => {
    void loadVisits();
  }, [loadVisits]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews, reviewAttempt]);

  useEffect(() => {
    void loadOutlook();
  }, [loadOutlook, outlookAttempt]);

  useEffect(() => {
    void loadRatings();
  }, [loadRatings, ratingAttempt]);

  useEffect(() => {
    void loadBitter();
  }, [loadBitter, bitterAttempt]);

  const handleSaveReview = async (rating: number, body: string) => {
    if (!user?.id || name.length < 2) return;
    setIsSavingReview(true);
    try {
      await saveRestaurantReview({
        userId: user.id,
        restaurantName: name,
        city: city || user.city,
        rating,
        body,
        displayName: user.display_name || 'Diner',
        receiptId: visits[0]?.id,
      });
      setReviewAttempt((attempt) => attempt + 1);
    } catch {
      showAlert('Error', 'Could not save your review');
    } finally {
      setIsSavingReview(false);
    }
  };

  const handleDeleteReview = async () => {
    if (!user?.id || !reviewBundle?.mine) return;
    setIsSavingReview(true);
    try {
      await deleteRestaurantReview(reviewBundle.mine.id, user.id, name);
      setReviewAttempt((attempt) => attempt + 1);
    } catch {
      showAlert('Error', 'Could not remove your review');
    } finally {
      setIsSavingReview(false);
    }
  };

  const renderVisit = useCallback(
    ({ item }: { item: Receipt }) => {
      const score = asNumber(item.calories_per_dollar);
      return (
        <TouchableOpacity
          testID="restaurant-visit"
          style={styles.visit}
          onPress={() => router.push({ pathname: '/(tabs)/results', params: { receiptId: item.id } })}
        >
          <View style={styles.visitCopy}>
            <Text style={styles.visitDate}>{formatDate(item.created_at)}</Text>
            <Text style={styles.visitMeta}>{formatCurrency(item.total)}</Text>
          </View>
          <Text testID="restaurant-visit-score" style={[styles.visitScore, { color: getScoreColor(score) }]}>
            {score.toFixed(0)}
          </Text>
        </TouchableOpacity>
      );
    },
    [router],
  );

  const header = (
    <>
      <ScreenHeader
        title={name || 'Restaurant'}
        subtitle={crowd?.city || undefined}
        titleTestID="restaurant-page-name"
        onBack={() => router.back()}
        backTestID="restaurant-back"
        trailing={
          name.length < 2 ? null : (
            <TouchableOpacity
              testID="restaurant-favorite"
              onPress={handleFavorite}
              style={styles.favorite}
            >
              <Text style={styles.favoriteText}>{isFavorite ? 'Saved' : 'Save'}</Text>
            </TouchableOpacity>
          )
        }
      />
      {name.length < 2 ? null : (
        <TouchableOpacity
          testID="restaurant-compare"
          onPress={() =>
            router.push({
              pathname: '/(tabs)/compare',
              params: {
                mode: 'restaurants',
                r1: name,
                c1: city || crowd?.city || user?.city || '',
              },
            })
          }
          style={styles.compareButton}
          accessibilityRole="button"
          accessibilityLabel={`Compare ${name}`}
        >
          <Text style={styles.favoriteText}>Compare restaurants</Text>
        </TouchableOpacity>
      )}

      {name.length < 2 ? (
        <Text style={styles.empty}>Pick a restaurant from the map or a saved receipt.</Text>
      ) : (
        <>
          <View style={styles.scoreCard}>
            <SkeletonCrossfade
              loading={isLoadingBitter}
              skeleton={<ListSkeleton rows={2} testID="restaurant-score-skeleton" accessibilityLabel="Loading score" />}
              style={styles.scoreReveal}
              contentStyle={styles.scoreRevealContent}
            >
            {bitterError ? (
              <View style={styles.errorBlock}>
                <Text style={styles.error}>{bitterError}</Text>
                <TouchableOpacity
                  testID="restaurant-bitter-retry"
                  onPress={() => setBitterAttempt((attempt) => attempt + 1)}
                >
                  <Text style={styles.retry}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : bitterScore && canShowCrowdScore(bitterScore.sampleCount, bitterScore.confidence) ? (
              <>
                <View style={styles.scoreHero}>
                  <View style={styles.scoreInfoSpacer} />
                  <BitterScaleBadge score={bitterScore} testID="restaurant-bitter-scale" hero />
                  <TouchableOpacity
                    testID="restaurant-score-info"
                    accessibilityRole="button"
                    accessibilityLabel="How the score works"
                    onPress={() => setIsScoreInfoOpen(true)}
                    style={styles.scoreInfoButton}
                  >
                    <Icon name="info" size={20} color={COLORS.gray400} />
                  </TouchableOpacity>
                </View>
                <View style={styles.sparklineWrap}>
                  <ScoreSparkline points={sparkline} testID="restaurant-bitter-sparkline" />
                </View>
                <BitterScaleBreakdown score={bitterScore} testID="restaurant-bitter-breakdown" />
                <ScoreInfoSheet
                  visible={isScoreInfoOpen}
                  onClose={() => setIsScoreInfoOpen(false)}
                />
              </>
            ) : (
              <BeTheFirst
                testID="restaurant-be-first"
                title={
                  (ratingSummary.count > 0 || (bitterScore?.sampleCount ?? 0) > 0
                    ? 'Help score '
                    : 'Be the first to score ') + name
                }
                visitCount={visits.length}
                ratingCount={ratingSummary.count}
                sampleCount={bitterScore?.sampleCount ?? crowd?.scanCount ?? 0}
                onScan={() => router.push('/(tabs)/scan')}
                onRate={() => {
                  const latest = visits[0];
                  if (latest) {
                    router.push({ pathname: '/(tabs)/results', params: { receiptId: latest.id } });
                  } else {
                    router.push('/(tabs)/scan');
                  }
                }}
              />
            )}
            </SkeletonCrossfade>

            {isLoadingCrowd ? (
              <ActivityIndicator color={COLORS.white} />
            ) : crowdError ? (
              <View style={styles.errorBlock}>
                <Text style={styles.error}>{crowdError}</Text>
                <TouchableOpacity testID="restaurant-crowd-retry" onPress={() => { void loadCrowd(); }}>
                  <Text style={styles.retry}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : crowd ? (
              <View style={styles.valueBlock}>
                <Text testID="restaurant-crowd-score" style={styles.scoreSecondary}>
                  {crowd.bestScore.toFixed(0)}
                </Text>
                <Text style={styles.scoreLabel}>calories per dollar</Text>
                <CalorieEstimateNotice testID="restaurant-calorie-notice" />
                <Text testID="restaurant-scan-count" style={styles.meta}>
                  {crowd.scanCount === 1 ? '1 scored scan' : `${crowd.scanCount} scored scans`}
                </Text>
              </View>
            ) : (
              <Text testID="restaurant-crowd-empty" style={styles.empty}>
                No crowd score yet.
              </Text>
            )}
          </View>

          <VerdictCard
            userId={user?.id}
            restaurantName={name}
            city={city || user?.city}
          />

          <Text style={styles.sectionTitle}>Meal ratings</Text>
          {isLoadingRatings ? (
            <ActivityIndicator color={COLORS.white} />
          ) : ratingError ? (
            <View style={styles.errorBlock}>
              <Text style={styles.error}>{ratingError}</Text>
              <TouchableOpacity testID="restaurant-ratings-retry" onPress={() => setRatingAttempt((attempt) => attempt + 1)}>
                <Text style={styles.retry}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : ratingSummary.count === 0 ? (
            <EmptyState
              testID="restaurant-ratings-empty"
              icon={<Icon name="star" size={32} color={COLORS.gray300} />}
              title="No ratings yet"
              body="Scan a meal here, then rate it and mark Go or Avoid so the next diner can decide."
              ctaLabel="Scan a receipt"
              onCtaPress={() => router.push('/(tabs)/scan')}
            />
          ) : (
            <RatingChips summary={ratingSummary} testID="restaurant-rating-chips" />
          )}

          <Text style={styles.sectionTitle}>Your visits</Text>
          {isLoadingVisits ? <ActivityIndicator color={COLORS.white} /> : null}
          {visitError ? (
            <View style={styles.errorBlock}>
              <Text style={styles.error}>{visitError}</Text>
              <TouchableOpacity testID="restaurant-visits-retry" onPress={() => { void loadVisits(); }}>
                <Text style={styles.retry}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {!isLoadingVisits && !visitError && visits.length === 0 ? (
            <Text testID="restaurant-visits-empty" style={styles.empty}>
              You have no scored visits here yet.
            </Text>
          ) : null}
        </>
      )}
    </>
  );

  const footer =
    name.length < 2 ? null : (
      <View style={styles.footer}>
        <Text style={styles.sectionTitle}>Items</Text>
        {itemSummaries.length === 0 && !isLoadingRatings ? (
          <Text testID="restaurant-items-empty" style={styles.empty}>
            No item ratings yet.
          </Text>
        ) : (
          <FlatList
            data={itemSummaries}
            scrollEnabled={false}
            keyExtractor={(item) => item.itemKey}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.itemRow}
                testID={`restaurant-item-${item.itemKey}`}
                accessibilityRole="button"
                accessibilityLabel={`Open ${item.itemKey} at ${name}`}
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/dish',
                    params: {
                      city_key: cityKey(city || user?.city),
                      restaurant_key: restaurantKey(name),
                      item_key: item.itemKey,
                      return_to: 'restaurant',
                      return_restaurant: name,
                      return_city: city || user?.city || '',
                    },
                  })
                }
              >
                <Text style={styles.itemName}>{item.itemKey}</Text>
                <BitterScaleBadge
                  score={(() => {
                    const row = itemBitterScores.find((entry) => entry.itemKey === item.itemKey) ?? null;
                    if (!row || !canShowCrowdScore(row.sampleCount, row.confidence)) return null;
                    return row;
                  })()}
                  testID={`restaurant-item-bitter-${item.itemKey}`}
                  compact
                />
                <RatingChips summary={item} testID={`restaurant-item-chips-${item.itemKey}`} />
              </TouchableOpacity>
            )}
          />
        )}
        <PriceOutlook
          restaurantTrend={restaurantTrend}
          itemTrends={[]}
          isLoading={isLoadingOutlook}
          error={outlookError}
          onRetry={() => setOutlookAttempt((attempt) => attempt + 1)}
        />
        <RestaurantReviews
          reviews={reviewBundle?.reviews ?? []}
          summary={
            reviewBundle?.summary ?? {
              count: 0,
              averageRating: null,
              capped: false,
              distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
            }
          }
          mine={reviewBundle?.mine ?? null}
          isLoading={isLoadingReviews}
          isSaving={isSavingReview}
          error={reviewError}
          hasMore={reviewsHasMore}
          isLoadingMore={isLoadingMoreReviews}
          onRetry={() => setReviewAttempt((attempt) => attempt + 1)}
          onLoadMore={loadMoreReviews}
          onSubmit={handleSaveReview}
          onDelete={handleDeleteReview}
          currentUserId={user?.id}
          onReport={setReportReview}
          onOpenAuthor={(userId) =>
            router.push({ pathname: '/(tabs)/diner', params: { userId } })
          }
          onAppeal={(review) =>
            router.push({
              pathname: '/(tabs)/appeal',
              params: { targetType: 'review', targetId: review.id },
            })
          }
        />
      </View>
    );

  return (
    <SafeAreaView testID="restaurant-page" style={styles.container}>
      <FlatList
        data={name.length < 2 || visitError ? [] : visits}
        keyExtractor={(item) => item.id}
        renderItem={renderVisit}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        onEndReached={loadMoreReviews}
        onEndReachedThreshold={0.4}
        contentContainerStyle={styles.content}
      />
      <ReportSheet
        visible={reportReview != null}
        title="Report this review"
        onCancel={() => setReportReview(null)}
        onSubmit={(reason: ContentReportReason, note: string) => {
          if (!user?.id || !reportReview) return;
          const target = reportReview;
          setReportReview(null);
          showAlert('Submit report', 'Send this report for review?', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Report',
              onPress: () => {
                void (async () => {
                  try {
                    await submitContentReport({
                      reporterId: user.id,
                      targetType: 'review',
                      targetId: target.id,
                      reason,
                      note,
                    });
                    showAlert('Report sent', 'Thanks. We will review this.');
                    setReviewAttempt((attempt) => attempt + 1);
                  } catch (err) {
                    showAlert('Error', writeFailureMessage(err, 'Could not send this report'));
                  }
                })();
              },
            },
          ]);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingTop: THEME.spacing.lg,
    marginBottom: THEME.spacing.lg,
  },
  back: {
    padding: THEME.spacing.xs,
  },
  headerCopy: {
    flex: 1,
  },
  compareButton: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  favorite: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  favoriteText: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.semibold,
  },
  subtitle: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.xs,
  },
  sectionTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    marginBottom: THEME.spacing.md,
    marginTop: THEME.spacing.md,
  },
  scoreCard: {
    backgroundColor: COLORS.surfaceRaised,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  scoreReveal: {
    alignSelf: 'stretch',
  },
  scoreRevealContent: {
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  sparklineWrap: {
    alignItems: 'center',
  },
  valueBlock: {
    alignItems: 'center',
    gap: THEME.spacing.xs,
    paddingTop: THEME.spacing.sm,
  },
  scoreHero: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  scoreInfoSpacer: {
    width: THEME.minTouch,
    height: THEME.minTouch,
  },
  scoreInfoButton: {
    minWidth: THEME.minTouch,
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  score: {
    fontSize: THEME.fonts.xxxl,
    fontWeight: THEME.weight.bold,
  },
  scoreSecondary: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    fontVariant: ['tabular-nums'],
  },
  scoreLabel: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  meta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  visit: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  visitCopy: {
    flex: 1,
  },
  visitDate: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  visitMeta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  visitScore: {
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  footer: {
    gap: THEME.spacing.md,
    marginTop: THEME.spacing.lg,
  },
  itemRow: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.sm,
    minHeight: THEME.minTouch,
  },
  itemName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  empty: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginBottom: THEME.spacing.md,
  },
  errorBlock: {
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  error: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  retry: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
