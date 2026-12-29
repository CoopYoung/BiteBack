import { StyleSheet, Text, View } from 'react-native';
import { BitterScaleDial } from '@/components/BitterScaleDial';
import { GlassSurface } from '@/components/GlassSurface';
import { GlossSheen } from '@/components/GlossSheen';
import { bitterBandColor, bitterBandLabel, formatBitterScore, type BitterScore } from '@/lib/bitterScale';
import type { DiscoverRestaurant } from '@/lib/discover';
import { DISCOVER_SHARE_TOP_N } from '@/lib/discover';
import { COLORS, THEME } from '@/constants/colors';

interface DiscoverShareCardProps {
  city: string;
  rows: DiscoverRestaurant[];
}

function asDialScore(row: DiscoverRestaurant): BitterScore {
  return {
    restaurantKey: row.restaurantKey,
    cityKey: row.cityKey,
    restaurantName: row.restaurantName,
    city: row.city,
    itemKey: null,
    score: row.score,
    rawScore: row.score,
    band: row.band,
    bandLabel: bitterBandLabel(row.score),
    confidence: row.confidence,
    sampleCount: row.sampleCount,
    components: {
      value: null,
      taste: null,
      quality: null,
      portion: null,
      wouldOrderAgain: null,
      consistency: null,
    },
  };
}

export function DiscoverShareCard({ city, rows }: DiscoverShareCardProps) {
  const top = rows.slice(0, DISCOVER_SHARE_TOP_N);
  const lead = top[0];
  return (
    <GlassSurface testID="discover-share-card" style={styles.card}>
      <GlossSheen radius={THEME.borderRadius.lg} />
      <Text style={styles.brand}>BiteBack</Text>
      <Text style={styles.heading}>
        {city.trim() ? `Go now in ${city.trim()}` : 'Go now'}
      </Text>
      {top.length === 0 ? (
        <Text style={styles.empty}>No Go now restaurants in this city yet.</Text>
      ) : (
        <>
          {lead ? (
            <View style={styles.lead}>
              <BitterScaleDial
                score={asDialScore(lead)}
                testID="discover-share-dial"
                size={112}
                compact
              />
            </View>
          ) : null}
          {top.map((row, index) => (
            <View key={`${row.restaurantKey}|${row.cityKey}`} style={styles.row}>
              <Text style={styles.rank}>{index + 1}</Text>
              <View style={styles.copy}>
                <Text testID="discover-share-restaurant" style={styles.name}>
                  {row.restaurantName}
                </Text>
                <Text style={styles.meta}>{row.city || 'City unknown'}</Text>
              </View>
              {index === 0 ? null : (
                <View style={styles.scoreBlock}>
                  <Text style={[styles.score, { color: bitterBandColor(row.score) }]}>
                    {formatBitterScore(row.score)}
                  </Text>
                  <Text
                    testID="discover-share-score-label"
                    style={[styles.scoreLabel, { color: bitterBandColor(row.score) }]}
                  >
                    {bitterBandLabel(row.score)}
                  </Text>
                </View>
              )}
            </View>
          ))}
        </>
      )}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: THEME.spacing.lg,
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.lg,
  },
  brand: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
  },
  heading: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  empty: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
  },
  lead: {
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
  },
  leadName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
  rank: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.bold,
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
    fontWeight: THEME.weight.semibold,
  },
  meta: {
    color: COLORS.textSecondary,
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
    fontWeight: THEME.weight.bold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  scoreLabel: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.xs,
    textAlign: 'right',
  },
});
