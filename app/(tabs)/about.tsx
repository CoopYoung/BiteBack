import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LegalDocument } from '@/components/LegalDocument';
import { ABOUT_SECTIONS } from '@/constants/legal';
import { COLORS, THEME } from '@/constants/colors';
import { formatAppVersion, getAppVersionInfo } from '@/lib/appVersion';

export default function AboutScreen() {
  const info = useMemo(() => getAppVersionInfo(), []);

  return (
    <LegalDocument
      title="About"
      sections={ABOUT_SECTIONS}
      testID="about-screen"
      backTestID="about-back"
      header={
        <View style={styles.versionCard} testID="about-version-card">
          <Text testID="about-version" style={styles.version}>
            {formatAppVersion(info)}
          </Text>
          <Text testID="about-build" style={styles.meta}>
            Build {info.build}
          </Text>
          <Text testID="about-commit" style={styles.meta}>
            Commit {info.commit}
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  versionCard: {
    marginBottom: THEME.spacing.lg,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.gray800,
    gap: THEME.spacing.xs,
  },
  version: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
  },
  meta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
});
