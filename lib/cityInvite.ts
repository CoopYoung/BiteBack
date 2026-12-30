import { Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import { cityInviteText } from '@/lib/coldStart';
import { copyShareText } from '@/lib/shareImage';

export async function shareCityInvite(city: string): Promise<'shared' | 'copied'> {
  const text = cityInviteText(city);
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title: 'BiteBack', text });
      return 'shared';
    }
    const copied = await copyShareText(text);
    if (!copied) throw new Error('Could not share the invite');
    return 'copied';
  }

  try {
    await Share.share({ message: text, title: 'BiteBack' });
    return 'shared';
  } catch {
    const available = await Sharing.isAvailableAsync();
    if (!available) throw new Error('Sharing is not available on this device');
    throw new Error('Could not share the invite');
  }
}
