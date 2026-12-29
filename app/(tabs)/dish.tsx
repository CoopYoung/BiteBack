import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Icon } from '@/components/Icon';
import { EmptyState } from '@/components/EmptyState';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ListRow } from '@/components/ListRow';
import { BitterScaleBadge } from '@/components/BitterScaleBadge';
import { RatingChips } from '@/components/RatingChips';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchDishDetail,
  fetchRestaurantFavorites,
  setRestaurantFavorite,
  type DishDetail,
} from '@/lib/api';
import {
  DISH_DETAIL_MIN_SAMPLES,
  dishHasEnoughSamples,
  priceBarHeights,
} from '@/lib/dishDetail';
import { emptyBitterComponents } from '@/lib/bitterScale';
import { restaurantKey } from '@/lib/restaurantKeys';
import { formatCaloriesPerDollar, formatCurrency } from '@/lib/utils';
import { showAlert } from '@/lib/alert';
import { COLORS, THEME } from '@/constants/colors';

const PRICE_BAR_MAX = 48;

function routeParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ?? '';
}

function rangeLabel(
  min: number | null,
  max: number | null,
  format: (value: number) => string,
): string | null {
  if (min == null || max == null) return null;
  if (min === max) return format(min);
  return `${format(min)}–${format(max)}`;
}

export default function DishScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{
    city_key?: string;
    restaurant_key?: string;
    item_key?: string;
  }>();
  const city = routeParam(params.city_key);
  const restaurant = routeParam(params.restaurant_key);
  const item = routeParam(params.item_key);

  const [detail, setDetail] = useState<DishDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isSavingFavorite, setIsSavingFavorite] = useState(false);

  const load = useCallback(async () => {
    if (!city || !restaurant || !item) {
      setDetail(null);
      setIsLoading(false);
      setError(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const row = await fetchDishDetail(city, restaurant, item);
      setDetail(row);
    } catch {
      setError('Could not load this dish');
      setDetail(null);
    } finally {
      setIsLoading(false);
    }
  }, [city, restaurant, item]);

  useEffect(() => {
    void load();
  }, [load, attempt]);

  const loadFavorite = useCallback(async () => {
    if (!user?.id || !detail?.restaurantName) return;
    try {
      const favorites = await fetchRestaurantFavorites(user.id);
      setIsFavorite(
        favorites.some((favorite) => favorite.restaurant_key === restaurantKey(detail.restaurantName)),
      );
    } catch {
      setIsFavorite(false);
    }
  }, [detail?.restaurantName, user?.id]);

  useEffect(() => {
    void loadFavorite();
  }, [loadFavorite]);

  const handleFavorite = useCallback(() => {
    if (!user?.id || !detail?.restaurantName || isSavingFavorite) return;
    const next = !isFavorite;
    setIsSavingFavorite(true);
    void (async () => {
      try {
        await setRestaurantFavorite(user.id, detail.restaurantName, next);
        setIsFavorite(next);
      } catch {
        showAlert('Error', 'Could not update this favorite');
      } finally {
        setIsSavingFavorite(false);
      }
    })();
  }, [detail?.restaurantName, isFavorite, isSavingFavorite, user?.id]);

  const openRestaurant = useCallback(() => {
    if (!detail) return;
    router.push({
      pathname: '/(tabs)/restaurant',
      params: { name: detail.restaurantName, city: detail.city },
    });
  }, [detail, router]);

  const bars = priceBarHeights(detail?.priceHistory ?? [], PRICE_BAR_MAX);

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenHeader
        title={detail?.itemName || 'Dish'}
        titleTestID="dish-page-name"
        onBack={() => router.back()}
        backTestID="dish-back"
        trailing={
          detail?.restaurantName ? (
            <TouchableOpacity
              testID="dish-favorite"
              onPress={handleFavorite}
              accessibilityRole="button"
              accessibilityLabel={isFavorite ? 'Saved restaurant' : 'Save restaurant'}
              style={styles.favorite}
            >
              <Text style={styles.favoriteText}>{isFavorite ? 'Saved' : 'Save'}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.headerSpacer} />
          )
        }
      />
      {isLoading ? (
        <ActivityIndicator
          testID="dish-loading"
          color={COLORS.primary}
          style={styles.loader}
          accessibilityLabel="Loading dish"
        />
      ) : error ? (
        <View style={styles.errorBlock}>
          <Text testID="dish-error" style={styles.error}>
            {error}
          </Text>
          <TouchableOpacity
            testID="dish-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry loading this dish"
            style={styles.retryButton}
            onPress={() => setAttempt((value) => value + 1)}
          >
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : !detail ? (
        <EmptyState
          testID="dish-missing"
          icon={<Icon name="receipt" size={32} color={COLORS.primary} />}
          title="Dish not found"
          body="This dish is not in the crowd data for that city yet."
        />
      ) : !dishHasEnoughSamples(detail) ? (
        <EmptyState
          testID="dish-empty"
          icon={<Icon name="receipt" size={32} color={COLORS.primary} />}
          title="Not enough samples"
          body={`Need at least ${DISH_DETAIL_MIN_SAMPLES} crowd samples before this dish can show a typical price.`}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <TouchableOpacity
            testID="dish-restaurant-link"
            onPress={openRestaurant}
            accessibilityRole="button"
            accessibilityLabel={`Open ${detail.restaurantName}`}
            style={styles.restaurantLink}
          >
            <Text style={styles.restaurantName}>{detail.restaurantName}</Text>
            <Text style={styles.city}>{detail.city}</Text>
          </TouchableOpacity>

          {detail.score != null ? (
            <BitterScaleBadge
              testID="dish-bitter-scale"
              hero
              score={{
                restaurantKey: detail.restaurantKey,
                cityKey: detail.cityKey,
                restaurantName: detail.restaurantName,
                city: detail.city,
                itemKey: detail.itemKey,
                score: detail.score,
                rawScore: detail.score,
                band: detail.band ?? 'meh',
                bandLabel: detail.bandLabel ?? '',
                confidence: detail.confidence ?? 'low',
                sampleCount: detail.sampleCount,
                components: emptyBitterComponents(),
              }}
            />
          ) : null}

          {detail.bitterHistory.length > 0 ? (
            <View
              testID="dish-bitter-history"
              accessible
              accessibilityRole="summary"
              accessibilityLabel="Weekly Bitter Scale history"
              style={styles.historyRow}
            >
              <FlatList
                data={detail.bitterHistory}
                horizontal
                scrollEnabled={false}
                keyExtractor={(week) => week.weekStart}
                renderItem={({ item: week }) => (
                  <View style={styles.historyPoint}>
                    <Text style={styles.historyScore}>{Math.round(week.score)}</Text>
                    <Text style={styles.historyWeek}>{week.weekStart.slice(5)}</Text>
                  </View>
                )}
              />
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>Typical price</Text>
          <Text testID="dish-typical-price" style={styles.metric}>
            {detail.typicalPrice == null ? 'Price unknown' : formatCurrency(detail.typicalPrice)}
          </Text>
          {rangeLabel(detail.priceMin, detail.priceMax, formatCurrency) ? (
            <Text testID="dish-price-range" style={styles.range}>
              Range {rangeLabel(detail.priceMin, detail.priceMax, formatCurrency)}
            </Text>
          ) : null}
          <Text testID="dish-typical-calories" style={styles.metric}>
            {detail.typicalCalories == null ? 'Calories unknown' : `${detail.typicalCalories} cal`}
          </Text>
          {rangeLabel(detail.caloriesMin, detail.caloriesMax, (value) => `${value} cal`) ? (
            <Text testID="dish-calorie-range" style={styles.range}>
              Range {rangeLabel(detail.caloriesMin, detail.caloriesMax, (value) => `${value} cal`)}
            </Text>
          ) : null}
          <Text testID="dish-value" style={styles.metric}>
            {detail.caloriesPerDollar == null
              ? 'Calories per dollar unknown'
              : formatCaloriesPerDollar(detail.caloriesPerDollar)}
          </Text>
          <Text testID="dish-sample-count" style={styles.range}>
            {detail.sampleCount} samples
          </Text>

          <Text style={styles.sectionTitle}>Price trend</Text>
          {bars.length === 0 ? (
            <Text testID="dish-price-empty" style={styles.range}>
              No weekly prices yet.
            </Text>
          ) : (
            <View
              testID="dish-price-trend"
              accessible
              accessibilityRole="image"
              accessibilityLabel="Weekly median price trend"
              style={styles.trendRow}
            >
              <FlatList
                data={bars}
                horizontal
                scrollEnabled={false}
                keyExtractor={(bar) => bar.weekStart}
                renderItem={({ item: bar }) => (
                  <View style={styles.trendPoint}>
                    <View style={[styles.trendBar, { height: bar.height }]} />
                    <Text style={styles.historyWeek}>{bar.weekStart.slice(5)}</Text>
                  </View>
                )}
              />
            </View>
          )}

          <Text style={styles.sectionTitle}>Ratings</Text>
          <RatingChips
            testID="dish-rating-chips"
            summary={{
              count: detail.ratingCount,
              avgTaste: detail.tasteAvg,
              avgQuality: detail.qualityAvg,
              avgPortion: detail.portionAvg,
              wouldOrderAgainPct: detail.wouldOrderAgainPct,
              lastRatedAt: null,
            }}
          />

          <Text style={styles.sectionTitle}>Top tags</Text>
          {detail.tags.length === 0 ? (
            <Text testID="dish-tags-empty" style={styles.range}>
              No crowd tags yet.
            </Text>
          ) : (
            <FlatList
              data={detail.tags}
              scrollEnabled={false}
              keyExtractor={(tag) => tag.tag}
              renderItem={({ item: tag }) => (
                <View testID={`dish-tag-${tag.tag}`} style={styles.tagRow}>
                  <Text style={styles.tagName}>{tag.tag}</Text>
                  <Text style={styles.range}>
                    {tag.upVotes} up · {tag.downVotes} down
                  </Text>
                </View>
              )}
            />
          )}

          <Text style={styles.sectionTitle}>Better value nearby</Text>
          {detail.similarDishes.length === 0 ? (
            <Text testID="dish-similar-empty" style={styles.range}>
              No cheaper or better-value match in this city yet.
            </Text>
          ) : (
            <FlatList
              data={detail.similarDishes}
              scrollEnabled={false}
              keyExtractor={(hit) => `${hit.restaurantKey}-${hit.itemKey}`}
              renderItem={({ item: hit }) => (
                <ListRow
                  testID="dish-similar-row"
                  title={hit.itemName}
                  subtitle={`${hit.restaurantName} · ${
                    hit.typicalPrice == null ? 'Price unknown' : formatCurrency(hit.typicalPrice)
                  }${
                    hit.caloriesPerDollar == null
                      ? ''
                      : ` · ${formatCaloriesPerDollar(hit.caloriesPerDollar)}`
                  }`}
                  onPress={() =>
                    router.push({
                      pathname: '/(tabs)/dish',
                      params: {
                        city_key: hit.cityKey,
                        restaurant_key: hit.restaurantKey,
                        item_key: hit.itemKey,
                      },
                    })
                  }
                />
              )}
            />
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.dark,
    paddingHorizontal: THEME.pagePadding,
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  headerSpacer: {
    width: THEME.minTouch,
  },
  favorite: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoriteText: {
    color: COLORS.dark,
    fontWeight: '700',
    fontSize: THEME.fonts.sm,
  },
  content: {
    paddingBottom: THEME.spacing.xl,
    gap: THEME.spacing.sm,
  },
  restaurantLink: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    gap: THEME.spacing.xs,
  },
  restaurantName: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
  },
  city: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  sectionTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '700',
    marginTop: THEME.spacing.md,
  },
  metric: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  range: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  historyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  historyPoint: {
    minWidth: THEME.minTouch,
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  historyScore: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  historyWeek: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: THEME.spacing.sm,
    minHeight: PRICE_BAR_MAX + THEME.spacing.lg,
  },
  trendPoint: {
    flex: 1,
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  trendBar: {
    width: '100%',
    maxWidth: THEME.spacing.lg,
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.sm,
  },
  tagRow: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  tagName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  errorBlock: {
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.lg,
  },
  error: {
    color: COLORS.danger,
    fontSize: THEME.fonts.base,
  },
  retryButton: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  retry: {
    color: COLORS.primary,
    fontWeight: '600',
    fontSize: THEME.fonts.base,
  },
});
