import { StyleSheet, Text } from 'react-native';
import { CALORIE_ESTIMATE_NOTICE } from '@/lib/calorieSource';
import { COLORS, THEME } from '@/constants/colors';

export function CalorieEstimateNotice({ testID = 'calorie-estimate-notice' }: { testID?: string }) {
  return (
    <Text testID={testID} style={styles.notice} accessibilityRole="text">
      {CALORIE_ESTIMATE_NOTICE}
    </Text>
  );
}

const styles = StyleSheet.create({
  notice: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    lineHeight: 20,
    marginTop: THEME.spacing.sm,
  },
});
