import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { resolveReceiptImageUrl } from '@/lib/api';
import { isReceiptImagePath } from '@/lib/receiptImage';
import { COLORS, THEME } from '@/constants/colors';

interface ReceiptPhotoProps {
  localUri?: string;
  storagePath?: string;
}

export function ReceiptPhoto({ localUri, storagePath }: ReceiptPhotoProps) {
  const [remoteUri, setRemoteUri] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const stored = storagePath && isReceiptImagePath(storagePath) ? storagePath : undefined;

  const loadStoredPhoto = useCallback(async () => {
    if (!stored || localUri) {
      setRemoteUri(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const url = await resolveReceiptImageUrl(stored);
      setRemoteUri(url);
    } catch {
      setRemoteUri(null);
      setError('Could not load the receipt photo');
    } finally {
      setIsLoading(false);
    }
  }, [localUri, stored]);

  useEffect(() => {
    void loadStoredPhoto();
  }, [loadStoredPhoto, attempt]);

  const uri = localUri || remoteUri;
  if (isLoading && !uri) {
    return (
      <View style={styles.frame}>
        <ActivityIndicator color={COLORS.primary} />
      </View>
    );
  }

  if (error && !uri) {
    return (
      <View style={styles.frame}>
        <Text style={styles.error}>{error}</Text>
        <TouchableOpacity
          testID="results-photo-retry"
          onPress={() => setAttempt((current) => current + 1)}
          accessibilityRole="button"
          accessibilityLabel="Retry loading the receipt photo"
          style={styles.retryButton}
        >
          <Text style={styles.retry}>Retry photo</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!uri) return null;

  return (
    <Image
      testID="results-receipt-image"
      source={{ uri }}
      style={styles.image}
      resizeMode="contain"
      accessibilityLabel="Receipt photo"
    />
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    height: 200,
    borderRadius: THEME.borderRadius.lg,
    marginBottom: THEME.spacing.lg,
    backgroundColor: COLORS.gray800,
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.sm,
  },
  image: {
    width: '100%',
    height: 200,
    borderRadius: THEME.borderRadius.lg,
    marginBottom: THEME.spacing.lg,
    backgroundColor: COLORS.gray800,
  },
  error: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  retryButton: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  retry: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
});
