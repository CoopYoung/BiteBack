import { ReactNode } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, THEME } from '@/constants/colors';

interface ScreenProps {
  children: ReactNode;
  testID?: string;
  padded?: boolean;
  style?: ViewStyle;
}

/** Shared page chrome: safe-area top, one left edge, one page padding. */
export function Screen({ children, testID, padded = true, style }: ScreenProps) {
  return (
    <SafeAreaView testID={testID} style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={[styles.body, padded ? styles.padded : null, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  body: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  padded: {
    paddingHorizontal: THEME.pagePadding,
  },
});
