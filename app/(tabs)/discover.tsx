import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/Button';
import { CityColdStart } from '@/components/CityColdStart';
import { ListRow } from '@/components/ListRow';
import { ListSkeleton } from '@/components/ListSkeleton';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { BitterScaleBadge } from '@/components/BitterScaleBadge';
import { useAuth } from '@/contexts/AuthContext';
import { DiscoverShareCard } from '@/components/DiscoverShareCard';
import { ScoreSparkline } from '@/components/ScoreSparkline';
import { SegmentedControl } from '@/components/SegmentedControl';
import {
  fetchBestMeals,
  fetchCityProgress,
  fetchDiscoverCities,
  fetchDiscoverLists,
  fetchFriendsGoPicks,
  fetchFollowing,
  fetchScanStreak,
  searchCityDishes,
  searchCityRestaurants,
  fetchNearbyRestaurants,
  type DiscoverCity,
  type DiscoverListKind,
  type DiscoverRestaurant,
  type DishSearchCursor,
  type DishSearchHit,
  type DishSearchSort,
  type FriendsGoPick,
  type NearbyRestaurant,
  type CityProgress,
} from '@/lib/api';
import { shareCityInvite } from '@/lib/cityInvite';
import type { ShareMeal } from '@/lib/shareCard';
import {
  DISH_SEARCH_PAGE_SIZE,
  dietUsesVegetarianTags,
  dishCursorFrom,
  normalizeDishSearch,
  type DishSearchSeenDays,
} from '@/lib/dishSearch';
import { parseDiet } from '@/lib/diet';
import { formatCaloriesPerDollar, formatCurrency } from '@/lib/utils';
import {
  DISCOVER_SEARCH_PAGE_SIZE,
  discoverShareText,
  normalizeDiscoverSearch,
} from '@/lib/discover';
import {
  captureShareCard,
  copyShareText,
  DISCOVER_SHARE_CARD_ELEMENT_ID,
  DISCOVER_SHARE_CARD_FILENAME,
  sharePng,
} from '@/lib/shareImage';
import { showAlert } from '@/lib/alert';
import { cityKey } from '@/lib/restaurantKeys';
import { formatDistanceKm } from '@/lib/location';
import { useForegroundLocation } from '@/hooks/useForegroundLocation';
import { LocationRationale } from '@/components/LocationRationale';
import { Chip } from '@/components/Chip';
import {
  bitterBandColor,
  bitterBandLabel,
  emptyBitterComponents,
  formatBitterScore,
} from '@/lib/bitterScale';
import { COLORS, THEME } from '@/constants/colors';

const LIST_COPY: Record<DiscoverListKind, { title: string; empty: string }> = {
  go_now: { title: 'Go now', empty: 'No high-confidence sweet spots yet.' },
  hidden_gems: { title: 'Hidden gems', empty: 'No hidden gems in this city yet.' },
  slipping: { title: 'Slipping', empty: 'No score drops versus four weeks ago.' },
  avoid: { title: 'Avoid', empty: 'No high-confidence Bitter spots yet.' },
};

const LIST_ORDER: DiscoverListKind[] = ['go_now', 'hidden_gems', 'slipping', 'avoid'];

interface DiscoverSection {
  kind: DiscoverListKind | 'search';
  title: string;
  empty: string;
  rows: DiscoverRestaurant[];
}

export default function DiscoverScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ city?: string; q?: string; global?: string; mode?: string }>();
  const { user } = useAuth();
  const location = useForegroundLocation();
  const cardRef = useRef<View | null>(null);
  const [nearMe, setNearMe] = useState(false);
  const [nearbyRows, setNearbyRows] = useState<NearbyRestaurant[]>([]);
  const [cities, setCities] = useState<DiscoverCity[]>([]);
  const [selectedCity, setSelectedCity] = useState(
    (typeof params.city === 'string' && params.city) || user?.city?.trim() || '',
  );
  const [lists, setLists] = useState<Record<DiscoverListKind, DiscoverRestaurant[]>>({
    go_now: [],
    hidden_gems: [],
    slipping: [],
    avoid: [],
  });
  const [friendsPicks, setFriendsPicks] = useState<FriendsGoPick[]>([]);
  const [followingCount, setFollowingCount] = useState(0);
  const [showingGlobal, setShowingGlobal] = useState(params.global === '1');
  const [query, setQuery] = useState(typeof params.q === 'string' ? params.q : '');
  const [searchMode, setSearchMode] = useState<'restaurants' | 'dishes'>(
    params.mode === 'dishes' ? 'dishes' : 'restaurants',
  );
  const [searchRows, setSearchRows] = useState<DiscoverRestaurant[]>([]);
  const [dishRows, setDishRows] = useState<DishSearchHit[]>([]);
  const [dishCursor, setDishCursor] = useState<DishSearchCursor | null>(null);
  const [dishSort, setDishSort] = useState<DishSearchSort>('bitter');
  const [maxPrice, setMaxPrice] = useState('');
  const [minCalories, setMinCalories] = useState('');
  const [matchDiet, setMatchDiet] = useState(false);
  const [seenDays, setSeenDays] = useState<DishSearchSeenDays | null>(null);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<CityProgress | null>(null);
  const [ownMeals, setOwnMeals] = useState<ShareMeal[]>([]);
  const [ownStreak, setOwnStreak] = useState<number | null>(null);
  const searchOffset = useRef(0);
  const loadRequest = useRef(0);
  const searchRequest = useRef(0);
  const searchPending = useRef(false);

  const cityLabel = selectedCity.trim() || user?.city?.trim() || 'every city';
  const showingNearby = nearMe && (location.phase === 'ready' || location.isLocating);

  useEffect(() => {
    router.setParams({
      city: showingGlobal ? '' : selectedCity,
      q: query,
      global: showingGlobal ? '1' : '',
      mode: searchMode === 'dishes' ? 'dishes' : '',
    });
  }, [query, router, searchMode, selectedCity, showingGlobal]);

  const needsCityChoice = !user?.city?.trim();

  const load = useCallback(async (city: string) => {
    const request = ++loadRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const [nextCities, nextLists, nextFriends, following, nextProgress, meals, streak] = await Promise.all([
        fetchDiscoverCities(),
        fetchDiscoverLists(city),
        fetchFriendsGoPicks(city),
        user?.id ? fetchFollowing(user.id).then((rows: string[]) => rows.length).catch(() => -1) : Promise.resolve(0),
        city.trim()
          ? fetchCityProgress(city).catch(() => null)
          : needsCityChoice
            ? fetchCityProgress('').catch(() => null)
            : Promise.resolve(null),
        user?.id ? fetchBestMeals(user.id).catch(() => [] as ShareMeal[]) : Promise.resolve([] as ShareMeal[]),
        user?.id ? fetchScanStreak(user.id).catch(() => null) : Promise.resolve(null),
      ]);
      if (request !== loadRequest.current) return;
      setCities(nextCities);
      setLists(nextLists);
      setFriendsPicks(nextFriends);
      setFollowingCount(following);
      setProgress(nextProgress);
      setOwnMeals(meals);
      setOwnStreak(streak);
    } catch {
      if (request === loadRequest.current) setError('Could not load Discover');
    } finally {
      if (request === loadRequest.current) setIsLoading(false);
    }
  }, [user?.id, needsCityChoice]);

  useFocusEffect(
    useCallback(() => {
      const city = showingGlobal ? '' : selectedCity.trim() || user?.city?.trim() || '';
      if (!selectedCity && city) setSelectedCity(city);
      void load(city);
    }, [load, selectedCity, showingGlobal, user?.city]),
  );

  useEffect(() => {
    const detected = location.location?.city?.trim();
    if (!detected) return;
    if (!selectedCity.trim()) {
      setSelectedCity(detected);
      void load(detected);
    }
  }, [load, location.location?.city, selectedCity]);

  const loadNearby = useCallback(async () => {
    if (!location.location) return;
    setIsLoading(true);
    setError(null);
    try {
      const rows = await fetchNearbyRestaurants(
        location.location.latitude,
        location.location.longitude,
      );
      setNearbyRows(rows);
    } catch {
      setError('Could not load nearby restaurants');
    } finally {
      setIsLoading(false);
    }
  }, [location.location]);

  useEffect(() => {
    if (nearMe && location.phase === 'ready') void loadNearby();
  }, [loadNearby, location.phase, nearMe]);

  const runSearch = useCallback(
    async (nextQuery: string, offset: number, append: boolean) => {
      const trimmed = normalizeDiscoverSearch(nextQuery);
      if (append && searchPending.current) return;
      const request = ++searchRequest.current;
      searchPending.current = false;
      setError(null);
      if (!trimmed) {
        setSearchRows([]);
        setSearchHasMore(false);
        searchOffset.current = 0;
        setIsSearching(false);
        return;
      }
      searchPending.current = true;
      setIsSearching(true);
      if (!append) {
        setSearchRows([]);
        setSearchHasMore(false);
        searchOffset.current = 0;
      }
      try {
        const page = await searchCityRestaurants(selectedCity, trimmed, {
          limit: DISCOVER_SEARCH_PAGE_SIZE,
          offset,
        });
        if (request !== searchRequest.current) return;
        setSearchRows((current) => (append ? [...current, ...page] : page));
        setSearchHasMore(page.length === DISCOVER_SEARCH_PAGE_SIZE);
        searchOffset.current = offset + page.length;
      } catch {
        if (request === searchRequest.current) setError('Could not search restaurants');
      } finally {
        if (request === searchRequest.current) {
          searchPending.current = false;
          setIsSearching(false);
        }
      }
    },
    [selectedCity],
  );

  const handleShare = useCallback(async () => {
    if (lists.go_now.length === 0 || isSharing) return;
    setIsSharing(true);
    try {
      const uri = await captureShareCard(cardRef, DISCOVER_SHARE_CARD_ELEMENT_ID);
      await sharePng(uri, {
        filename: DISCOVER_SHARE_CARD_FILENAME,
        dialogTitle: 'Share Go now',
        text: discoverShareText(selectedCity, lists.go_now),
      });
    } catch {
      const copied = await copyShareText(discoverShareText(selectedCity, lists.go_now)).catch(
        () => false,
      );
      showAlert('Share', copied ? 'Copied the Go now list' : 'Could not create the share card');
    } finally {
      setIsSharing(false);
    }
  }, [isSharing, lists.go_now, selectedCity]);

  const runDishSearch = useCallback(
    async (nextQuery: string, cursor: DishSearchCursor | null, append: boolean) => {
      const trimmed = normalizeDishSearch(nextQuery);
      if (append && searchPending.current) return;
      const request = ++searchRequest.current;
      searchPending.current = false;
      setError(null);
      if (!trimmed) {
        setDishRows([]);
        setDishCursor(null);
        setSearchHasMore(false);
        setIsSearching(false);
        return;
      }
      searchPending.current = true;
      setIsSearching(true);
      if (!append) {
        setDishRows([]);
        setDishCursor(null);
        setSearchHasMore(false);
      }
      const parsedPrice = Number(maxPrice);
      const parsedCals = Number(minCalories);
      try {
        const page = await searchCityDishes(selectedCity, trimmed, {
          limit: DISH_SEARCH_PAGE_SIZE,
          cursor,
          sort: dishSort,
          maxPrice: maxPrice.trim() && Number.isFinite(parsedPrice) ? parsedPrice : null,
          minCalories: minCalories.trim() && Number.isFinite(parsedCals) ? parsedCals : null,
          matchDiet,
          seenDays,
        });
        if (request !== searchRequest.current) return;
        setDishRows((current) => (append ? [...current, ...page] : page));
        const last = page[page.length - 1];
        setDishCursor(last ? dishCursorFrom(last) : cursor);
        setSearchHasMore(page.length === DISH_SEARCH_PAGE_SIZE);
      } catch {
        if (request === searchRequest.current) setError('Could not search dishes');
      } finally {
        if (request === searchRequest.current) {
          searchPending.current = false;
          setIsSearching(false);
        }
      }
    },
    [dishSort, matchDiet, maxPrice, minCalories, seenDays, selectedCity],
  );

  useEffect(() => {
    if (searchMode !== 'dishes') return;
    if (!normalizeDishSearch(query)) return;
    void runDishSearch(query, null, false);
  }, [dishSort, matchDiet, maxPrice, minCalories, query, runDishSearch, searchMode, seenDays]);

  const searching =
    searchMode === 'dishes'
      ? normalizeDishSearch(query).length > 0
      : normalizeDiscoverSearch(query).length > 0;
  const canMatchDiet = dietUsesVegetarianTags(parseDiet(user?.dietary_preferences));
  const hasDiscoverRows = LIST_ORDER.some((kind) => lists[kind].length > 0);

  const sections = useMemo((): DiscoverSection[] => {
    if (searching) {
      return [{ kind: 'search', title: 'Search', empty: 'No restaurants match that name.', rows: searchRows }];
    }
    return LIST_ORDER.map((kind) => ({
      kind,
      title: LIST_COPY[kind].title,
      empty: LIST_COPY[kind].empty,
      rows: lists[kind],
    }));
  }, [lists, searchRows, searching]);

  const openRestaurant = useCallback(
    (row: DiscoverRestaurant) => {
      router.push({
        pathname: '/(tabs)/restaurant',
        params: { name: row.restaurantName, city: row.city },
      });
    },
    [router],
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title="Discover" onBack={() => router.back()} backTestID="discover-back" />
      </View>
      <Text testID="discover-city-label" style={styles.note}>
        {showingNearby
          ? `Near you${location.location?.city ? ` in ${location.location.city}` : ''}. Distances use a rounded location.`
          : `Nearby Go and Avoid lists for ${cityLabel}.`}
      </Text>
      <View style={styles.nearMeRow}>
        <Chip
          testID="discover-near-me"
          label="Near me"
          selected={showingNearby}
          accessibilityLabel="Near me"
          onPress={() => {
            setNearMe(true);
            void location.begin();
          }}
        />
        {nearMe ? (
          <Chip
            testID="discover-near-me-off"
            label="City lists"
            selected={false}
            accessibilityLabel="Show city lists"
            onPress={() => {
              setNearMe(false);
              setError(null);
              location.dismissRationale();
            }}
          />
        ) : null}
      </View>
      <LocationRationale
        phase={nearMe ? location.phase : 'idle'}
        cityLabel={selectedCity.trim() || user?.city?.trim() || 'your chosen city'}
        onContinue={() => { void location.confirmRationale(); }}
        onDismiss={() => {
          location.dismissRationale();
          setNearMe(false);
        }}
        onOpenSettings={() => { void location.openSettings(); }}
      />
      {showingNearby ? null : user?.city?.trim() &&
      !isLoading &&
      !error &&
      !searching &&
      !showingGlobal &&
      !progress?.sparse &&
      !hasDiscoverRows ? (
        <EmptyState
          testID="discover-empty-data"
          icon={<Icon name="map" size={32} color={COLORS.gray300} />}
          title="No Discover data for this city"
          body="Scan a receipt here, or view global top picks while this city fills in."
          ctaLabel="Show global picks"
          onCtaPress={() => {
            setShowingGlobal(true);
            setSelectedCity('');
          }}
        />
      ) : null}
      {showingNearby ? null : (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.cityRow}
        testID="discover-city-chips"
      >
        {cities.map((city) => {
          const active = cityKey(city.city) === cityKey(selectedCity);
          return (
            <TouchableOpacity
              key={city.cityKey}
              testID={`discover-city-${city.cityKey}`}
              style={[styles.cityChip, active ? styles.cityChipActive : null]}
              onPress={() => {
                searchRequest.current += 1;
                searchPending.current = false;
                searchOffset.current = 0;
                setIsSearching(false);
                setSearchHasMore(false);
                setShowingGlobal(false);
                setNearMe(false);
                setSelectedCity(city.city);
                setQuery('');
                setSearchRows([]);
                setDishRows([]);
                setDishCursor(null);
                void load(city.city);
              }}
            >
              <Text style={[styles.cityChipText, active ? styles.cityChipTextActive : null]}>
                {city.city}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      )}
      <SegmentedControl
        testID="discover-search-mode"
        value={searchMode}
        onChange={(mode) => {
          setSearchMode(mode);
          if (mode === 'restaurants') {
            setDishRows([]);
            setDishCursor(null);
            if (normalizeDiscoverSearch(query)) void runSearch(query, 0, false);
          } else {
            setSearchRows([]);
            if (normalizeDishSearch(query)) void runDishSearch(query, null, false);
          }
        }}
        options={[
          {
            id: 'restaurants',
            label: 'Restaurants',
            testID: 'discover-search-mode-restaurants',
            accessibilityLabel: 'Search restaurants',
          },
          {
            id: 'dishes',
            label: 'Dishes',
            testID: 'discover-search-mode-dishes',
            accessibilityLabel: 'Search dishes',
          },
        ]}
      />
      <TextInput
        testID="discover-search"
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          if (searchMode !== 'dishes') void runSearch(value, 0, false);
        }}
        placeholder={
          searchMode === 'dishes' ? 'Search dishes in this city' : 'Search restaurants in this city'
        }
        accessibilityLabel={
          searchMode === 'dishes' ? 'Search dishes in this city' : 'Search restaurants in this city'
        }
        placeholderTextColor={COLORS.gray500}
        style={styles.search}
      />
      {searchMode === 'dishes' ? (
        <View style={styles.filterBlock}>
          <SegmentedControl
            testID="discover-dish-sort"
            value={dishSort}
            onChange={setDishSort}
            options={[
              {
                id: 'bitter',
                label: 'Score',
                testID: 'discover-dish-sort-bitter',
                accessibilityLabel: 'Sort by score',
              },
              {
                id: 'price',
                label: 'Price',
                testID: 'discover-dish-sort-price',
                accessibilityLabel: 'Sort by price',
              },
              {
                id: 'value',
                label: 'Calories per dollar',
                testID: 'discover-dish-sort-value',
                accessibilityLabel: 'Sort by calories per dollar',
              },
            ]}
          />
          <View style={styles.modeRow}>
            <TextInput
              testID="discover-dish-max-price"
              accessibilityLabel="Maximum price"
              value={maxPrice}
              onChangeText={setMaxPrice}
              placeholder="Max price"
              placeholderTextColor={COLORS.gray500}
              keyboardType="decimal-pad"
              style={styles.filterInput}
            />
            <TextInput
              testID="discover-dish-min-cals"
              accessibilityLabel="Minimum calories"
              value={minCalories}
              onChangeText={setMinCalories}
              placeholder="Min calories"
              placeholderTextColor={COLORS.gray500}
              keyboardType="number-pad"
              style={styles.filterInput}
            />
          </View>
          <View style={styles.modeRow}>
            <TouchableOpacity
              testID="discover-dish-seen-any"
              accessibilityRole="button"
              accessibilityLabel="Any time"
              accessibilityState={{ selected: seenDays == null }}
              style={[styles.modeChip, seenDays == null ? styles.cityChipActive : null]}
              onPress={() => setSeenDays(null)}
            >
              <Text style={[styles.cityChipText, seenDays == null ? styles.cityChipTextActive : null]}>
                Any time
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="discover-dish-seen-30"
              accessibilityRole="button"
              accessibilityLabel="Last 30 days"
              accessibilityState={{ selected: seenDays === 30 }}
              style={[styles.modeChip, seenDays === 30 ? styles.cityChipActive : null]}
              onPress={() => setSeenDays(30)}
            >
              <Text style={[styles.cityChipText, seenDays === 30 ? styles.cityChipTextActive : null]}>
                Last 30 days
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="discover-dish-seen-90"
              accessibilityRole="button"
              accessibilityLabel="Last 90 days"
              accessibilityState={{ selected: seenDays === 90 }}
              style={[styles.modeChip, seenDays === 90 ? styles.cityChipActive : null]}
              onPress={() => setSeenDays(90)}
            >
              <Text style={[styles.cityChipText, seenDays === 90 ? styles.cityChipTextActive : null]}>
                Last 90 days
              </Text>
            </TouchableOpacity>
            {canMatchDiet ? (
              <TouchableOpacity
                testID="discover-dish-diet"
                accessibilityRole="button"
                accessibilityLabel="Match my diet"
                accessibilityState={{ selected: matchDiet }}
                style={[styles.modeChip, matchDiet ? styles.cityChipActive : null]}
                onPress={() => setMatchDiet((current) => !current)}
              >
                <Text style={[styles.cityChipText, matchDiet ? styles.cityChipTextActive : null]}>
                  Match my diet
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}
      <SkeletonCrossfade
        loading={isLoading && !hasDiscoverRows}
        skeleton={<ListSkeleton testID="discover-skeleton" accessibilityLabel="Loading Discover lists" />}
        style={styles.flex}
      >
      {error ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            testID="discover-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry"
            style={styles.retryButton}
            onPress={() => {
              if (searchMode === 'dishes' && normalizeDishSearch(query)) {
                void runDishSearch(query, null, false);
                return;
              }
              if (searchMode !== 'dishes' && normalizeDiscoverSearch(query)) {
                void runSearch(query, 0, false);
                return;
              }
              if (nearMe && location.location) {
                void loadNearby();
                return;
              }
              void load(selectedCity);
            }}
          >
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : showingNearby && !searching ? (
        <FlatList
          data={nearbyRows}
          keyExtractor={(item) => `${item.cityKey}-${item.restaurantKey}`}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text testID="discover-empty-nearby" style={styles.emptyText}>
              {location.phase === 'denied' || location.phase === 'unavailable'
                ? `No live location. Showing ${cityLabel} after you pick a city.`
                : isLoading
                  ? 'Finding restaurants near you…'
                  : 'No restaurants with a map pin near you yet. Choose City lists to see restaurants in your city.'}
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              testID="discover-nearby-row"
              style={styles.row}
              onPress={() =>
                openRestaurant({
                  restaurantKey: item.restaurantKey,
                  cityKey: item.cityKey,
                  restaurantName: item.restaurantName,
                  city: item.city,
                  score: item.score ?? 0,
                  band: item.band ?? 'meh',
                  confidence: item.confidence ?? 'low',
                  sampleCount: item.sampleCount,
                  reviewCount: 0,
                  scoreDelta: null,
                  sparkline: [],
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`${item.restaurantName}, ${formatDistanceKm(item.distanceKm)}`}
            >
              <View style={styles.rowCopy}>
                <Text style={styles.name}>{item.restaurantName}</Text>
                <Text testID="discover-nearby-distance" style={styles.meta}>
                  {item.city || 'City unknown'}
                  {` · ${formatDistanceKm(item.distanceKm)}`}
                  {item.signal === 'go' ? ' · Go' : ''}
                  {item.signal === 'avoid' ? ' · Avoid' : ''}
                  {item.confidence ? ` · ${item.confidence} confidence` : ''}
                </Text>
              </View>
              {item.score != null ? (
                <View style={styles.scoreBlock}>
                  <Text
                    testID="discover-nearby-score"
                    style={[styles.score, { color: bitterBandColor(item.score) }]}
                  >
                    {formatBitterScore(item.score)}
                  </Text>
                  <Text style={[styles.scoreLabel, { color: bitterBandColor(item.score) }]}>
                    {bitterBandLabel(item.score)}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          )}
        />
      ) : searchMode === 'dishes' && searching ? (
        <FlatList
          data={dishRows}
          keyExtractor={(item) => `${item.cityKey}-${item.restaurantKey}-${item.itemKey}`}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text testID="discover-empty-dishes" style={styles.emptyText}>
              {isSearching ? 'Searching…' : 'No dishes match that search.'}
            </Text>
          }
          renderItem={({ item }) => (
            <ListRow
              testID="discover-dish-row"
              title={item.itemName}
              subtitle={`${item.restaurantName} · ${
                item.typicalPrice == null ? 'Price unknown' : formatCurrency(item.typicalPrice)
              } · ${item.typicalCalories == null ? 'Calories unknown' : `${item.typicalCalories} cal`}${
                item.caloriesPerDollar == null ? '' : ` · ${formatCaloriesPerDollar(item.caloriesPerDollar)}`
              } · ${item.sampleCount} samples`}
              trailing={
                <BitterScaleBadge
                  compact
                  testID="discover-dish-score"
                  score={{
                    restaurantKey: item.restaurantKey,
                    cityKey: item.cityKey,
                    restaurantName: item.restaurantName,
                    city: item.city,
                    itemKey: item.itemKey,
                    score: item.score,
                    rawScore: item.score,
                    band: item.band,
                    bandLabel: item.bandLabel || bitterBandLabel(item.score),
                    confidence: item.confidence,
                    sampleCount: item.sampleCount,
                    components: emptyBitterComponents(),
                  }}
                />
              }
              onPress={() =>
                router.push({
                  pathname: '/(tabs)/dish',
                  params: {
                    city_key: item.cityKey,
                    restaurant_key: item.restaurantKey,
                    item_key: item.itemKey,
                    return_to: 'discover',
                  },
                })
              }
            />
          )}
          ListFooterComponent={
            searchHasMore ? (
              <TouchableOpacity
                testID="discover-dish-more"
                accessibilityRole="button"
                accessibilityLabel="More dish results"
                style={styles.moreButton}
                onPress={() => void runDishSearch(query, dishCursor, true)}
              >
                <Text style={styles.retry}>More results</Text>
              </TouchableOpacity>
            ) : null
          }
        />
      ) : (
        <FlatList
          data={sections}
          keyExtractor={(item) => item.kind}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            searching ? null : (
              <View>
                {!user?.city?.trim() && !selectedCity.trim() ? (
                  <View style={styles.noCity}>
                    <EmptyState
                      testID="discover-empty-city"
                      icon={<Icon name="map" size={32} color={COLORS.gray300} />}
                      title="Set your city"
                      body="Set your city on Profile, or scan a receipt to add the first rating from where you ate. You can also explore another city below."
                      ctaLabel="Open Profile"
                      onCtaPress={() => router.push('/(tabs)/profile')}
                    />
                    <Button
                      testID="discover-no-city-scan"
                      title="Scan a receipt"
                      variant="secondary"
                      onPress={() => router.push('/(tabs)/scan')}
                    />
                    {progress && progress.fallbackCities.length > 0 ? (
                      <>
                        <Text style={styles.sectionTitle} accessibilityRole="header">
                          Explore other cities
                        </Text>
                        {progress.fallbackCities.map((fallback) => (
                          <ListRow
                            key={fallback.cityKey}
                            testID={'discover-no-city-' + fallback.cityKey}
                            title={fallback.city}
                            subtitle={
                              String(fallback.scanCount) +
                              (fallback.scanCount === 1 ? ' backed scan · ' : ' backed scans · ') +
                              String(fallback.dinerCount) +
                              (fallback.dinerCount === 1 ? ' diner' : ' diners')
                            }
                            onPress={() => {
                              setShowingGlobal(false);
                              setSelectedCity(fallback.city);
                            }}
                          />
                        ))}
                      </>
                    ) : null}
                  </View>
                ) : null}
                {!user?.city?.trim() && selectedCity.trim() ? (
                  <ListRow
                    testID="discover-save-city"
                    title="Set your home city"
                    subtitle="Save a city on your Profile to see it first."
                    onPress={() => router.push('/(tabs)/profile')}
                  />
                ) : null}
                {!isLoading &&
                !error &&
                !showingGlobal &&
                progress?.sparse &&
                selectedCity.trim() ? (
                  <CityColdStart
                    embedded
                    testID="discover-empty-data"
                    progress={progress}
                    meals={ownMeals}
                    streak={ownStreak}
                    onScan={() => router.push('/(tabs)/scan')}
                    onInvite={() => {
                      void shareCityInvite(selectedCity).catch(() => {
                        showAlert('Share', 'Could not share the invite');
                      });
                    }}
                    onOpenCity={(city) => {
                      setShowingGlobal(false);
                      setSelectedCity(city);
                      void load(city);
                    }}
                    onOpenLeaderboard={(scope) =>
                      router.push({ pathname: '/(tabs)/leaderboard', params: { scope } })
                    }
                    onShowGlobal={() => {
                      setShowingGlobal(true);
                      setSelectedCity('');
                    }}
                  />
                ) : null}
                <View
                  ref={cardRef}
                  collapsable={false}
                  nativeID={DISCOVER_SHARE_CARD_ELEMENT_ID}
                >
                  <DiscoverShareCard city={selectedCity} rows={lists.go_now} />
                </View>
                <View style={styles.section}>
                  <Text testID="discover-section-friends" style={styles.sectionTitle}>
                    Friends&apos; picks
                  </Text>
                  {followingCount === 0 && friendsPicks.length === 0 ? (
                    <EmptyState
                      testID="discover-empty-friends"
                      icon={<Icon name="users" size={32} color={COLORS.gray300} />}
                      title="No follows yet"
                      body="Follow diners to see their recent Go picks here."
                      ctaLabel="Find diners"
                      onCtaPress={() => router.push('/(tabs)/leaderboard')}
                    />
                  ) : friendsPicks.length === 0 ? (
                    <Text testID="discover-empty-friends" style={styles.emptyText}>
                      No recent Go verdicts from people you follow.
                    </Text>
                  ) : (
                    friendsPicks.map((row) => (
                      <TouchableOpacity
                        key={`friends-${row.cityKey}-${row.restaurantKey}`}
                        testID="discover-friends-row"
                        style={styles.row}
                        onPress={() =>
                          openRestaurant({
                            restaurantKey: row.restaurantKey,
                            cityKey: row.cityKey,
                            restaurantName: row.restaurantName,
                            city: row.city,
                            score: 0,
                            band: 'meh',
                            confidence: 'low',
                            sampleCount: row.goCount,
                            reviewCount: 0,
                            scoreDelta: null,
                            sparkline: [],
                          })
                        }
                      >
                        <View style={styles.rowCopy}>
                          <Text style={styles.name}>{row.restaurantName}</Text>
                          <Text style={styles.meta}>
                            {row.city || 'City unknown'}, {row.goCount} Go
                            {row.goCount === 1 ? '' : 's'} from friends
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))
                  )}
                </View>
                <TouchableOpacity
                  testID="discover-share-card-button"
                  style={[
                    styles.shareButton,
                    lists.go_now.length === 0 ? styles.shareDisabled : null,
                  ]}
                  onPress={() => void handleShare()}
                  disabled={lists.go_now.length === 0 || isSharing}
                >
                  {isSharing ? (
                    <ActivityIndicator color={COLORS.dark} />
                  ) : (
                    <Text style={styles.shareText}>Share Top 5</Text>
                  )}
                </TouchableOpacity>
              </View>
            )
          }
          renderItem={({ item }) => (
            <View style={styles.section}>
              <Text testID={`discover-section-${item.kind}`} style={styles.sectionTitle}>
                {item.title}
              </Text>
              {item.rows.length === 0 ? (
                <Text testID={`discover-empty-${item.kind}`} style={styles.emptyText}>
                  {item.kind === 'search' && isSearching ? 'Searching…' : item.empty}
                </Text>
              ) : (
                item.rows.map((row) => (
                  <TouchableOpacity
                    key={`${item.kind}-${row.cityKey}-${row.restaurantKey}`}
                    testID="discover-row"
                    style={styles.row}
                    onPress={() => openRestaurant(row)}
                  >
                    <View style={styles.rowCopy}>
                      <Text style={styles.name}>{row.restaurantName}</Text>
                      <Text style={styles.meta}>
                        {row.city || 'City unknown'}, {row.sampleCount} samples
                        {item.kind === 'slipping' && row.scoreDelta != null
                          ? `, down ${Math.round(row.scoreDelta)}`
                          : ''}
                      </Text>
                    </View>
                    <ScoreSparkline
                      points={row.sparkline}
                      testID={`discover-sparkline-${row.restaurantKey}`}
                    />
                    <View style={styles.scoreBlock}>
                      <Text
                        testID="discover-score"
                        style={[styles.score, { color: bitterBandColor(row.score) }]}
                      >
                        {formatBitterScore(row.score)}
                      </Text>
                      <Text
                        testID="discover-score-label"
                        style={[styles.scoreLabel, { color: bitterBandColor(row.score) }]}
                        numberOfLines={1}
                      >
                        {bitterBandLabel(row.score)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}
          ListFooterComponent={
            searching && searchHasMore ? (
              <TouchableOpacity
                testID="discover-search-more"
                onPress={() => void runSearch(query, searchOffset.current, true)}
              >
                <Text style={styles.retry}>More results</Text>
              </TouchableOpacity>
            ) : null
          }
        />
      )}
      </SkeletonCrossfade>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  back: { padding: THEME.spacing.sm },
  title: { color: COLORS.white, fontSize: THEME.fonts.lg, fontWeight: '600' },
  note: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  nearMeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  cityRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  cityChip: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.full,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  cityChipActive: {
    borderColor: COLORS.gray500,
    backgroundColor: COLORS.surfaceOverlay,
  },
  cityChipText: { color: COLORS.textSecondary, fontSize: THEME.fonts.sm },
  cityChipTextActive: { color: COLORS.white, fontWeight: THEME.weight.semibold },
  search: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    backgroundColor: COLORS.surface,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    minHeight: THEME.minTouch,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  segment: {
    flexDirection: 'row',
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    padding: THEME.spacing.xs,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    gap: THEME.spacing.xs,
  },
  segmentItem: {
    flex: 1,
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: THEME.borderRadius.sm,
  },
  segmentItemOn: {
    backgroundColor: COLORS.surfaceOverlay,
  },
  segmentText: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  segmentTextOn: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
  },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  modeChip: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  filterBlock: { gap: THEME.spacing.xs },
  filterInput: {
    flex: 1,
    minHeight: THEME.minTouch,
    backgroundColor: COLORS.surface,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  moreButton: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  loader: { marginTop: THEME.spacing.xl },
  list: { padding: THEME.spacing.md, gap: THEME.spacing.md },
  noCity: {
    gap: THEME.spacing.sm,
    paddingBottom: THEME.spacing.md,
  },
  section: { gap: THEME.spacing.sm, marginBottom: THEME.spacing.md },
  sectionTitle: { color: COLORS.white, fontSize: THEME.fonts.base, fontWeight: '600' },
  row: {
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  rowCopy: { flex: 1, gap: THEME.spacing.xs },
  name: { color: COLORS.white, fontSize: THEME.fonts.base, fontWeight: '600' },
  meta: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  scoreBlock: { alignItems: 'flex-end', minWidth: THEME.spacing.xxxl, flexShrink: 0 },
  score: { fontSize: THEME.fonts.lg, fontWeight: THEME.weight.semibold },
  scoreLabel: { color: COLORS.gray300, fontSize: THEME.fonts.xs, textAlign: 'right' },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: { color: COLORS.gray400, fontSize: THEME.fonts.base, textAlign: 'center' },
  retry: { color: COLORS.link, fontWeight: THEME.weight.semibold },
  retryButton: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  shareButton: {
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    marginTop: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingVertical: THEME.spacing.sm,
    alignItems: 'center',
  },
  shareDisabled: { opacity: 0.5 },
  shareText: { color: COLORS.dark, fontWeight: THEME.weight.semibold },
});
