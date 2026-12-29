import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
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
import { ListSkeleton } from '@/components/ListSkeleton';
import { useAuth } from '@/contexts/AuthContext';
import { DiscoverShareCard } from '@/components/DiscoverShareCard';
import { ScoreSparkline } from '@/components/ScoreSparkline';
import {
  fetchDiscoverCities,
  fetchDiscoverLists,
  fetchFriendsGoPicks,
  fetchFollowing,
  searchCityRestaurants,
  type DiscoverCity,
  type DiscoverListKind,
  type DiscoverRestaurant,
  type FriendsGoPick,
} from '@/lib/api';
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
import { bitterBandColor, formatBitterScore } from '@/lib/bitterScale';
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
  const params = useLocalSearchParams<{ city?: string; q?: string; global?: string }>();
  const { user } = useAuth();
  const cardRef = useRef<View | null>(null);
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
  const [searchRows, setSearchRows] = useState<DiscoverRestaurant[]>([]);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchOffset = useRef(0);
  const loadRequest = useRef(0);
  const searchRequest = useRef(0);
  const searchPending = useRef(false);

  const cityLabel = selectedCity.trim() || 'every city';

  useEffect(() => {
    router.setParams({
      city: showingGlobal ? '' : selectedCity,
      q: query,
      global: showingGlobal ? '1' : '',
    });
  }, [query, router, selectedCity, showingGlobal]);

  const load = useCallback(async (city: string) => {
    const request = ++loadRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const [nextCities, nextLists, nextFriends, following] = await Promise.all([
        fetchDiscoverCities(),
        fetchDiscoverLists(city),
        fetchFriendsGoPicks(city),
        user?.id ? fetchFollowing(user.id).then((rows: string[]) => rows.length).catch(() => -1) : Promise.resolve(0),
      ]);
      if (request !== loadRequest.current) return;
      setCities(nextCities);
      setLists(nextLists);
      setFriendsPicks(nextFriends);
      setFollowingCount(following);
    } catch {
      if (request === loadRequest.current) setError('Could not load Discover');
    } finally {
      if (request === loadRequest.current) setIsLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      const city = showingGlobal ? '' : selectedCity.trim() || user?.city?.trim() || '';
      if (!selectedCity && city) setSelectedCity(city);
      void load(city);
    }, [load, selectedCity, showingGlobal, user?.city]),
  );

  const runSearch = useCallback(
    async (nextQuery: string, offset: number, append: boolean) => {
      const trimmed = normalizeDiscoverSearch(nextQuery);
      if (append && searchPending.current) return;
      const request = ++searchRequest.current;
      searchPending.current = false;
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

  const searching = normalizeDiscoverSearch(query).length > 0;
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
        Nearby Go and Avoid lists for {cityLabel}. No live GPS.
      </Text>
      {!user?.city?.trim() ? (
        <EmptyState
          testID="discover-empty-city"
          icon={<Icon name="map" size={32} color={COLORS.gray300} />}
          title="Set your city"
          body="Discover uses your city for Go now and Avoid lists. Until then, global top picks are shown."
          ctaLabel="Open Profile"
          onCtaPress={() => router.push('/(tabs)/profile')}
        />
      ) : !isLoading && !error && !searching && !showingGlobal && !hasDiscoverRows ? (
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
      <View style={styles.cityRow}>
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
                setSelectedCity(city.city);
                setQuery('');
                setSearchRows([]);
                void load(city.city);
              }}
            >
              <Text style={[styles.cityChipText, active ? styles.cityChipTextActive : null]}>
                {city.city}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <TextInput
        testID="discover-search"
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          void runSearch(value, 0, false);
        }}
        placeholder="Search restaurants in this city"
        placeholderTextColor={COLORS.gray500}
        style={styles.search}
      />
      {isLoading ? (
        <ListSkeleton testID="discover-skeleton" accessibilityLabel="Loading Discover lists" />
      ) : error ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity testID="discover-retry" onPress={() => void load(selectedCity)}>
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={sections}
          keyExtractor={(item) => item.kind}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            searching ? null : (
              <View>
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
                        style={styles.scoreLabel}
                        numberOfLines={1}
                      >
                        Bitter Scale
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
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
  cityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  cityChip: {
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  cityChipActive: {
    borderColor: COLORS.gray500,
    backgroundColor: COLORS.surfaceOverlay,
  },
  cityChipText: { color: COLORS.gray300, fontSize: THEME.fonts.sm },
  cityChipTextActive: { color: COLORS.white, fontWeight: '600' },
  search: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  loader: { marginTop: THEME.spacing.xl },
  list: { padding: THEME.spacing.md, gap: THEME.spacing.md },
  section: { gap: THEME.spacing.sm, marginBottom: THEME.spacing.md },
  sectionTitle: { color: COLORS.white, fontSize: THEME.fonts.base, fontWeight: '600' },
  row: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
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
  retry: { color: COLORS.link, fontWeight: '600' },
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
