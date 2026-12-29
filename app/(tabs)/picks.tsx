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
import { ArrowLeft } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { fetchRestaurantSpots, fetchScannedRestaurantNames } from '@/lib/api';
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
  const limit = recommendationLimit(user?.is_premium === true);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const [spots, scanned] = await Promise.all([
        fetchRestaurantSpots({ city: user.city }),
        fetchScannedRestaurantNames(user.id),
      ]);
      setPicks(crowdPicks(spots, user.city, scanned, limit));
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
        <TouchableOpacity testID="picks-back" onPress={() => router.back()} style={styles.back}>
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>Crowd picks</Text>
      </View>
      <Text testID="picks-note" style={styles.note}>
        Best calories per dollar in {user?.city?.trim() || 'every city'}. Places you already scanned are left out. This is crowd data, not a trained model.
      </Text>
      <Text testID="picks-limit" style={styles.note}>
        {user?.is_premium === true ? 'Premium shows up to 10.' : 'Free plan shows up to 3.'}
      </Text>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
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
            <Text testID="picks-empty" style={styles.emptyText}>
              No new picks yet
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              testID="picks-row"
              style={styles.row}
              onPress={() =>
                router.push({ pathname: '/(tabs)/restaurant', params: { name: item.restaurantName } })
              }
            >
              <Text style={styles.name}>{item.restaurantName}</Text>
              <Text style={styles.city}>{item.city || 'City unknown'}</Text>
              <Text testID="picks-score" style={[styles.score, { color: getScoreColor(item.bestScore) }]}>
                {item.bestScore.toFixed(0)} cals/$
              </Text>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.dark },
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
  retry: { color: COLORS.primary, fontWeight: '600' },
});
