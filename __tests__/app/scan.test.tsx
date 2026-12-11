import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockRequestPermission = jest.fn();

jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: false }, mockRequestPermission],
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}));

jest.mock('@/lib/services/receipt', () => ({
  createDraftReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
  Image: () => null,
}));

import ScanScreen from '@/app/(tabs)/scan';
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
});
