import { View, Text, StyleSheet } from 'react-native';
import { formatCaloriesPerDollar } from '@/lib/utils';
import type { ShareMeal } from '@/lib/shareCard';
import { COLORS, THEME } from '@/constants/colors';

interface ShareCardProps {
  displayName: string;
  meals: ShareMeal[];
}

export function ShareCard({ displayName, meals }: ShareCardProps) {
  return (
    <View testID="share-card" style={styles.card}>
      <Text style={styles.brand}>BiteBack</Text>
      <Text style={styles.tagline}>More bread for your bread</Text>
      <Text style={styles.name}>{displayName}</Text>
      <Text style={styles.heading}>Best calories per dollar</Text>
      {meals.length === 0 ? (
        <Text style={styles.empty}>Save a scored receipt to share a card.</Text>
      ) : (
        meals.map((meal) => (
          <View key={meal.id} style={styles.meal}>
            <View style={styles.mealCopy}>
              <Text testID="share-card-restaurant" style={styles.restaurant}>
                {meal.restaurantName}
              </Text>
              <Text style={styles.label}>{formatCaloriesPerDollar(meal.score)}</Text>
            </View>
            <Text style={styles.score}>{meal.score.toFixed(0)}</Text>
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
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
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
  name: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
    marginTop: THEME.spacing.sm,
  },
  heading: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  empty: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.sm,
  },
  meal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
  mealCopy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  restaurant: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  label: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  score: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
});
