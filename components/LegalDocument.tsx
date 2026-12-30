import { ReactNode, useCallback } from 'react';
import { FlatList, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { DRAFT_NOTICE, type LegalSection } from '@/constants/legal';
import { COLORS, THEME } from '@/constants/colors';

interface LegalDocumentProps {
  title: string;
  sections: LegalSection[];
  testID: string;
  backTestID: string;
  backHref?: '/(tabs)/profile' | '/';
  header?: ReactNode;
  footer?: ReactNode;
}

export function LegalDocument({
  title,
  sections,
  testID,
  backTestID,
  backHref = '/(tabs)/profile',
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
        <ScreenHeader
          title={title}
          onBack={() => {
            if (backHref === '/' && typeof router.canGoBack === 'function' && router.canGoBack()) {
              router.back();
            } else {
              router.push(backHref);
            }
          }}
          backTestID={backTestID}
        />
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
    backgroundColor: COLORS.bg,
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
