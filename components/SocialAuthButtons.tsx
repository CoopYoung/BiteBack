import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { PressableScale } from '@/components/PressableScale';
import { isNativeAppleSignInAvailable } from '@/lib/oauthApple';
import { COLORS, MIN_TOUCH, THEME } from '@/constants/colors';

interface SocialAuthButtonsProps {
  disabled?: boolean;
  scope?: 'login' | 'signup';
  onApple: () => void;
  onGoogle: () => void;
}

export function SocialAuthButtons({
  disabled = false,
  scope = 'login',
  onApple,
  onGoogle,
}: SocialAuthButtonsProps) {
  const appleTestID = `${scope}-apple`;
  const googleTestID = `${scope}-google`;
  const [nativeApple, setNativeApple] = useState(Platform.OS === 'ios');

  useEffect(() => {
    let cancelled = false;
    void isNativeAppleSignInAvailable().then((available) => {
      if (!cancelled) setNativeApple(available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={styles.wrap} testID="social-auth">
      <Text style={styles.divider}>or continue with</Text>
      {nativeApple ? (
        <AppleAuthentication.AppleAuthenticationButton
          testID={appleTestID}
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
          cornerRadius={THEME.borderRadius.md}
          style={styles.appleNative}
          onPress={disabled ? () => undefined : onApple}
        />
      ) : (
        <PressableScale
          testID={appleTestID}
          accessibilityRole="button"
          accessibilityLabel="Sign in with Apple"
          disabled={disabled}
          onPress={onApple}
          style={[styles.appleFallback, disabled && styles.disabled]}
        >
          <Text style={styles.appleFallbackText}>Sign in with Apple</Text>
        </PressableScale>
      )}
      <PressableScale
        testID={googleTestID}
        accessibilityRole="button"
        accessibilityLabel="Sign in with Google"
        disabled={disabled}
        onPress={onGoogle}
        style={[styles.google, disabled && styles.disabled]}
      >
        <Text style={styles.googleText}>Sign in with Google</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.md,
  },
  divider: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
    marginBottom: THEME.spacing.xs,
  },
  appleNative: {
    width: '100%',
    height: MIN_TOUCH,
  },
  appleFallback: {
    minHeight: MIN_TOUCH,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  appleFallbackText: {
    color: COLORS.dark,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  google: {
    minHeight: MIN_TOUCH,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    backgroundColor: COLORS.gray800,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  googleText: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  disabled: {
    opacity: 0.6,
  },
});
