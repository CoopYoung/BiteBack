import { Alert, Platform } from 'react-native';
import { showAlert } from '@/lib/alert';

describe('showAlert', () => {
  const originalOS = Platform.OS;
  let restoreWindow: (() => void) | undefined;

  afterEach(() => {
    Platform.OS = originalOS;
    restoreWindow?.();
    restoreWindow = undefined;
    jest.restoreAllMocks();
  });

  function useWebDialogs(confirmResult = false) {
    Platform.OS = 'web';
    const alert = jest.fn();
    const confirm = jest.fn(() => confirmResult);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: { alert, confirm },
    });
    restoreWindow = () => {
      if (previous) {
        Object.defineProperty(globalThis, 'window', previous);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    };
    return { alert, confirm };
  }

  it('uses Alert.alert on native, including confirm buttons', () => {
    Platform.OS = 'ios';
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onDelete = jest.fn();
    showAlert('Delete account', 'This permanently deletes your scans, badges, and profile.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);
    expect(spy).toHaveBeenCalledWith(
      'Delete account',
      'This permanently deletes your scans, badges, and profile.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: onDelete },
      ]
    );
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('shows a validation message with window.alert on web', () => {
    const { alert, confirm } = useWebDialogs();
    showAlert('Error', 'Please fill in all required fields');
    expect(alert).toHaveBeenCalledWith('Error\n\nPlease fill in all required fields');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('runs the OK callback after a single-button web alert', () => {
    const { alert } = useWebDialogs();
    const onOk = jest.fn();
    showAlert('Success', 'Receipt saved!', [{ text: 'OK', onPress: onOk }]);
    expect(alert).toHaveBeenCalledWith('Success\n\nReceipt saved!');
    expect(onOk).toHaveBeenCalledTimes(1);
  });

  it('alerts with the title when there is no message', () => {
    const { alert } = useWebDialogs();
    showAlert('New badge');
    expect(alert).toHaveBeenCalledWith('New badge');
  });

  it('runs the destructive action when web confirm is accepted', () => {
    const { confirm } = useWebDialogs(true);
    const onDelete = jest.fn();
    const onCancel = jest.fn();
    showAlert('Delete account', 'This permanently deletes your scans, badges, and profile.', [
      { text: 'Cancel', style: 'cancel', onPress: onCancel },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);
    expect(confirm).toHaveBeenCalledWith(
      'Delete account\n\nThis permanently deletes your scans, badges, and profile.'
    );
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('runs cancel and skips delete when web confirm is dismissed', () => {
    const { confirm } = useWebDialogs(false);
    const onDelete = jest.fn();
    const onCancel = jest.fn();
    showAlert('Delete account', 'This permanently deletes your scans, badges, and profile.', [
      { text: 'Cancel', style: 'cancel', onPress: onCancel },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);
    expect(confirm).toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('signs out when web confirm is accepted and the cancel button has no style', () => {
    const { confirm } = useWebDialogs(true);
    const onSignOut = jest.fn();
    const onCancel = jest.fn();
    showAlert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', onPress: onCancel },
      { text: 'Sign Out', onPress: onSignOut },
    ]);
    expect(confirm).toHaveBeenCalledWith('Sign Out\n\nAre you sure you want to sign out?');
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('stays signed in when web confirm is dismissed and the cancel button has no style', () => {
    useWebDialogs(false);
    const onSignOut = jest.fn();
    const onCancel = jest.fn();
    showAlert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', onPress: onCancel },
      { text: 'Sign Out', onPress: onSignOut },
    ]);
    expect(onSignOut).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('does nothing on web when window is missing', () => {
    Platform.OS = 'web';
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'window');
    restoreWindow = () => {
      if (previous) Object.defineProperty(globalThis, 'window', previous);
    };
    expect(() => showAlert('Error', 'Please fill in all required fields')).not.toThrow();
  });
});
