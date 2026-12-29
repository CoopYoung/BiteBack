import { View, Text, StyleSheet } from 'react-native';
import { Icon } from '@/components/Icon';
import { COLORS, THEME } from '@/constants/colors';

export function SplashScreen() {
  return (
    <View style={styles.container}>
      <Icon name="receipt" size={48} color={COLORS.gray300} />
      <Text style={styles.title}>BiteBack</Text>
      <Text style={styles.tagline}>More bread for your bread</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.md,
  },
  title: {
    fontSize: THEME.fonts.xxxl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
  },
  tagline: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
});
