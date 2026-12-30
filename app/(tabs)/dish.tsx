import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '@/components/Screen';
import { Icon } from '@/components/Icon';
import { EmptyState } from '@/components/EmptyState';
import { BeTheFirst } from '@/components/BeTheFirst';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ListRow } from '@/components/ListRow';
import { BitterScaleDial } from '@/components/BitterScaleDial';
import { GlassSurface } from '@/components/GlassSurface';
import { GrowBar } from '@/components/GrowBar';
import { ContentReveal } from '@/components/ContentReveal';
import { DishSkeleton } from '@/components/DishSkeleton';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { StaggeredEntrance } from '@/components/StaggeredEntrance';
import { PressableScale } from '@/components/PressableScale';
import { CalorieEstimateNotice } from '@/components/CalorieEstimateNotice';
import { StatTile } from '@/components/StatTile';
import { RatingChips } from '@/components/RatingChips';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchDishDetail,
  fetchDishFavorites,
  setDishFavorite,
  type DishDetail,
} from '@/lib/api';
import {
  dishHasEnoughSamples,
  priceBarHeights,
} from '@/lib/dishDetail';
import { bitterBandColor, emptyBitterComponents } from '@/lib/bitterScale';
import { showToast } from '@/lib/toast';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { itemKey } from '@/lib/ratings';
import { formatCaloriesPerDollar, formatCurrency } from '@/lib/utils';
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
  if (min === max) return null;
  return `${format(min)}–${format(max)}`;
}

export default function DishScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{
    city_key?: string;
    restaurant_key?: string;
    item_key?: string;
    return_to?: string;
    return_restaurant?: string;
    return_city?: string;
  }>();
  const city = routeParam(params.city_key);
  const restaurant = routeParam(params.restaurant_key);
  const item = routeParam(params.item_key);
  const returnTo = routeParam(params.return_to);
  const returnRestaurant = routeParam(params.return_restaurant);
  const returnCity = routeParam(params.return_city);

  const handleBack = () => {
    if (returnTo === 'discover') {
      router.navigate('/(tabs)/discover');
    } else if (returnTo === 'restaurant' && returnRestaurant) {
      router.navigate({
        pathname: '/(tabs)/restaurant',
        params: { name: returnRestaurant, city: returnCity },
      });
    } else {
      router.back();
    }
  };

  const [detail, setDetail] = useState<DishDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isSavingFavorite, setIsSavingFavorite] = useState(false);

  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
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
      if (request === requestRef.current) setDetail(row);
    } catch {
      if (request === requestRef.current) {
        setError('Could not load this dish');
        setDetail(null);
      }
    } finally {
      if (request === requestRef.current) setIsLoading(false);
    }
  }, [city, restaurant, item]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load, attempt]);

  const loadFavorite = useCallback(async () => {
    if (!user?.id || !detail?.restaurantName || !detail.itemName || !detail.city) return;
    try {
      const favorites = await fetchDishFavorites(user.id);
      setIsFavorite(
        favorites.some(
          (favorite) =>
            favorite.restaurant_key === restaurantKey(detail.restaurantName) &&
            favorite.item_key === itemKey(detail.itemName) &&
            favorite.city_key === cityKey(detail.city),
        ),
      );
    } catch {
      setIsFavorite(false);
    }
  }, [detail?.city, detail?.itemName, detail?.restaurantName, user?.id]);

  useEffect(() => {
    void loadFavorite();
  }, [loadFavorite]);

  const handleFavorite = useCallback(() => {
    if (!user?.id || !detail?.restaurantName || !detail.itemName || !detail.city || isSavingFavorite) return;
    const next = !isFavorite;
    setIsSavingFavorite(true);
    void (async () => {
      try {
        await setDishFavorite(
          user.id,
          { itemName: detail.itemName, restaurantName: detail.restaurantName, city: detail.city },
          next,
        );
        setIsFavorite(next);
        showToast('success', next ? 'Saved dish' : 'Removed saved dish');
      } catch {
        showToast('error', 'Could not update this saved dish');
      } finally {
        setIsSavingFavorite(false);
      }
    })();
  }, [detail?.city, detail?.itemName, detail?.restaurantName, isFavorite, isSavingFavorite, user?.id]);

  const openRestaurant = useCallback(() => {
    if (!detail) return;
    router.push({
      pathname: '/(tabs)/restaurant',
      params: { name: detail.restaurantName, city: detail.city },
    });
  }, [detail, router]);

  const bars = priceBarHeights(detail?.priceHistory ?? [], PRICE_BAR_MAX);

  return (
    <Screen>
      <ScreenHeader
        title={detail?.itemName || 'Dish'}
        titleTestID="dish-page-name"
        onBack={handleBack}
        backTestID="dish-back"
        trailing={
          detail?.restaurantName ? (
            <PressableScale
              testID="dish-favorite"
              onPress={handleFavorite}
              accessibilityRole="button"
              accessibilityLabel={isFavorite ? 'Saved dish' : 'Save dish'}
              haptic="selection"
              style={styles.favorite}
            >
              <Text style={styles.favoriteText}>{isFavorite ? 'Saved' : 'Save'}</Text>
            </PressableScale>
          ) : (
            <View style={styles.headerSpacer} />
          )
        }
      />
      <SkeletonCrossfade
        loading={isLoading}
        skeleton={<DishSkeleton />}
        style={styles.reveal}
      >
      {error ? (
        <View style={styles.errorBlock}>
          <Text testID="dish-error" style={styles.error}>
            {error}
          </Text>
          <PressableScale
            testID="dish-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry loading this dish"
            style={styles.retryButton}
            onPress={() => setAttempt((value) => value + 1)}
          >
            <Text style={styles.retry}>Retry</Text>
          </PressableScale>
        </View>
      ) : !detail ? (
        <EmptyState
          testID="dish-missing"
          icon={<Icon name="receipt" size={32} color={COLORS.primary} />}
          title="Dish not found"
          body="This dish is not in the crowd data for that city yet."
        />
      ) : !dishHasEnoughSamples(detail) ? (
        <ScrollView testID="dish-empty" contentContainerStyle={styles.content}>
          <BeTheFirst
            testID="dish-be-first"
            title={
              (detail.ratingCount > 0 || detail.sampleCount > 0
                ? 'Add a rating for '
                : 'Be the first to rank ') + detail.itemName
            }
            ratingCount={detail.ratingCount}
            sampleCount={detail.sampleCount}
            priceMin={detail.priceMin}
            priceMax={detail.priceMax}
            onScan={() => router.push('/(tabs)/scan')}
            onRate={() =>
              router.push({
                pathname: '/(tabs)/restaurant',
                params: { name: detail.restaurantName, city: detail.city },
              })
            }
          />
        </ScrollView>
      ) : (
        <ContentReveal visible style={styles.reveal}>
        <ScrollView contentContainerStyle={styles.content}>
          <StaggeredEntrance index={0} appearanceKey="dish-detail">
          <PressableScale
            testID="dish-restaurant-link"
            onPress={openRestaurant}
            accessibilityRole="button"
            accessibilityLabel={`Open ${detail.restaurantName}`}
            style={styles.restaurantLink}
          >
            <Text style={styles.restaurantName}>{detail.restaurantName}</Text>
            <Text style={styles.city}>{detail.city}</Text>
          </PressableScale>
          </StaggeredEntrance>

          {detail.score != null ? (
            <StaggeredEntrance index={1} appearanceKey="dish-detail">
            <GlassSurface testID="dish-score-glass" style={styles.glassCard}>
            <BitterScaleDial
              testID="dish-bitter-scale"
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
            </GlassSurface>
            </StaggeredEntrance>
          ) : null}

          {detail.bitterHistory.length > 0 ? (
            <StaggeredEntrance index={2} appearanceKey="dish-detail">
            <GlassSurface testID="dish-bitter-history-glass" style={styles.glassCard}>
            <View
              testID="dish-bitter-history"
              accessible
              accessibilityRole="summary"
              accessibilityLabel="Weekly score history"
              style={styles.historyBlock}
            >
              <FlatList
                data={detail.bitterHistory}
                scrollEnabled={false}
                style={styles.historyList}
                keyExtractor={(week) => week.weekStart}
                renderItem={({ item: week }) => (
                  <View style={styles.historyWeekRow}>
                    <Text style={styles.historyWeek}>{week.weekStart.slice(5)}</Text>
                    <GrowBar
                      progress={Math.max(0, Math.min(1, week.score / 100))}
                      color={bitterBandColor(week.score)}
                      appearanceKey={`dish-bitter-${week.weekStart}`}
                      style={styles.historyBar}
                    />
                    <Text style={[styles.historyScore, { color: bitterBandColor(week.score) }]}>
                      {Math.round(week.score)}
                    </Text>
                  </View>
                )}
              />
            </View>
            </GlassSurface>
            </StaggeredEntrance>
          ) : null}

          <StaggeredEntrance index={3} appearanceKey="dish-detail">
          <Text style={styles.sectionTitle}>Typical price</Text>
          <GlassSurface testID="dish-metrics-glass" style={styles.glassCard}>
          <View style={styles.metricRow}>
            <StatTile
              grouped
              value={detail.typicalPrice == null ? '—' : formatCurrency(detail.typicalPrice)}
              label="Typical price"
              valueTestID="dish-typical-price"
            />
            <StatTile
              grouped
              value={detail.typicalCalories == null ? '—' : `${detail.typicalCalories} cal`}
              label="Typical calories"
              valueTestID="dish-typical-calories"
            />
          </View>
          <View style={styles.metricRow}>
            <StatTile
              grouped
              value={
                detail.caloriesPerDollar == null
                  ? '—'
                  : formatCaloriesPerDollar(detail.caloriesPerDollar)
              }
              label="Calories per dollar"
              valueTestID="dish-value"
            />
            <StatTile
              grouped
              value={String(detail.sampleCount)}
              label="Samples"
              valueTestID="dish-sample-count"
            />
          </View>
          {rangeLabel(detail.priceMin, detail.priceMax, formatCurrency) ? (
            <Text testID="dish-price-range" style={styles.range}>
              Range {rangeLabel(detail.priceMin, detail.priceMax, formatCurrency)}
            </Text>
          ) : null}
          {rangeLabel(detail.caloriesMin, detail.caloriesMax, (value) => `${value} cal`) ? (
            <Text testID="dish-calorie-range" style={styles.range}>
              Range {rangeLabel(detail.caloriesMin, detail.caloriesMax, (value) => `${value} cal`)}
            </Text>
          ) : null}
          <CalorieEstimateNotice testID="dish-calorie-notice" />
          </GlassSurface>
          </StaggeredEntrance>

          <StaggeredEntrance index={4} appearanceKey="dish-detail">
          <Text style={styles.sectionTitle}>Price trend</Text>
          {bars.length === 0 ? (
            <Text testID="dish-price-empty" style={styles.range}>
              No weekly prices yet.
            </Text>
          ) : (
            <GlassSurface testID="dish-price-glass" style={styles.glassCard}>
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
                showsHorizontalScrollIndicator={false}
                keyExtractor={(bar) => bar.weekStart}
                renderItem={({ item: bar }) => (
                  <View style={styles.trendPoint}>
                    <View style={[styles.trendBar, { height: bar.height }]} />
                    <Text style={styles.historyWeek}>{bar.weekStart.slice(5)}</Text>
                  </View>
                )}
              />
            </View>
            </GlassSurface>
          )}
          </StaggeredEntrance>

          <StaggeredEntrance index={5} appearanceKey="dish-detail">
          <Text style={styles.sectionTitle}>Ratings</Text>
          <GlassSurface testID="dish-ratings-glass" style={styles.glassCard}>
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
          </GlassSurface>
          </StaggeredEntrance>

          <StaggeredEntrance index={6} appearanceKey="dish-detail">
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
          </StaggeredEntrance>

          <StaggeredEntrance index={7} appearanceKey="dish-detail">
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
                        return_to: returnTo,
                        return_restaurant: returnRestaurant,
                        return_city: returnCity,
                      },
                    })
                  }
                />
              )}
            />
          )}
          </StaggeredEntrance>
        </ScrollView>
        </ContentReveal>
      )}
      </SkeletonCrossfade>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loader: {
    marginTop: THEME.spacing.xl,
  },
  headerSpacer: {
    width: THEME.minTouch,
  },
  favorite: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.sm,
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
  reveal: {
    flex: 1,
  },
  content: {
    paddingBottom: THEME.spacing.xl,
    gap: THEME.spacing.sm,
  },
  glassCard: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  metricRow: {
    flexDirection: 'row',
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
  historyBlock: {
    gap: THEME.spacing.sm,
  },
  historyList: {
    flexGrow: 0,
  },
  historyWeekRow: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  historyBar: {
    flex: 1,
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
    minWidth: THEME.spacing.xxl,
    alignItems: 'center',
    marginRight: THEME.spacing.xs,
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
