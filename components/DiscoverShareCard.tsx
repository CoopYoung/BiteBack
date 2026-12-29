import { StyleSheet, Text, View } from 'react-native';
import { bitterBandColor, formatBitterScore } from '@/lib/bitterScale';
import type { DiscoverRestaurant } from '@/lib/discover';
import { DISCOVER_SHARE_TOP_N } from '@/lib/discover';
import { COLORS, THEME } from '@/constants/colors';

interface DiscoverShareCardProps {
  city: string;
  rows: DiscoverRestaurant[];
}

export function DiscoverShareCard({ city, rows }: DiscoverShareCardProps) {
  const top = rows.slice(0, DISCOVER_SHARE_TOP_N);
  return (
    <View testID="discover-share-card" style={styles.card}>
      <Text style={styles.brand}>Bite Back</Text>
      <Text style={styles.tagline}>More bread for your bread</Text>
      <Text style={styles.heading}>
        {city.trim() ? `Go now in ${city.trim()}` : 'Go now'}
      </Text>
      {top.length === 0 ? (
        <Text style={styles.empty}>No Go now restaurants in this city yet.</Text>
      ) : (
        top.map((row, index) => {
          const color = bitterBandColor(row.score);
          return (
            <View key={`${row.restaurantKey}|${row.cityKey}`} style={styles.row}>
              <Text style={styles.rank}>{index + 1}</Text>
              <View style={styles.copy}>
                <Text testID="discover-share-restaurant" style={styles.name}>
                  {row.restaurantName}
                </Text>
                <Text style={styles.meta}>{row.city || 'City unknown'}</Text>
              </View>
              <Text style={[styles.score, { color }]}>{formatBitterScore(row.score)}</Text>
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.dark,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  brand: {
    color: COLORS.primary,
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
  },
  tagline: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  heading: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    marginTop: THEME.spacing.sm,
  },
  empty: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
  rank: {
    color: COLORS.primary,
    fontSize: THEME.fonts.lg,
    fontWeight: '700',
    width: THEME.spacing.lg,
  },
  copy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  name: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  meta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  score: {
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
  },
});
