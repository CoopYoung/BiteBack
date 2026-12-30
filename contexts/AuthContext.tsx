import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { supabase } from '@/lib/supabase';
import { fetchOwnProfile, storeAppleAuthorization, syncOwnTimeZone, updateUserProfile } from '@/lib/api/account';
import { demoCurrentUser, demoSignIn, demoSignUp, isDemoMode } from '@/lib/demo';
import {
  clearAuthHash,
  currentPageHref,
  passwordResetRedirect,
  recoveryTokensFromUrl,
} from '@/lib/passwordReset';
import { clipText, USERNAME_MAX } from '@/lib/textLimits';
import { isNativeAppleSignInAvailable, OAuthCancelledError, requestNativeAppleCredential } from '@/lib/oauthApple';
import {
  displayNameFromAuthUser,
  isEmptyDisplayName,
  usernameFromAuthUser,
  usernameWithSuffix,
} from '@/lib/oauthProfile';
import { isOwnAuthRedirect, parseAuthCallbackUrl } from '@/lib/oauthRedirect';
import { startOAuthSession, type OAuthProvider } from '@/lib/oauthSession';
import { assertAllowedUserText, containsObjectionableText } from '@/lib/contentFilter';
import { User } from '@/types';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isSignedIn: boolean;
  needsPasswordReset: boolean;
  signUp: (email: string, password: string, username: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isDuplicateProfile(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '23505' || (error?.message ?? '').includes('duplicate key');
}

function isRejectedProfileText(error: { message?: string } | null): boolean {
  return (error?.message ?? '').toLowerCase().includes('not allowed');
}

function neutralProfileHandle(userId: string): string {
  const suffix = userId.replace(/-/g, '').slice(0, 8) || 'user';
  return `diner_${suffix}`;
}

function isUsernameConflict(error: { message?: string } | null): boolean {
  return (error?.message ?? '').toLowerCase().includes('username');
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [needsPasswordReset, setNeedsPasswordReset] = useState(false);
  // Bumped around profile writes so an in-flight listener read cannot
  // overwrite the row we just saved.
  const profileEpoch = useRef(0);
  const handledCallback = useRef<string | null>(null);

  const loadProfile = async (userId: string): Promise<User | null> => {
    try {
      const profile = await fetchOwnProfile();
      if (!profile || profile.id !== userId) return null;
      return syncOwnTimeZone(profile);
    } catch {
      return null;
    }
  };

  /**
   * Fetch the public users row for an auth user.
   * If no row exists yet, auto-create one so the user isn't stuck.
   * A lost insert race re-reads the row another writer just created.
   */
  const fetchOrCreateProfile = async (authUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown> | null;
  }): Promise<User | null> => {
    const existing = await loadProfile(authUser.id);
    if (existing) return existing;

    let username = usernameFromAuthUser(authUser);
    let displayName = displayNameFromAuthUser(authUser, username);
    if (containsObjectionableText(username) || containsObjectionableText(displayName)) {
      username = neutralProfileHandle(authUser.id);
      displayName = username;
    }
    const { error: insertError } = await supabase.from('users').insert({
      id: authUser.id,
      username,
      display_name: displayName,
    });

    if (insertError && isDuplicateProfile(insertError) && isUsernameConflict(insertError)) {
      const retry = await supabase.from('users').insert({
        id: authUser.id,
        username: usernameWithSuffix(username, authUser.id),
        display_name: displayName,
      });
      if (retry.error && !isDuplicateProfile(retry.error)) {
        console.error('Failed to create user profile:', retry.error.message);
        return null;
      }
    } else if (insertError && isRejectedProfileText(insertError)) {
      // A provider name or email local part failed the profile text check.
      // Use a neutral handle, which always passes, so the diner still gets a profile.
      const neutral = neutralProfileHandle(authUser.id);
      const retry = await supabase.from('users').insert({
        id: authUser.id,
        username: neutral,
        display_name: neutral,
      });
      if (retry.error && !isDuplicateProfile(retry.error)) {
        console.error('Failed to create user profile:', retry.error.message);
        return null;
      }
    } else if (insertError && !isDuplicateProfile(insertError)) {
      console.error('Failed to create user profile:', insertError.message);
      return null;
    }

    return loadProfile(authUser.id);
  };

  const publishProfile = (profile: User | null, epoch: number) => {
    if (epoch !== profileEpoch.current || !profile) return;
    setUser(profile);
  };

  const applyAppleDisplayName = async (userId: string, fullName: string | null) => {
    if (!fullName) return;
    const profile = await loadProfile(userId);
    if (!profile || !isEmptyDisplayName(profile.display_name, profile.username)) return;
    try {
      await updateUserProfile(userId, { display_name: fullName });
      await supabase.auth.updateUser({ data: { full_name: fullName } });
    } catch {
      // The session is already valid. A missing first-sign-in name can be edited later.
    }
  };

  const finishSessionUser = async (authUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown> | null;
  }) => {
    const profile = await fetchOrCreateProfile(authUser);
    if (profile) {
      setUser(profile);
    } else {
      throw new Error('Failed to load user profile');
    }
  };

  const completeAuthCallback = async (href: string | undefined): Promise<boolean> => {
    if (!href || handledCallback.current === href) return false;
    const parsed = parseAuthCallbackUrl(href);
    if (!parsed || parsed.kind === 'ignored') return false;
    if (parsed.code && !isOwnAuthRedirect(href)) return false;
    handledCallback.current = href;

    if (parsed.kind === 'cancel') {
      throw new OAuthCancelledError();
    }
    if (parsed.kind === 'error') {
      throw new Error(parsed.message || 'Sign-in failed. Try again.');
    }
    if (parsed.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(parsed.code);
      if (error) throw error;
      // PKCE recovery links carry only ?code=. Supabase records that the
      // stored verifier came from resetPasswordForEmail and reports it as
      // redirectType PASSWORD_RECOVERY, which is not in the public types.
      const redirectType =
        data && typeof data === 'object' && 'redirectType' in data
          ? (data as { redirectType?: unknown }).redirectType
          : null;
      if (parsed.kind === 'recovery' || parsed.isRecovery || redirectType === 'PASSWORD_RECOVERY') {
        setNeedsPasswordReset(true);
      }
      if (Platform.OS === 'web') clearAuthHash();
      return true;
    }
    // Implicit tokens are only trusted from a recovery link (type=recovery).
    // With PKCE, OAuth never returns tokens in the URL, so any other link
    // carrying tokens could sign the diner into someone else's account.
    if (
      parsed.accessToken &&
      parsed.refreshToken &&
      (parsed.kind === 'recovery' || parsed.isRecovery)
    ) {
      const { error } = await supabase.auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error) throw error;
      if (Platform.OS === 'web') clearAuthHash();
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (isDemoMode()) {
      setIsLoading(false);
      return;
    }

    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl) {
      console.warn('Supabase not configured — skipping auth init');
      setIsLoading(false);
      return;
    }

    (async () => {
      try {
        const recovery = recoveryTokensFromUrl(currentPageHref());
        if (recovery) {
          setNeedsPasswordReset(true);
          const { error: recoveryError } = await supabase.auth.setSession({
            access_token: recovery.accessToken,
            refresh_token: recovery.refreshToken,
          });
          if (recoveryError) throw recoveryError;
          clearAuthHash();
        } else {
          const href =
            currentPageHref() ??
            (await Linking.getInitialURL().catch(() => null)) ??
            undefined;
          await completeAuthCallback(href);
        }

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (data.session?.user) {
          const epoch = profileEpoch.current;
          const profile = await fetchOrCreateProfile(data.session.user);
          publishProfile(profile, epoch);
        }
      } catch (error) {
        console.error('Auth session error:', error);
      } finally {
        setIsLoading(false);
      }
    })();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setNeedsPasswordReset(true);
        }
        (async () => {
          if (session?.user) {
            const epoch = profileEpoch.current;
            const profile = await fetchOrCreateProfile(session.user);
            publishProfile(profile, epoch);
          } else {
            setUser(null);
          }
        })();
      }
    );

    const linking = Linking.addEventListener('url', ({ url }) => {
      void completeAuthCallback(url).catch((error: unknown) => {
        console.error('Auth callback error:', error);
      });
    });

    return () => {
      authListener?.subscription.unsubscribe();
      linking.remove();
    };
  }, []);

  const signUp = async (email: string, password: string, username: string) => {
    const boundedUsername = clipText(username, USERNAME_MAX);
    if (!boundedUsername) throw new Error('Username is required');
    assertAllowedUserText(boundedUsername);
    if (isDemoMode()) {
      setUser(demoSignUp(email, boundedUsername));
      return;
    }
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
    });

    if (authError) throw authError;
    if (!authData.user) throw new Error('No user returned');

    // Invalidate reads already in flight, and again after the write so a
    // listener that started during the insert cannot publish a stale row.
    profileEpoch.current += 1;

    // The auth listener may insert the profile first. A duplicate key is fine.
    const { error: userError } = await supabase.from('users').insert({
      id: authData.user.id,
      username: boundedUsername,
      display_name: boundedUsername,
    });

    if (userError && !isDuplicateProfile(userError)) throw userError;
    if (isDuplicateProfile(userError)) {
      const { error: updateError } = await supabase
        .from('users')
        .update({ username: boundedUsername, display_name: boundedUsername })
        .eq('id', authData.user.id);
      if (updateError) throw updateError;
    }

    // Drop any listener read that started before this write finished.
    profileEpoch.current += 1;
    const epoch = profileEpoch.current;
    const profile = await fetchOrCreateProfile(authData.user);
    if (!profile) {
      throw new Error('Failed to load user profile after sign up');
    }
    publishProfile(profile, epoch);
  };

  const signIn = async (email: string, password: string) => {
    if (isDemoMode()) {
      setUser(demoSignIn(email));
      return;
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) throw error;
    if (!data.user) throw new Error('No user returned');

    await finishSessionUser(data.user);
  };

  const finishOAuth = async (provider: OAuthProvider) => {
    if (isDemoMode()) {
      throw new Error('Sample session does not sign in with Apple or Google.');
    }
    const result = await startOAuthSession(provider);
    if (result.pendingRedirect) return;
    if (result.callbackUrl) {
      await completeAuthCallback(result.callbackUrl);
    }
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session?.user) throw new Error('No user returned');
    await finishSessionUser(data.session.user);
  };

  const signInWithGoogle = async () => {
    await finishOAuth('google');
  };

  const signInWithApple = async () => {
    if (isDemoMode()) {
      throw new Error('Sample session does not sign in with Apple or Google.');
    }
    const nativeAvailable = await isNativeAppleSignInAvailable();
    if (!nativeAvailable) {
      await finishOAuth('apple');
      return;
    }

    const credential = await requestNativeAppleCredential();
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'apple',
      token: credential.identityToken,
      nonce: credential.rawNonce,
    });
    if (error) throw error;
    if (!data.user) throw new Error('No user returned');
    await finishSessionUser(data.user);
    await applyAppleDisplayName(data.user.id, credential.fullName);
    if (credential.authorizationCode) {
      await storeAppleAuthorization(credential.authorizationCode).catch(() => undefined);
    }
    const refreshed = await loadProfile(data.user.id);
    if (refreshed) setUser(refreshed);
  };

  const requestPasswordReset = async (email: string) => {
    const trimmed = email.trim();
    if (!trimmed) throw new Error('Email is required');
    if (isDemoMode()) return;
    const redirectTo = passwordResetRedirect(currentPageHref());
    const { error } = await supabase.auth.resetPasswordForEmail(
      trimmed,
      redirectTo ? { redirectTo } : undefined,
    );
    if (error) throw error;
  };

  const updatePassword = async (password: string) => {
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters');
    }
    if (isDemoMode()) {
      setNeedsPasswordReset(false);
      return;
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setNeedsPasswordReset(false);
  };

  const refreshUser = async () => {
    if (isDemoMode()) {
      setUser(demoCurrentUser());
      return;
    }
    if (!user?.id) return;
    const profile = await fetchOrCreateProfile({ id: user.id, email: undefined });
    if (profile) setUser(profile);
  };

  const signOut = async () => {
    if (isDemoMode()) {
      setUser(null);
      return;
    }
    // Keep the navigator mounted. Toggling the root loading flag unmounts it
    // and crashes Expo Router on web (reading `stale` from an empty state).
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isSignedIn: !!user,
        needsPasswordReset,
        signUp,
        signIn,
        signInWithGoogle,
        signInWithApple,
        requestPasswordReset,
        updatePassword,
        signOut,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
