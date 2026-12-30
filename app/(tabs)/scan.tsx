import { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { CameraView, CameraType, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import { EmptyState } from '@/components/EmptyState';
import { ScanFramingGuide } from '@/components/ScanFramingGuide';
import { ScanPhotoPreview } from '@/components/ScanPhotoPreview';
import { useAuth } from '@/contexts/AuthContext';
import { showAlert } from '@/lib/alert';
import {
  createClientRequestId,
  fetchScanQuota,
  isQueueableReceiptSaveFailure,
  recordScanPrecheck,
  storeReceiptPhoto,
} from '@/lib/api';
import { cropReceiptPhotoUri, receiptPhotoCanEdit, rotateReceiptPhotoUri } from '@/lib/receiptPhotoEdit';
import { inspectReceiptPhotoUri } from '@/lib/receiptPhotoLoad';
import type { ReceiptPhotoIssue } from '@/lib/receiptPhotoCheck';
import { scanFallbackMessage } from '@/lib/scanLogic/scanErrors';
import { COLORS, THEME } from '@/constants/colors';
import { Icon } from '@/components/Icon';

export default function ScanScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const cameraRef = useRef<CameraView>(null);
  const previewWarnedRef = useRef(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [isProcessing, setIsProcessing] = useState(false);
  const [scansLeft, setScansLeft] = useState<number | null>(null);
  const [dailyCap, setDailyCap] = useState<number | null>(null);
  const [scanTier, setScanTier] = useState<'free' | 'premium' | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [previewCanEdit, setPreviewCanEdit] = useState(false);
  const [previewIssues, setPreviewIssues] = useState<ReceiptPhotoIssue[]>([]);
  const [previewWarned, setPreviewWarned] = useState(false);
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

  const openManualEntry = () => {
    const receiptId = createClientRequestId();
    router.push({
      pathname: '/(tabs)/results',
      params: { receiptId, manual: receiptId },
    });
  };

  const limitNotice = atLimit ? (
    <View style={styles.limitBlock}>
      <Text testID="scan-limit" style={styles.limitText}>
        {scanFallbackMessage('limit', scanTier, dailyCap)}
      </Text>
      <TouchableOpacity
        testID="scan-manual-entry"
        onPress={openManualEntry}
        accessibilityRole="button"
        accessibilityLabel="Enter receipt by hand"
        style={styles.premiumLink}
      >
        <Text style={styles.premiumLinkText}>Enter receipt by hand</Text>
      </TouchableOpacity>
      {scanTier !== 'premium' ? (
        <TouchableOpacity
          testID="scan-premium-link"
          onPress={() => router.push('/(tabs)/paywall')}
          accessibilityRole="button"
          accessibilityLabel="Go premium for more scans"
          style={styles.premiumLink}
        >
          <Text style={styles.premiumLinkText}>Go premium for more scans</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  ) : null;

  const resetPreview = () => {
    setPreviewUri(null);
    setPreviewCanEdit(false);
    setPreviewIssues([]);
    setPreviewWarned(false);
    previewWarnedRef.current = false;
  };

  const reviewPhoto = async (imageUri: string) => {
    setIsProcessing(true);
    try {
      const [check, canEdit] = await Promise.all([
        inspectReceiptPhotoUri(imageUri),
        receiptPhotoCanEdit(imageUri),
      ]);
      setPreviewUri(imageUri);
      setPreviewCanEdit(canEdit);
      setPreviewIssues(check.issues);
      if (!check.ok) {
        setPreviewWarned(true);
        if (!previewWarnedRef.current) void recordScanPrecheck('warn');
        previewWarnedRef.current = true;
      } else {
        setPreviewWarned(false);
        previewWarnedRef.current = false;
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTakePhoto = async () => {
    if (blockIfLimited()) return;
    if (!cameraRef.current || !user?.id) return;

    setIsProcessing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (photo?.uri) {
        await reviewPhoto(photo.uri);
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
        await reviewPhoto(result.assets[0].uri);
      }
    } catch {
      showAlert('Error', 'Failed to open your photo library');
    }
  };

  const processReceipt = async (imageUri: string) => {
    if (!user?.id) return;
    if (blockIfLimited()) return;

    try {
      const stored = await storeReceiptPhoto(user.id, imageUri);
      resetPreview();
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
        resetPreview();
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

  const handleContinue = async () => {
    if (!previewUri) return;
    setIsProcessing(true);
    try {
      void recordScanPrecheck('pass');
      await processReceipt(previewUri);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUseAnyway = async () => {
    if (!previewUri) return;
    setIsProcessing(true);
    try {
      void recordScanPrecheck('override');
      await processReceipt(previewUri);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRetake = () => {
    if (previewWarned) void recordScanPrecheck('retake');
    resetPreview();
  };

  const handleRotate = async (quarterTurns: number) => {
    if (!previewUri) return;
    setIsProcessing(true);
    try {
      const next = await rotateReceiptPhotoUri(previewUri, quarterTurns);
      await reviewPhoto(next);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCrop = async () => {
    if (!previewUri) return;
    setIsProcessing(true);
    try {
      const next = await cropReceiptPhotoUri(previewUri);
      await reviewPhoto(next);
    } finally {
      setIsProcessing(false);
    }
  };

  if (previewUri) {
    return (
      <SafeAreaView style={styles.container}>
        <ScanPhotoPreview
          uri={previewUri}
          canEdit={previewCanEdit}
          issues={previewIssues}
          busy={isProcessing}
          onRotateLeft={() => {
            void handleRotate(-1);
          }}
          onRotateRight={() => {
            void handleRotate(1);
          }}
          onCrop={() => {
            void handleCrop();
          }}
          onRetake={handleRetake}
          onContinue={() => {
            void handleContinue();
          }}
          onUseAnyway={() => {
            void handleUseAnyway();
          }}
        />
      </SafeAreaView>
    );
  }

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
        <ScrollView
          style={styles.permissionScroll}
          contentContainerStyle={styles.permissionScreen}
        >
          <EmptyState
            testID="scan-permission-denied"
            icon={<Icon name="camera" size={32} color={COLORS.gray300} />}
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
          <ScanFramingGuide compact />
          <View style={styles.permissionContainer}>
            {scansLeft != null ? (
              <Text
                testID="scan-remaining"
                style={[styles.permissionHint, atLimit ? styles.limitText : null]}
              >
                {scansLeft} scans left today
              </Text>
            ) : null}
            {limitNotice}
            <Text testID="scan-privacy" style={styles.permissionHint}>
              Scanning sends this receipt photo to a third-party AI vision service to read the restaurant, items, and prices. You can enter the details by hand instead.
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
              style={[styles.galleryFallbackButton, atLimit ? { opacity: 0.4 } : null]}
              onPress={handlePickImage}
              disabled={isProcessing || atLimit}
              accessibilityRole="button"
              accessibilityLabel="Upload receipt from gallery"
            >
              {isProcessing ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.galleryFallbackText}>Upload from gallery</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <CameraView style={styles.camera} facing={facing} ref={cameraRef}>
        <ScrollView
          style={styles.overlayScroll}
          contentContainerStyle={styles.overlay}
        >
          <View style={styles.header}>
            <Text style={styles.headerText}>Scan receipt</Text>
            {scansLeft != null ? (
              <Text testID="scan-remaining" style={[styles.subtitle, atLimit ? styles.limitText : null]}>
                {scansLeft} scans left today
              </Text>
            ) : null}
            {limitNotice}
            <Text testID="scan-privacy" style={styles.subtitle}>
              Scanning sends this receipt photo to a third-party AI vision service to read the restaurant, items, and prices. You can enter the details by hand instead.
            </Text>
          </View>

          <ScanFramingGuide />

          <View style={styles.controls}>
            {isProcessing && <ActivityIndicator size="large" color={COLORS.white} />}

            <View style={styles.buttonContainer}>
              <TouchableOpacity
                testID="scan-gallery"
                style={[styles.button, styles.galleryButton, atLimit ? { opacity: 0.4 } : null]}
                onPress={handlePickImage}
                disabled={isProcessing || atLimit}
                accessibilityRole="button"
                accessibilityLabel="Upload receipt from gallery"
              >
                <Icon name="image" size={24} color={COLORS.gray300} />
                <Text style={styles.buttonLabel}>Gallery</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.button, styles.captureButton, atLimit ? { opacity: 0.4 } : null]}
                onPress={handleTakePhoto}
                disabled={isProcessing || atLimit}
                accessibilityRole="button"
                accessibilityLabel="Take receipt photo"
              >
                <Icon name="camera" size={32} color={COLORS.dark} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.button, styles.flipButton]}
                onPress={() => setFacing(facing === 'back' ? 'front' : 'back')}
                disabled={isProcessing}
                accessibilityRole="button"
                accessibilityLabel="Flip camera"
              >
                <Text style={styles.flipText}>Flip</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </CameraView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  camera: {
    flex: 1,
  },
  overlayScroll: {
    flex: 1,
  },
  overlay: {
    flexGrow: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'space-between',
    paddingVertical: THEME.spacing.lg,
    paddingHorizontal: THEME.spacing.md,
  },
  text: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  permissionScroll: {
    flex: 1,
  },
  permissionScreen: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: THEME.pagePadding,
    gap: THEME.spacing.md,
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
    marginBottom: THEME.spacing.sm,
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
    color: COLORS.link,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  permissionButtonText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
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
    color: COLORS.link,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.lg,
  },
  header: {
    alignItems: 'center',
  },
  headerText: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.semibold,
  },
  subtitle: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.base,
    marginTop: THEME.spacing.sm,
    textAlign: 'center',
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
    borderColor: COLORS.hairline,
  },
  flipButton: {
    width: 60,
    height: 60,
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: COLORS.hairline,
  },
  buttonLabel: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  flipText: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
});
