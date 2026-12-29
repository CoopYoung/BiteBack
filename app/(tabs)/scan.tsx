import { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  SafeAreaView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { CameraView, CameraType, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { showAlert } from '@/lib/alert';
import { createClientRequestId, fetchScanQuota, isQueueableReceiptSaveFailure, storeReceiptPhoto } from '@/lib/api';
import { scanFallbackMessage } from '@/lib/scanLogic/scanErrors';
import { COLORS, THEME } from '@/constants/colors';
import { Icon } from '@/components/Icon';

export default function ScanScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [isProcessing, setIsProcessing] = useState(false);
  const [scansLeft, setScansLeft] = useState<number | null>(null);
  const [dailyCap, setDailyCap] = useState<number | null>(null);
  const [scanTier, setScanTier] = useState<'free' | 'premium' | null>(null);
  const atLimit = scansLeft === 0;

  const loadQuota = useCallback(() => {
    fetchScanQuota()
      .then((quota) => {
        if (!quota) {
          setScansLeft(null);
          return;
        }
        setScansLeft(quota.scansRemaining);
        setDailyCap(quota.dailyCap);
        setScanTier(quota.tier);
      })
      .catch(() => {
        setScansLeft(null);
      });
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadQuota();
    }, [loadQuota]),
  );

  const blockIfLimited = () => {
    if (!atLimit) return false;
    return true;
  };

  const handleTakePhoto = async () => {
    if (blockIfLimited()) return;
    if (!cameraRef.current || !user?.id) return;

    setIsProcessing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (photo?.uri) {
        await processReceipt(photo.uri);
      }
    } catch {
      showAlert('Error', 'Failed to take photo');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePickImage = async () => {
    if (blockIfLimited()) return;
    if (!user?.id) {
      showAlert('Error', 'Sign in to scan a receipt');
      return;
    }

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setIsProcessing(true);
        try {
          await processReceipt(result.assets[0].uri);
        } finally {
          setIsProcessing(false);
        }
      }
    } catch (error) {
      showAlert('Error', 'Failed to open your photo library');
    }
  };

  const processReceipt = async (imageUri: string) => {
    if (!user?.id) return;
    if (blockIfLimited()) return;

    try {
      const stored = await storeReceiptPhoto(user.id, imageUri);
      router.push({
        pathname: '/(tabs)/results',
        params: {
          receiptId: stored.receiptId,
          imageUri,
          imagePath: stored.imagePath ?? '',
        },
      });
    } catch (error) {
      if (isQueueableReceiptSaveFailure(error)) {
        router.push({
          pathname: '/(tabs)/results',
          params: {
            receiptId: createClientRequestId(),
            imageUri,
            imagePath: '',
          },
        });
        return;
      }
      showAlert('Error', 'Failed to process receipt');
    }
  };

  if (!permission) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.text}>Loading camera...</Text>
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.permissionScreen}>
          <EmptyState
            testID="scan-permission-denied"
            icon={<Icon name="camera" size={32} color={COLORS.primary} />}
            title="Camera access is off"
            body={
              Platform.OS === 'web'
                ? 'Allow camera access in your browser, or upload a receipt photo from your gallery.'
                : 'Turn on camera access in Settings, or upload a receipt photo from your gallery.'
            }
            ctaLabel={Platform.OS === 'web' ? undefined : 'Open Settings'}
            ctaTestID="scan-open-settings"
            onCtaPress={() => {
              if (Platform.OS === 'web') return;
              void (async () => {
                try {
                  await Linking.openSettings();
                } catch {
                  showAlert('Could not open Settings', 'Turn on camera access in your device settings, or upload a photo from your gallery.');
                }
              })();
            }}
          />
          <View style={styles.permissionContainer}>
            {scansLeft != null ? (
              <Text
                testID="scan-remaining"
                style={[styles.permissionHint, atLimit ? styles.limitText : null]}
              >
                {scansLeft} scans left today
              </Text>
            ) : null}
            {atLimit ? (
              <View style={styles.limitBlock}>
                <Text testID="scan-limit" style={styles.limitText}>
                  {scanFallbackMessage('limit', scanTier, dailyCap)}
                </Text>
                {scanTier !== 'premium' ? (
                  <TouchableOpacity
                    testID="scan-premium-link"
                    onPress={() => router.push('/(tabs)/profile')}
                    accessibilityRole="button"
                    accessibilityLabel="Go premium for more scans"
                    style={styles.premiumLink}
                  >
                    <Text style={styles.premiumLinkText}>Go premium for more scans</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            <Text testID="scan-privacy" style={styles.permissionHint}>
              Receipt photos are sent to the configured AI provider to read the receipt. You can enter the details by hand if the photo cannot be read.
            </Text>
            <TouchableOpacity
              testID="scan-grant-permission"
              style={styles.permissionButton}
              onPress={requestPermission}
              accessibilityRole="button"
              accessibilityLabel="Allow camera"
            >
              <Text style={styles.permissionButtonText}>Allow camera</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="scan-gallery-fallback"
              style={styles.galleryFallbackButton}
              onPress={handlePickImage}
              disabled={isProcessing || atLimit}
              accessibilityRole="button"
              accessibilityLabel="Upload receipt from gallery"
            >
              {isProcessing ? (
                <ActivityIndicator color={COLORS.primary} />
              ) : (
                <Text style={styles.galleryFallbackText}>Upload from gallery</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <CameraView style={styles.camera} facing={facing} ref={cameraRef}>
        <View style={styles.overlay}>
          <View style={styles.header}>
            <Text style={styles.headerText}>Scan receipt</Text>
            {scansLeft != null ? (
              <Text testID="scan-remaining" style={[styles.subtitle, atLimit ? styles.limitText : null]}>
                {scansLeft} scans left today
              </Text>
            ) : null}
            {atLimit ? (
              <View style={styles.limitBlock}>
                <Text testID="scan-limit" style={styles.limitText}>
                  {scanFallbackMessage('limit', scanTier, dailyCap)}
                </Text>
                {scanTier !== 'premium' ? (
                  <TouchableOpacity
                    testID="scan-premium-link"
                    onPress={() => router.push('/(tabs)/profile')}
                    accessibilityRole="button"
                    accessibilityLabel="Go premium for more scans"
                    style={styles.premiumLink}
                  >
                    <Text style={styles.premiumLinkText}>Go premium for more scans</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            <Text testID="scan-privacy" style={styles.subtitle}>
              Receipt photos are sent to the configured AI provider to read the receipt. You can enter the details by hand if the photo cannot be read.
            </Text>
          </View>

          <View style={styles.receiptFrame}>
            <View style={styles.frameBorder} />
          </View>

          <View style={styles.controls}>
            {isProcessing && <ActivityIndicator size="large" color={COLORS.primary} />}

            <View style={styles.buttonContainer}>
              <TouchableOpacity
                testID="scan-gallery"
                style={[styles.button, styles.galleryButton]}
                onPress={handlePickImage}
                disabled={isProcessing || atLimit}
              >
                <Icon name="image" size={24} color={COLORS.primary} />
                <Text style={styles.buttonLabel}>Gallery</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.button, styles.captureButton]}
                onPress={handleTakePhoto}
                disabled={isProcessing || atLimit}
              >
                <Icon name="camera" size={32} color={COLORS.dark} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.button, styles.flipButton]}
                onPress={() => setFacing(facing === 'back' ? 'front' : 'back')}
                disabled={isProcessing}
              >
                <Text style={styles.flipText}>Flip</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </CameraView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  camera: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'space-between',
    paddingVertical: THEME.spacing.lg,
  },
  text: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  permissionScreen: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: THEME.pagePadding,
    gap: THEME.spacing.lg,
  },
  permissionContainer: {
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    gap: THEME.spacing.md,
  },
  permissionText: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    textAlign: 'center',
    marginBottom: THEME.spacing.lg,
  },
  permissionButton: {
    backgroundColor: COLORS.primary,
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
  },
  permissionHint: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
    marginBottom: THEME.spacing.lg,
  },
  limitBlock: {
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
  },
  limitText: {
    color: COLORS.warning,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  premiumLink: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  premiumLinkText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  permissionButtonText: {
    color: COLORS.dark,
    fontWeight: 'bold',
    fontSize: THEME.fonts.lg,
  },
  galleryFallbackButton: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray500,
  },
  galleryFallbackText: {
    color: COLORS.primary,
    fontWeight: 'bold',
    fontSize: THEME.fonts.lg,
  },
  header: {
    alignItems: 'center',
  },
  headerText: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: 'bold',
  },
  subtitle: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.sm,
  },
  receiptFrame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  frameBorder: {
    width: '80%',
    aspectRatio: 0.6,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: THEME.borderRadius.lg,
    backgroundColor: 'rgba(0, 217, 163, 0.05)',
  },
  controls: {
    alignItems: 'center',
    gap: THEME.spacing.lg,
  },
  buttonContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.lg,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: THEME.borderRadius.full,
  },
  captureButton: {
    width: 80,
    height: 80,
    backgroundColor: COLORS.primary,
  },
  galleryButton: {
    width: 60,
    height: 60,
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  flipButton: {
    width: 60,
    height: 60,
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  buttonLabel: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  flipText: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: 'bold',
  },
});
