import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ListRow } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchBestMeals,
  fetchCityProgress,
  fetchRestaurantSpots,
  fetchScanStreak,
  fetchScannedRestaurantNames,
  type CityProgress,
} from '@/lib/api';
import { CityColdStart } from '@/components/CityColdStart';
import { shareCityInvite } from '@/lib/cityInvite';
import { showAlert } from '@/lib/alert';
import type { ShareMeal } from '@/lib/shareCard';
import { recommendationLimit } from '@/lib/premium';
import { crowdPicks } from '@/lib/recommendations';
import type { RestaurantSpot } from '@/lib/restaurants';
import { getScoreColor } from '@/lib/utils';
import { COLORS, THEME } from '@/constants/colors';

export default function PicksScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [picks, setPicks] = useState<RestaurantSpot[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<CityProgress | null>(null);
  const [ownMeals, setOwnMeals] = useState<ShareMeal[]>([]);
  const [ownStreak, setOwnStreak] = useState<number | null>(null);
  const limit = recommendationLimit(user?.is_premium === true);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const city = user.city?.trim() ?? '';
      const [spots, scanned, nextProgress, meals, streak] = await Promise.all([
        fetchRestaurantSpots({ city: user.city }),
        fetchScannedRestaurantNames(user.id),
        city ? fetchCityProgress(city).catch(() => null) : Promise.resolve(null),
        fetchBestMeals(user.id).catch(() => [] as ShareMeal[]),
        fetchScanStreak(user.id).catch(() => null),
      ]);
      setPicks(crowdPicks(spots, user.city, scanned, limit));
      setProgress(nextProgress);
      setOwnMeals(meals);
      setOwnStreak(streak);
    } catch {
      setError('Could not load picks');
    } finally {
      setIsLoading(false);
    }
  }, [limit, user?.city, user?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title="Crowd picks" onBack={() => router.back()} backTestID="picks-back" />
      </View>
      <Text testID="picks-note" style={styles.note}>
        Best calories per dollar in {user?.city?.trim() || 'every city'}. Places you already scanned are left out. This is crowd data, not a trained model.
      </Text>
      <Text testID="picks-limit" style={styles.note}>
        {user?.is_premium === true ? 'Premium shows up to 10.' : 'Free plan shows up to 3.'}
      </Text>
      {user?.is_premium === true ? null : (
        <TouchableOpacity
          testID="picks-premium-link"
          onPress={() => router.push('/(tabs)/paywall')}
          accessibilityRole="button"
          accessibilityLabel="Upgrade to Premium for 10 crowd picks"
          style={styles.premiumLink}
        >
          <Text style={styles.premiumLinkText}>Upgrade for 10 picks</Text>
        </TouchableOpacity>
      )}
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.white} style={styles.loader} />
      ) : error ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity testID="picks-retry" onPress={() => void load()}>
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={picks}
          keyExtractor={(item) => `${item.restaurantName}|${item.city}`}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            progress?.sparse ? (
              <CityColdStart
                testID="picks-empty"
                progress={progress}
                meals={ownMeals}
                streak={ownStreak}
                onScan={() => router.push('/(tabs)/scan')}
                onInvite={() => {
                  void shareCityInvite(user?.city ?? '').catch(() => {
                    showAlert('Share', 'Could not share the invite');
                  });
                }}
                onOpenLeaderboard={(scope) =>
                  router.push({ pathname: '/(tabs)/leaderboard', params: { scope } })
                }
              />
            ) : (
              <Text testID="picks-empty" style={styles.emptyText}>
                {user?.city?.trim()
                  ? 'No new picks yet. Scan another meal to add your rating.'
                  : 'Set your city on Profile, or scan a receipt to add your first rating.'}
              </Text>
            )
          }
          renderItem={({ item }) => (
            <ListRow
              testID="picks-row"
              title={item.restaurantName}
              subtitle={item.city || 'City unknown'}
              onPress={() =>
                router.push({ pathname: '/(tabs)/restaurant', params: { name: item.restaurantName } })
              }
              trailing={
                <Text testID="picks-score" style={[styles.score, { color: getScoreColor(item.bestScore) }]}>
                  {item.bestScore.toFixed(0)} cal/$
                </Text>
              }
            />
          )}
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
  loader: { marginTop: THEME.spacing.xl },
  list: { padding: THEME.spacing.md, gap: THEME.spacing.sm },
  row: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.xs,
  },
  name: { color: COLORS.white, fontSize: THEME.fonts.base, fontWeight: '600' },
  city: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  score: { fontSize: THEME.fonts.base, fontWeight: '600' },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: { color: COLORS.gray400, fontSize: THEME.fonts.base, textAlign: 'center' },
  retry: { color: COLORS.link, fontWeight: '600' },
  premiumLink: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  premiumLinkText: { color: COLORS.link, fontWeight: '600', fontSize: THEME.fonts.sm },
});
