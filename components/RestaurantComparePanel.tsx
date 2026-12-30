import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { BitterScaleDial } from '@/components/BitterScaleDial';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { GlassSurface } from '@/components/GlassSurface';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { PressableScale } from '@/components/PressableScale';
import { ScoreSparkline } from '@/components/ScoreSparkline';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { ListSkeleton } from '@/components/ListSkeleton';
import {
  fetchReceiptHistory,
  fetchRestaurantCompare,
  fetchRestaurantFavorites,
  searchCityRestaurants,
} from '@/lib/api';
import {
  COMPARE_RESTAURANT_LIMIT,
  compareRestaurantId,
  recommendRestaurants,
  restaurantDisplayName,
  trendLabel,
  type ComparePickSource,
  type CompareRestaurantRef,
  type ComparedRestaurant,
  type RestaurantCompareResult,
} from '@/lib/compareRestaurants';
import { bitterBandColor, formatBitterConfidence, formatBitterScore, type BitterScore } from '@/lib/bitterScale';
import { isUnfinishedDraft } from '@/lib/drafts';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { formatCurrency } from '@/lib/utils';
import { COLORS, THEME } from '@/constants/colors';

interface RestaurantComparePanelProps {
  userId: string;
  city: string;
  selected: CompareRestaurantRef[];
  onChangeSelected: (next: CompareRestaurantRef[]) => void;
}

interface PickRow {
  restaurantName: string;
  city: string;
  subtitle: string;
}

function asDialScore(row: ComparedRestaurant): BitterScore | null {
  if (row.score == null || row.band == null || row.bandLabel == null || row.confidence == null) {
    return null;
  }
  return {
    restaurantKey: row.restaurantKey,
    cityKey: row.cityKey,
    restaurantName: row.restaurantName,
    city: row.city,
    itemKey: null,
    score: row.score,
    rawScore: row.score,
    band: row.band,
    bandLabel: row.bandLabel,
    confidence: row.confidence,
    sampleCount: row.sampleCount,
    components: {
      value: row.valueScore,
      taste: row.tasteScore,
      quality: row.qualityScore,
      portion: null,
      wouldOrderAgain: null,
      consistency: null,
    },
  };
}

function metricText(value: number | null, digits = 0): string {
  if (value == null) return '—';
  return digits === 0 ? formatBitterScore(value) : value.toFixed(digits);
}

export function RestaurantComparePanel({
  userId,
  city,
  selected,
  onChangeSelected,
}: RestaurantComparePanelProps) {
  const [source, setSource] = useState<ComparePickSource>('saved');
  const [query, setQuery] = useState('');
  const [searchCity, setSearchCity] = useState(city);
  const [saved, setSaved] = useState<PickRow[]>([]);
  const [history, setHistory] = useState<PickRow[]>([]);
  const [searchRows, setSearchRows] = useState<PickRow[]>([]);
  const [result, setResult] = useState<RestaurantCompareResult | null>(null);
  const [isLoadingPicks, setIsLoadingPicks] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingCompare, setIsLoadingCompare] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const pickRequest = useRef(0);
  const compareRequest = useRef(0);
  const { width } = useWindowDimensions();
  const stackColumns = width < 360;
  const columnWidth = stackColumns ? Math.max(240, width - THEME.spacing.md * 2) : 168;

  const loadPicks = useCallback(async () => {
    const request = ++pickRequest.current;
    setIsLoadingPicks(true);
    setPickError(null);
    try {
      const [favorites, receipts] = await Promise.all([
        fetchRestaurantFavorites(userId),
        fetchReceiptHistory(userId, { limit: 50 }),
      ]);
      if (request !== pickRequest.current) return;
      setSaved(
        favorites.map((favorite) => ({
          restaurantName: favorite.restaurant_name,
          city: city.trim(),
          subtitle: city.trim() ? `Saved · ${city.trim()}` : 'Saved',
        })),
      );
      const seen = new Set<string>();
      const nextHistory: PickRow[] = [];
      for (const receipt of receipts) {
        if (isUnfinishedDraft(receipt)) continue;
        const restaurantName = receipt.restaurant_name?.trim() ?? '';
        const receiptCity = receipt.location_city?.trim() || city.trim();
        if (!restaurantKey(restaurantName) || !cityKey(receiptCity)) continue;
        const id = compareRestaurantId(restaurantName, receiptCity);
        if (seen.has(id)) continue;
        seen.add(id);
        nextHistory.push({
          restaurantName,
          city: receiptCity,
          subtitle: receiptCity,
        });
      }
      setHistory(nextHistory);
    } catch {
      if (request === pickRequest.current) setPickError('Could not load restaurants to compare');
    } finally {
      if (request === pickRequest.current) setIsLoadingPicks(false);
    }
  }, [city, userId]);

  useEffect(() => {
    void loadPicks();
  }, [loadPicks]);

  useEffect(() => {
    setSearchCity(city);
  }, [city]);

  useEffect(() => {
    if (source !== 'search') return;
    const needle = query.trim();
    if (!cityKey(searchCity) || needle.length < 1) {
      setSearchRows([]);
      return;
    }
    let active = true;
    setIsSearching(true);
    void searchCityRestaurants(searchCity, needle)
      .then((rows) => {
        if (!active) return;
        setSearchRows(
          rows.map((row) => ({
            restaurantName: row.restaurantName,
            city: row.city || searchCity,
            subtitle: row.city || searchCity,
          })),
        );
      })
      .catch(() => {
        if (active) setSearchRows([]);
      })
      .finally(() => {
        if (active) setIsSearching(false);
      });
    return () => {
      active = false;
    };
  }, [query, searchCity, source]);

  const loadCompare = useCallback(async () => {
    if (selected.length < 2) {
      setResult(null);
      setCompareError(null);
      setIsLoadingCompare(false);
      return;
    }
    const request = ++compareRequest.current;
    setIsLoadingCompare(true);
    setCompareError(null);
    try {
      const next = await fetchRestaurantCompare(selected);
      if (request !== compareRequest.current) return;
      setResult(next);
    } catch {
      if (request !== compareRequest.current) return;
      setCompareError('Could not compare these restaurants');
    } finally {
      if (request === compareRequest.current) setIsLoadingCompare(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadCompare();
  }, [loadCompare]);

  const picks = source === 'saved' ? saved : source === 'history' ? history : searchRows;
  const selectedIds = useMemo(
    () => new Set(selected.map((row) => compareRestaurantId(row.restaurantName, row.city))),
    [selected],
  );

  const togglePick = useCallback(
    (row: PickRow) => {
      const id = compareRestaurantId(row.restaurantName, row.city);
      if (selectedIds.has(id)) {
        onChangeSelected(
          selected.filter((item) => compareRestaurantId(item.restaurantName, item.city) !== id),
        );
        return;
      }
      const next = [...selected, { restaurantName: row.restaurantName, city: row.city }];
      onChangeSelected(next.length > COMPARE_RESTAURANT_LIMIT ? next.slice(1) : next);
    },
    [onChangeSelected, selected, selectedIds],
  );

  const recommendation =
    result && result.restaurants.length >= 2
      ? recommendRestaurants(result.restaurants, result.sharedDishes)
      : null;

  return (
    <View style={styles.wrap}>
      <Text testID="compare-restaurant-hint" style={styles.hint}>
        Pick two or three restaurants from saved places, your history, or city search.
      </Text>
      <View style={styles.sources}>
        <Chip
          testID="compare-source-saved"
          label="Saved"
          selected={source === 'saved'}
          onPress={() => setSource('saved')}
        />
        <Chip
          testID="compare-source-history"
          label="History"
          selected={source === 'history'}
          onPress={() => setSource('history')}
        />
        <Chip
          testID="compare-source-search"
          label="Search"
          selected={source === 'search'}
          onPress={() => setSource('search')}
        />
      </View>

      {source === 'search' ? (
        <View style={styles.searchBlock}>
          <TextInput
            testID="compare-search-city"
            value={searchCity}
            onChangeText={setSearchCity}
            placeholder="City"
            placeholderTextColor={COLORS.gray500}
            accessibilityLabel="City to search"
            style={styles.input}
          />
          <TextInput
            testID="compare-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search restaurants"
            placeholderTextColor={COLORS.gray500}
            accessibilityLabel="Search restaurants in this city"
            style={styles.input}
          />
        </View>
      ) : null}

      {selected.length > 0 ? (
        <View style={styles.selectedRow}>
          {selected.map((row) => (
            <PressableScale
              key={compareRestaurantId(row.restaurantName, row.city)}
              testID="compare-restaurant-selected"
              accessibilityRole="button"
              accessibilityLabel={`Remove ${restaurantDisplayName(row.restaurantName, row.city)}`}
              onPress={() =>
                onChangeSelected(
                  selected.filter(
                    (item) =>
                      compareRestaurantId(item.restaurantName, item.city) !==
                      compareRestaurantId(row.restaurantName, row.city),
                  ),
                )
              }
              style={styles.selectedChip}
            >
              <Text style={styles.selectedChipText} numberOfLines={1}>
                {restaurantDisplayName(row.restaurantName, row.city)}
              </Text>
            </PressableScale>
          ))}
        </View>
      ) : null}

      {isLoadingPicks ? (
        <ActivityIndicator color={COLORS.white} style={styles.loader} />
      ) : pickError ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{pickError}</Text>
          <PressableScale testID="compare-restaurant-retry" onPress={() => void loadPicks()} style={styles.retry}>
            <Text style={styles.retryText}>Retry</Text>
          </PressableScale>
        </View>
      ) : picks.length === 0 ? (
        <EmptyState
          testID="compare-restaurant-empty"
          icon={<Icon name="compare" size={32} color={COLORS.gray300} />}
          title={
            source === 'saved'
              ? 'No saved restaurants'
              : source === 'history'
                ? 'No restaurants in history'
                : query.trim()
                  ? 'No restaurants found'
                  : 'Search a city'
          }
          body={
            source === 'search'
              ? query.trim()
                ? 'Try a different name or city.'
                : 'Enter a city and a restaurant name to find a place to compare.'
              : 'Save a restaurant or scan a receipt, then pick it here.'
          }
        />
      ) : (
        <FlatList
          data={picks}
          keyExtractor={(row) => compareRestaurantId(row.restaurantName, row.city)}
          scrollEnabled={false}
          contentContainerStyle={styles.pickList}
          renderItem={({ item: row }) => {
            const id = compareRestaurantId(row.restaurantName, row.city);
            const isSelected = selectedIds.has(id);
            return (
              <ListRow
                testID="compare-restaurant-pick"
                title={row.restaurantName}
                subtitle={row.subtitle}
                selected={isSelected}
                onPress={() => togglePick(row)}
                accessibilityLabel={`${isSelected ? 'Selected. ' : ''}${restaurantDisplayName(row.restaurantName, row.city)}`}
              />
            );
          }}
          ListFooterComponent={
            source === 'search' && isSearching ? (
              <ActivityIndicator color={COLORS.white} style={styles.loader} />
            ) : null
          }
        />
      )}

      {selected.length < 2 ? (
        <Text testID="compare-restaurant-need-more" style={styles.hint}>
          {selected.length === 1 ? 'Pick one or two more restaurants.' : 'Pick two restaurants to compare.'}
        </Text>
      ) : compareError ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{compareError}</Text>
          <PressableScale
            testID="compare-restaurant-compare-retry"
            onPress={() => void loadCompare()}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Retry</Text>
          </PressableScale>
        </View>
      ) : (
        <SkeletonCrossfade
          loading={isLoadingCompare}
          skeleton={<ListSkeleton rows={3} testID="compare-restaurant-skeleton" accessibilityLabel="Loading comparison" />}
        >
          {result ? (
            <View testID="compare-restaurant-result" style={styles.result}>
              <ScrollView
                horizontal={!stackColumns}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={stackColumns ? styles.columnsStacked : styles.columns}
              >
                {result.restaurants.map((row) => {
                  const dial = asDialScore(row);
                  const winner =
                    recommendation?.kind === 'winner' &&
                    recommendation.winnerKeys.includes(compareRestaurantId(row.restaurantName, row.city));
                  return (
                    <View
                      key={compareRestaurantId(row.restaurantName, row.city)}
                      style={{ width: columnWidth }}
                    >
                    <GlassSurface
                      testID="compare-restaurant-column"
                      style={styles.column}
                    >
                      {winner ? (
                        <Text testID="compare-restaurant-winner" style={styles.winner}>
                          Stronger pick
                        </Text>
                      ) : (
                        <Text style={styles.winnerHidden}> </Text>
                      )}
                      <Text testID="compare-restaurant-name" style={styles.columnName} numberOfLines={2}>
                        {row.restaurantName}
                      </Text>
                      <Text testID="compare-restaurant-city" style={styles.city}>
                        {row.city}
                      </Text>
                      {dial ? (
                        <BitterScaleDial
                          score={dial}
                          testID={`compare-restaurant-dial-${row.restaurantKey}`}
                          size={88}
                          compact
                        />
                      ) : (
                        <Text style={styles.missing}>No score yet</Text>
                      )}
                      <Metric label="Taste" value={metricText(row.tasteScore)} />
                      <Metric label="Quality" value={metricText(row.qualityScore)} />
                      <Metric label="Value" value={metricText(row.valueScore)} />
                      <Metric
                        label="Typical price"
                        value={row.typicalPrice == null ? '—' : formatCurrency(row.typicalPrice)}
                      />
                      <Metric
                        label="Cal/$"
                        value={row.caloriesPerDollar == null ? '—' : row.caloriesPerDollar.toFixed(0)}
                      />
                      <Metric
                        label="Samples"
                        value={`${row.sampleCount}${row.confidence ? ` · ${formatBitterConfidence(row.confidence)}` : ''}`}
                      />
                      <Text style={styles.trend}>{trendLabel(row.scoreDelta)}</Text>
                      <ScoreSparkline
                        points={row.sparkline}
                        testID={`compare-restaurant-sparkline-${row.restaurantKey}`}
                      />
                    </GlassSurface>
                    </View>
                  );
                })}
              </ScrollView>

              {recommendation ? (
                <GlassSurface testID="compare-restaurant-recommendation" style={styles.recommend}>
                  <Text
                    testID={
                      recommendation.kind === 'tie'
                        ? 'compare-restaurant-tie'
                        : recommendation.kind === 'insufficient'
                          ? 'compare-restaurant-insufficient'
                          : 'compare-restaurant-headline'
                    }
                    style={styles.headline}
                  >
                    {recommendation.headline}
                  </Text>
                  <Text testID="compare-restaurant-detail" style={styles.detail}>
                    {recommendation.detail}
                  </Text>
                </GlassSurface>
              ) : null}

              <Text style={styles.sectionTitle}>Shared dishes</Text>
              {result.sharedDishes.length === 0 ? (
                <Text testID="compare-restaurant-no-dishes" style={styles.hint}>
                  No shared dishes with enough samples yet.
                </Text>
              ) : (
                result.sharedDishes.map((dish) => (
                  <GlassSurface key={dish.itemKey} testID="compare-shared-dish" style={styles.dish}>
                    <Text style={styles.dishName}>{dish.itemName}</Text>
                    {dish.spots.map((spot) => {
                      const restaurant = result.restaurants.find(
                        (row) => row.restaurantKey === spot.restaurantKey && row.cityKey === spot.cityKey,
                      );
                      return (
                        <View
                          key={`${spot.restaurantKey}|${spot.cityKey}`}
                          style={styles.dishRow}
                        >
                          <Text style={styles.dishPlace} numberOfLines={1}>
                            {restaurant
                              ? restaurantDisplayName(restaurant.restaurantName, restaurant.city)
                              : spot.restaurantKey}
                          </Text>
                          <Text testID="compare-shared-dish-price" style={styles.dishMeta}>
                            {spot.typicalPrice == null ? '—' : formatCurrency(spot.typicalPrice)}
                          </Text>
                          <Text
                            testID="compare-shared-dish-score"
                            style={[
                              styles.dishScore,
                              { color: spot.score == null ? COLORS.gray400 : bitterBandColor(spot.score) },
                            ]}
                          >
                            {spot.score == null ? '—' : formatBitterScore(spot.score)}
                          </Text>
                        </View>
                      );
                    })}
                  </GlassSurface>
                ))
              )}
            </View>
          ) : null}
        </SkeletonCrossfade>
      )}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: THEME.spacing.md,
  },
  hint: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  sources: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  searchBlock: {
    gap: THEME.spacing.sm,
  },
  input: {
    minHeight: THEME.minTouch,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    color: COLORS.white,
    backgroundColor: COLORS.surface,
  },
  selectedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
  },
  selectedChip: {
    minHeight: THEME.minTouch,
    maxWidth: '100%',
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceOverlay,
  },
  selectedChipText: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
  },
  pickList: {
    gap: THEME.spacing.sm,
  },
  loader: {
    marginVertical: THEME.spacing.md,
  },
  empty: {
    alignItems: 'center',
    gap: THEME.spacing.md,
    paddingVertical: THEME.spacing.lg,
  },
  emptyText: {
    color: COLORS.gray400,
    textAlign: 'center',
  },
  retry: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: THEME.borderRadius.md,
  },
  retryText: {
    color: COLORS.link,
    fontWeight: THEME.weight.semibold,
  },
  result: {
    gap: THEME.spacing.md,
  },
  columns: {
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  columnsStacked: {
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  column: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.xs,
  },
  winner: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  winnerHidden: {
    color: COLORS.dark,
    fontSize: THEME.fonts.sm,
  },
  columnName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  city: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  band: {
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  missing: {
    color: COLORS.gray400,
    textAlign: 'center',
    paddingVertical: THEME.spacing.md,
  },
  metric: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
  },
  metricLabel: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    flex: 1,
  },
  metricValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
    flexShrink: 1,
    textAlign: 'right',
  },
  trend: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  recommend: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  headline: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  detail: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
  },
  sectionTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  dish: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  dishName: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
  },
  dishRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    minHeight: THEME.minTouch,
  },
  dishPlace: {
    flex: 1,
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
  },
  dishMeta: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
  },
  dishScore: {
    minWidth: 32,
    textAlign: 'right',
    fontWeight: THEME.weight.semibold,
  },
});
