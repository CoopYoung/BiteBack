import { Platform, Share } from 'react-native';
import { shareCityInvite } from '@/lib/cityInvite';

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('@/lib/shareImage', () => ({
  copyShareText: jest.fn().mockResolvedValue(true),
}));

describe('shareCityInvite', () => {
  it('uses the native share sheet', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await expect(shareCityInvite('Boise')).resolves.toBe('shared');
    expect(share).toHaveBeenCalled();
    share.mockRestore();
  });

  it('copies the invite on web when share is missing', async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    await expect(shareCityInvite('Boise')).resolves.toBe('copied');
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
  });
});
