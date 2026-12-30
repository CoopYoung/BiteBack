import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  dismissedNotificationsKey,
  readDismissedNotificationIds,
  writeDismissedNotificationIds,
} from '@/lib/notificationDismissals';

describe('notification dismissals', () => {
  beforeEach(() => {
    (AsyncStorage.getItem as jest.Mock).mockReset();
    (AsyncStorage.setItem as jest.Mock).mockReset();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
  });

  it('reads stored ids and ignores invalid payloads', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify(['n1', 2, 'n2']));
    await expect(readDismissedNotificationIds('user-1')).resolves.toEqual(['n1', 'n2']);
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(dismissedNotificationsKey('user-1'));

    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('{');
    await expect(readDismissedNotificationIds('user-1')).resolves.toEqual([]);
  });

  it('writes the dismissed ids for that diner', async () => {
    await writeDismissedNotificationIds('user-1', ['n1', 'n2']);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      dismissedNotificationsKey('user-1'),
      JSON.stringify(['n1', 'n2']),
    );
  });
});
