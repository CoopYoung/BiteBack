import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { authErrorMessage } from '@/lib/authErrors';
import { COLORS, THEME } from '@/constants/colors';
import { DemoBanner } from '@/components/DemoBanner';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';
import { AuthLegalLinks } from '@/components/AuthLegalLinks';

export default function SignupScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { signUp, signInWithApple, signInWithGoogle } = useAuth();

  const handleSocial = async (action: () => Promise<void>) => {
    setIsLoading(true);
    setError('');
    try {
      await action();
    } catch (err: unknown) {
      const message = authErrorMessage(err, 'Failed to sign up');
      if (message !== 'Sign-in was cancelled.') setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignup = async () => {
    if (!username || !email || !password || !confirmPassword) {
      setError('Please fill in all fields');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      await signUp(email, password, username);
      router.replace('/(tabs)');
    } catch (err: unknown) {
      setError(authErrorMessage(err, 'Failed to sign up'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>BiteBack</Text>
          <Text style={styles.tagline}>Create your account</Text>
          <DemoBanner spaced />
        </View>

        <View style={styles.form}>
          <View style={styles.inputContainer}>
            <Text style={styles.label}>Username</Text>
            <TextInput
              testID="signup-username"
              style={styles.input}
              placeholder="Pick a username"
              placeholderTextColor={COLORS.gray400}
              value={username}
              onChangeText={setUsername}
              maxLength={64}
              editable={!isLoading}
              autoCapitalize="none"
            />
          </View>

          <View style={styles.inputContainer}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              testID="signup-email"
              style={styles.input}
              placeholder="you@example.com"
              placeholderTextColor={COLORS.gray400}
              value={email}
              onChangeText={setEmail}
              editable={!isLoading}
              autoCapitalize="none"
              keyboardType="email-address"
            />
          </View>

          <View style={styles.inputContainer}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              testID="signup-password"
              style={styles.input}
              placeholder="••••••••"
              placeholderTextColor={COLORS.gray400}
              value={password}
              onChangeText={setPassword}
              editable={!isLoading}
              secureTextEntry
            />
          </View>

          <View style={styles.inputContainer}>
            <Text style={styles.label}>Confirm Password</Text>
            <TextInput
              testID="signup-confirm"
              style={styles.input}
              placeholder="••••••••"
              placeholderTextColor={COLORS.gray400}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              editable={!isLoading}
              secureTextEntry
            />
          </View>

          {error ? <Text testID="signup-error" style={styles.error}>{error}</Text> : null}

          <TouchableOpacity
            testID="signup-submit"
            style={[styles.button, isLoading && styles.buttonDisabled]}
            onPress={handleSignup}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={COLORS.dark} />
            ) : (
              <Text style={styles.buttonText}>Create Account</Text>
            )}
          </TouchableOpacity>

          <SocialAuthButtons
            scope="signup"
            disabled={isLoading}
            onApple={() => {
              void handleSocial(signInWithApple);
            }}
            onGoogle={() => {
              void handleSocial(signInWithGoogle);
            }}
          />
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Already have an account? </Text>
          <TouchableOpacity onPress={() => router.back()}>
            <Text style={styles.link}>Sign in</Text>
          </TouchableOpacity>
        </View>
        <AuthLegalLinks />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.lg,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  header: {
    marginBottom: THEME.spacing.xl,
    alignItems: 'center',
  },
  title: {
    fontSize: THEME.fonts.xxxl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
    letterSpacing: THEME.tracking.tight,
    marginBottom: THEME.spacing.sm,
  },
  tagline: {
    fontSize: THEME.fonts.lg,
    color: COLORS.gray400,
  },
  form: {
    marginBottom: THEME.spacing.xl,
  },
  inputContainer: {
    marginBottom: THEME.spacing.md,
  },
  label: {
    fontSize: THEME.fonts.base,
    fontWeight: '600',
    color: COLORS.white,
    marginBottom: THEME.spacing.sm,
  },
  input: {
    backgroundColor: COLORS.gray800,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  error: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
    marginBottom: THEME.spacing.md,
  },
  button: {
    backgroundColor: COLORS.primary,
    paddingVertical: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
    marginTop: THEME.spacing.md,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.lg,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
  },
  link: {
    color: COLORS.link,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
});
