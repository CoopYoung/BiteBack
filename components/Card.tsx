import { ReactNode } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface CardProps {
  children: ReactNode;
  testID?: string;
  raised?: boolean;
  padded?: boolean;
  style?: ViewStyle;
}

/** Elevated surface with a hairline border. No drop shadow. */
export function Card({
  children,
  testID,
  raised = false,
  padded = true,
  style,
}: CardProps) {
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        raised ? styles.raised : null,
        padded ? styles.padded : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  raised: {
    backgroundColor: COLORS.surfaceRaised,
  },
  padded: {
    padding: THEME.spacing.md,
  },
});
