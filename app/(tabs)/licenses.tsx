import { useCallback } from 'react';
import {
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { DRAFT_NOTICE } from '@/constants/legal';
import { OPEN_SOURCE_LICENSES, type OpenSourceLicense } from '@/constants/licenses';
import { COLORS, THEME } from '@/constants/colors';

export default function LicensesScreen() {
  const router = useRouter();

  const renderItem = useCallback(
    ({ item }: { item: OpenSourceLicense }) => (
      <View style={styles.row} testID="license-row">
        <Text style={styles.name}>{item.name}</Text>
        <Text style={styles.meta}>
          {item.version} · {item.license}
        </Text>
      </View>
    ),
    [],
  );

  return (
    <SafeAreaView style={styles.container} testID="licenses-screen">
      <View style={styles.top}>
        <TouchableOpacity
          testID="licenses-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.push('/(tabs)/profile')}
          style={styles.back}
        >
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>Open-source licenses</Text>
      </View>
      <Text testID="legal-draft-notice" style={styles.draft}>
        {DRAFT_NOTICE}
      </Text>
      <FlatList
        data={OPEN_SOURCE_LICENSES}
        keyExtractor={(item) => item.name}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingTop: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  back: {
    padding: THEME.spacing.sm,
  },
  title: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
  },
  draft: {
    marginHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    color: COLORS.warning,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  list: {
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.xl,
  },
  row: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  name: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  meta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
});
