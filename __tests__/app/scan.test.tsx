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

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}));

jest.mock('@/lib/api', () => ({
  storeReceiptPhoto: jest.fn(),
  isQueueableReceiptSaveFailure: jest.fn(() => false),
  createClientRequestId: jest.fn(() => 'local-draft-1'),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
  Image: () => null,
}));

import ScanScreen from '@/app/(tabs)/scan';
import { storeReceiptPhoto } from '@/lib/api';
import * as ImagePicker from 'expo-image-picker';

describe('ScanScreen camera permission', () => {
  beforeEach(() => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: true,
      assets: [],
    });
  });

  it('offers a gallery upload when camera permission is denied', async () => {
    const screen = render(<ScanScreen />);

    expect(screen.getByText('Upload from Gallery')).toBeTruthy();
    expect(screen.getByTestId('scan-grant-permission')).toBeTruthy();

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

    await waitFor(() => {
      expect(storeReceiptPhoto).toHaveBeenCalledWith('user-1', 'file:///receipt.jpg');
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/results',
      params: {
        receiptId: 'r1',
        imageUri: 'file:///receipt.jpg',
        imagePath: 'user-1/r1/original.jpg',
      },
    });
  });
});
