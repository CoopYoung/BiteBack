import { ActivityIndicator, FlatList, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import {
  describePriceTrend,
  describeQuote,
  type PriceTrend,
  type PriceVerdict,
  type TrendDirection,
} from '@/lib/prices';

interface PriceOutlookProps {
  restaurantTrend: PriceTrend | null;
  itemTrends: PriceTrend[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

function directionColor(direction: TrendDirection): string {
  if (direction === 'down') return COLORS.excellent;
  if (direction === 'up') return COLORS.poor;
  return COLORS.gray400;
}

function verdictColor(verdict: PriceVerdict): string {
  if (verdict === 'below') return COLORS.excellent;
  if (verdict === 'above') return COLORS.poor;
  return COLORS.gray400;
}

export function PriceOutlook({
  restaurantTrend,
  itemTrends,
  isLoading,
  error,
  onRetry,
}: PriceOutlookProps) {
  const restaurantCopy = restaurantTrend ? describePriceTrend(restaurantTrend) : null;

  const renderItem = ({ item }: { item: PriceTrend }) => {
    const comparison = describeQuote(item);
    const itemCopy = describePriceTrend(item);
    return (
      <View style={styles.itemRow} testID={`price-outlook-item-${item.itemName}`}>
        <Text style={styles.itemName}>{item.itemName}</Text>
        <Text style={[styles.itemMeta, { color: verdictColor(item.verdict) }]}>
          {comparison ?? 'No crowd price for this item yet'}
        </Text>
        {itemCopy !== restaurantCopy ? (
          <Text style={[styles.itemMeta, { color: directionColor(item.direction) }]}>
            {itemCopy}
          </Text>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.card} testID="price-outlook">
      <Text style={styles.title}>Price outlook</Text>
      {isLoading ? (
        <ActivityIndicator color={COLORS.white} style={styles.loader} />
      ) : null}
      {error ? (
        <View style={styles.errorBlock}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={onRetry} style={styles.retryButton} testID="price-outlook-retry">
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {!isLoading && !error && restaurantTrend ? (
        <Text
          style={[styles.summary, { color: directionColor(restaurantTrend.direction) }]}
          testID="price-outlook-summary"
        >
          {describePriceTrend(restaurantTrend)}
        </Text>
      ) : null}
      {itemTrends.length > 0 ? (
        <FlatList
          data={itemTrends}
          keyExtractor={(item, index) => `${item.itemName ?? 'item'}-${index}`}
          renderItem={renderItem}
          scrollEnabled={false}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  summary: {
    fontSize: THEME.fonts.base,
  },
  loader: {
    alignSelf: 'flex-start',
  },
  errorBlock: {
    gap: THEME.spacing.sm,
  },
  errorText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  retryButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  retryText: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  itemRow: {
    paddingTop: THEME.spacing.sm,
    gap: THEME.spacing.xs,
  },
  itemName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  itemMeta: {
    fontSize: THEME.fonts.sm,
  },
});
