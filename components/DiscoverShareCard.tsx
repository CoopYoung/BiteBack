import { StyleSheet, Text, View } from 'react-native';
import { formatBitterScore } from '@/lib/bitterScale';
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
      <Text style={styles.brand}>BiteBack</Text>
      <Text style={styles.tagline}>More bread for your bread</Text>
      <Text style={styles.heading}>
        {city.trim() ? `Go now in ${city.trim()}` : 'Go now'}
      </Text>
      {top.length === 0 ? (
        <Text style={styles.empty}>No Go now restaurants in this city yet.</Text>
      ) : (
        top.map((row, index) => (
          <View key={`${row.restaurantKey}|${row.cityKey}`} style={styles.row}>
            <Text style={styles.rank}>{index + 1}</Text>
            <View style={styles.copy}>
              <Text testID="discover-share-restaurant" style={styles.name}>
                {row.restaurantName}
              </Text>
              <Text style={styles.meta}>{row.city || 'City unknown'}</Text>
            </View>
            <View style={styles.scoreBlock}>
              <Text style={styles.score}>{formatBitterScore(row.score)}</Text>
              <Text testID="discover-share-score-label" style={styles.scoreLabel}>
                Bitter Scale
              </Text>
            </View>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.gray900,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    padding: THEME.spacing.lg,
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.lg,
  },
  brand: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
  },
  tagline: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  heading: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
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
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    fontWeight: '700',
    width: THEME.spacing.lg,
    fontVariant: ['tabular-nums'],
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
  scoreBlock: {
    alignItems: 'flex-end',
    minWidth: THEME.spacing.xxxl,
    flexShrink: 0,
  },
  score: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  scoreLabel: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.xs,
    textAlign: 'right',
  },
});
