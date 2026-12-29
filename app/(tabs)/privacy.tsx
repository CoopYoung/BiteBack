import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LegalDocument } from '@/components/LegalDocument';
import { PRIVACY_SECTIONS } from '@/constants/legal';
import { COLORS, THEME } from '@/constants/colors';

export default function PrivacyScreen() {
  const router = useRouter();

  return (
    <LegalDocument
      title="Privacy policy"
      sections={PRIVACY_SECTIONS}
      testID="privacy-screen"
      backTestID="privacy-back"
      footer={
        <View style={styles.links}>
          <TouchableOpacity
            testID="privacy-export-link"
            style={styles.linkButton}
            onPress={() => router.push('/(tabs)/profile')}
          >
            <Text style={styles.linkText}>Open Profile to export my data</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="privacy-delete-link"
            style={styles.linkButton}
            onPress={() => router.push('/(tabs)/profile')}
          >
            <Text style={styles.linkText}>Open Profile to delete my account</Text>
          </TouchableOpacity>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  links: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.lg,
  },
  linkButton: {
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
  },
  linkText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
});
