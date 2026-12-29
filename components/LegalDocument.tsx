import { ReactNode, useCallback } from 'react';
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
import { DRAFT_NOTICE, type LegalSection } from '@/constants/legal';
import { COLORS, THEME } from '@/constants/colors';

interface LegalDocumentProps {
  title: string;
  sections: LegalSection[];
  testID: string;
  backTestID: string;
  header?: ReactNode;
  footer?: ReactNode;
}

export function LegalDocument({
  title,
  sections,
  testID,
  backTestID,
  header,
  footer,
}: LegalDocumentProps) {
  const router = useRouter();

  const renderItem = useCallback(
    ({ item }: { item: LegalSection }) => (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{item.title}</Text>
        <Text style={styles.body}>{item.body}</Text>
      </View>
    ),
    [],
  );

  return (
    <SafeAreaView style={styles.container} testID={testID}>
      <View style={styles.top}>
        <TouchableOpacity
          testID={backTestID}
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.push('/(tabs)/profile')}
          style={styles.back}
        >
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>{title}</Text>
      </View>
      <Text testID="legal-draft-notice" style={styles.draft}>
        {DRAFT_NOTICE}
      </Text>
      <FlatList
        data={sections}
        initialNumToRender={sections.length}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={header ? <View>{header}</View> : null}
        ListFooterComponent={footer ? <View>{footer}</View> : null}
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
  section: {
    marginBottom: THEME.spacing.lg,
  },
  sectionTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    marginBottom: THEME.spacing.sm,
  },
  body: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.base,
    lineHeight: 22,
  },
});
