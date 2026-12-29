import { useCallback } from 'react';
import { FlatList, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ListRow } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { DRAFT_NOTICE } from '@/constants/legal';
import { OPEN_SOURCE_LICENSES, type OpenSourceLicense } from '@/constants/licenses';
import { COLORS, THEME } from '@/constants/colors';

export default function LicensesScreen() {
  const router = useRouter();

  const renderItem = useCallback(
    ({ item }: { item: OpenSourceLicense }) => (
      <ListRow
        testID="license-row"
        title={item.name}
        subtitle={`${item.version}, ${item.license}`}
        showChevron={false}
      />
    ),
    [],
  );

  return (
    <SafeAreaView style={styles.container} testID="licenses-screen">
      <View style={styles.top}>
        <ScreenHeader
          title="Open-source licenses"
          onBack={() => router.push('/(tabs)/profile')}
          backTestID="licenses-back"
        />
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
    paddingHorizontal: THEME.spacing.md,
    paddingTop: THEME.spacing.sm,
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
    gap: THEME.spacing.sm,
  },
});
