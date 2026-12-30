import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockRequestPermission = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: false }, mockRequestPermission],
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactLib.useEffect(() => effect(), [effect]);
    },
  };
});

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}));

jest.mock('@/lib/api', () => ({
  storeReceiptPhoto: jest.fn(),
  isQueueableReceiptSaveFailure: jest.fn(() => false),
  createClientRequestId: jest.fn(() => 'local-draft-1'),
  recordScanPrecheck: jest.fn().mockResolvedValue(undefined),
  fetchScanQuota: jest.fn().mockResolvedValue({
    scansUsed: 2,
    scansRemaining: 8,
    dailyCap: 10,
    tier: 'free',
  }),
}));

jest.mock('@/lib/receiptPhotoLoad', () => ({
  inspectReceiptPhotoUri: jest.fn(),
}));

jest.mock('@/lib/receiptPhotoEdit', () => ({
  receiptPhotoCanEdit: jest.fn(),
  rotateReceiptPhotoUri: jest.fn(),
  cropReceiptPhotoUri: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
  Image: () => null,
}));

jest.mock('expo-linking', () => ({
  openSettings: jest.fn(),
}));
jest.mock('@/lib/alert', () => ({
  showAlert: jest.fn(),
}));

import ScanScreen from '@/app/(tabs)/scan';
import { fetchScanQuota, recordScanPrecheck, storeReceiptPhoto } from '@/lib/api';
import { inspectReceiptPhotoUri } from '@/lib/receiptPhotoLoad';
import { cropReceiptPhotoUri, receiptPhotoCanEdit, rotateReceiptPhotoUri } from '@/lib/receiptPhotoEdit';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { showAlert } from '@/lib/alert';

describe('ScanScreen camera permission', () => {
  beforeEach(() => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: true,
      assets: [],
    });
    (inspectReceiptPhotoUri as jest.Mock).mockResolvedValue({
      ok: true,
      skipped: false,
      issues: [],
      metrics: null,
    });
    (receiptPhotoCanEdit as jest.Mock).mockResolvedValue(true);
    (rotateReceiptPhotoUri as jest.Mock).mockImplementation(async (uri: string) => uri);
    (cropReceiptPhotoUri as jest.Mock).mockImplementation(async (uri: string) => uri);
  });

  it('offers a gallery upload when camera permission is denied', async () => {
    const screen = render(<ScanScreen />);

    expect(screen.getByText('Upload from gallery')).toBeTruthy();
    expect(screen.getByTestId('scan-grant-permission')).toBeTruthy();
    expect(await screen.findByText('8 scans left today')).toBeTruthy();
    expect(screen.getByTestId('scan-privacy')).toBeTruthy();
    expect(screen.getByTestId('scan-photo-tips')).toBeTruthy();
    expect(screen.getByText('Include the top and date')).toBeTruthy();

    fireEvent.press(screen.getByTestId('scan-gallery-fallback'));

    await waitFor(() => {
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled();
    });
  });

  it('stores a chosen photo and opens the receipt', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///receipt.jpg' }],
    });
    (storeReceiptPhoto as jest.Mock).mockResolvedValue({
      receiptId: 'r1',
      imagePath: 'user-1/r1/original.jpg',
    });

    const screen = render(<ScanScreen />);
    fireEvent.press(screen.getByTestId('scan-gallery-fallback'));

    expect(await screen.findByTestId('scan-photo-preview')).toBeTruthy();
    fireEvent.press(screen.getByTestId('scan-preview-continue'));

    await waitFor(() => {
      expect(storeReceiptPhoto).toHaveBeenCalledWith('user-1', 'file:///receipt.jpg');
    });
    expect(recordScanPrecheck).toHaveBeenCalledWith('pass');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/results',
      params: {
        receiptId: 'r1',
        imageUri: 'file:///receipt.jpg',
        imagePath: 'user-1/r1/original.jpg',
      },
    });
  });

  it('asks to retake a blurry photo and can still use it', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///blurry.jpg' }],
    });
    (inspectReceiptPhotoUri as jest.Mock).mockResolvedValue({
      ok: false,
      skipped: false,
      issues: [{ code: 'blurry', reason: 'This photo looks blurry. Hold still and retake it.' }],
      metrics: null,
    });
    (storeReceiptPhoto as jest.Mock).mockResolvedValue({
      receiptId: 'r2',
      imagePath: 'user-1/r2/original.jpg',
    });

    const screen = render(<ScanScreen />);
    fireEvent.press(screen.getByTestId('scan-gallery-fallback'));
    expect(await screen.findByTestId('scan-precheck-warning')).toBeTruthy();
    expect(screen.getByTestId('scan-precheck-blurry')).toBeTruthy();
    expect(recordScanPrecheck).toHaveBeenCalledWith('warn');
    fireEvent.press(screen.getByTestId('scan-preview-use-anyway'));
    await waitFor(() => {
      expect(storeReceiptPhoto).toHaveBeenCalledWith('user-1', 'file:///blurry.jpg');
    });
    expect(recordScanPrecheck).toHaveBeenCalledWith('override');
  });

  it('records a retake after a pre-check warning', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///dark.jpg' }],
    });
    (inspectReceiptPhotoUri as jest.Mock).mockResolvedValue({
      ok: false,
      skipped: false,
      issues: [{ code: 'too_dark', reason: 'This photo is too dark. Use better light and retake it.' }],
      metrics: null,
    });
    (storeReceiptPhoto as jest.Mock).mockClear();

    const screen = render(<ScanScreen />);
    fireEvent.press(screen.getByTestId('scan-gallery-fallback'));
    expect(await screen.findByTestId('scan-precheck-too_dark')).toBeTruthy();
    fireEvent.press(screen.getByTestId('scan-preview-retake'));
    expect(recordScanPrecheck).toHaveBeenCalledWith('retake');
    expect(storeReceiptPhoto).not.toHaveBeenCalled();
    expect(await screen.findByTestId('scan-gallery-fallback')).toBeTruthy();
  });

  it('opens device settings on mobile and reports a failure', async () => {
    (Linking.openSettings as jest.Mock).mockRejectedValueOnce(new Error('unavailable'));
    const screen = render(<ScanScreen />);
    fireEvent.press(screen.getByTestId('scan-open-settings'));
    await waitFor(() => {
      expect(showAlert).toHaveBeenCalledWith('Could not open Settings', expect.any(String));
    });
    expect(Linking.openSettings).toHaveBeenCalled();
  });

  it('blocks a scan and keeps manual entry when no scans remain', async () => {
    (fetchScanQuota as jest.Mock).mockResolvedValue({
      scansUsed: 10,
      scansRemaining: 0,
      dailyCap: 10,
      tier: 'free',
    });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockClear();
    (storeReceiptPhoto as jest.Mock).mockClear();
    const screen = render(<ScanScreen />);
    expect(await screen.findByTestId('scan-limit')).toBeTruthy();
    expect(screen.getByTestId('scan-premium-link')).toBeTruthy();
    expect(screen.getByTestId('scan-manual-entry')).toBeTruthy();
    fireEvent.press(screen.getByTestId('scan-gallery-fallback'));
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(storeReceiptPhoto).not.toHaveBeenCalled();
    (fetchScanQuota as jest.Mock).mockResolvedValue({
      scansUsed: 2,
      scansRemaining: 8,
      dailyCap: 10,
      tier: 'free',
    });
  });

  it('opens an empty manual receipt when no scans remain', async () => {
    (fetchScanQuota as jest.Mock).mockResolvedValue({
      scansUsed: 10,
      scansRemaining: 0,
      dailyCap: 10,
      tier: 'free',
    });
    (storeReceiptPhoto as jest.Mock).mockClear();
    mockPush.mockClear();
    const screen = render(<ScanScreen />);
    fireEvent.press(await screen.findByTestId('scan-manual-entry'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/results',
      params: { receiptId: 'local-draft-1', manual: 'local-draft-1' },
    });
    expect(storeReceiptPhoto).not.toHaveBeenCalled();
    expect(screen.getByTestId('scan-premium-link')).toBeTruthy();
    (fetchScanQuota as jest.Mock).mockResolvedValue({
      scansUsed: 2,
      scansRemaining: 8,
      dailyCap: 10,
      tier: 'free',
    });
  });

  it('does not offer device settings on web', () => {
    jest.clearAllMocks();
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const screen = render(<ScanScreen />);
      expect(screen.queryByTestId('scan-open-settings')).toBeNull();
      expect(screen.getByTestId('scan-gallery-fallback')).toBeTruthy();
      expect(Linking.openSettings).not.toHaveBeenCalled();
    } finally {
      platform.restore();
    }
  });
});
