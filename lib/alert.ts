import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * Cross-platform alert. react-native-web's Alert.alert is a no-op, so
 * validation messages never appeared in the browser. Web uses window.alert
 * for a notice and window.confirm when the caller offers more than one
 * button (cancel plus confirm, including delete account).
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS === 'web') {
    showWebAlert(title, message, buttons);
    return;
  }
  Alert.alert(title, message, buttons);
}

function dialogText(title: string, message?: string): string {
  if (!message) return title;
  return `${title}\n\n${message}`;
}

function showWebAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (typeof window === 'undefined') return;

  const text = dialogText(title, message);
  const actions = buttons ?? [];

  if (actions.length <= 1) {
    window.alert(text);
    actions[0]?.onPress?.();
    return;
  }

  const cancelButton = actions.find((button) => button.style === 'cancel') ?? actions[0];
  const confirmButton =
    actions.find((button) => button.style === 'destructive') ??
    [...actions].reverse().find((button) => button !== cancelButton) ??
    actions[actions.length - 1];

  if (window.confirm(text)) {
    confirmButton.onPress?.();
    return;
  }
  cancelButton.onPress?.();
}
