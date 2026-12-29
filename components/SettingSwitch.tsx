import { Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface SettingSwitchProps {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  testID?: string;
}

/** One yes/no control for every setting. */
export function SettingSwitch({ label, value, onValueChange, testID }: SettingSwitchProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Switch
        testID={testID}
        value={value}
        onValueChange={onValueChange}
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: value }}
        trackColor={{ false: COLORS.gray700, true: COLORS.primary }}
        thumbColor={COLORS.white}
        {...(Platform.OS === 'web' ? ({ activeThumbColor: COLORS.white } as object) : {})}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.md,
  },
  label: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
});
