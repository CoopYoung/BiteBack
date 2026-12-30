import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchOwnProfile, syncOwnTimeZone } from '@/lib/api/account';
import { configurePurchases, logOutPurchases } from '@/lib/purchases';
import { demoCurrentUser, demoSignIn, demoSignUp, isDemoMode } from '@/lib/demo';
import {
  clearAuthHash,
  currentPageHref,
  passwordResetRedirect,
  recoveryTokensFromUrl,
} from '@/lib/passwordReset';
import { clipText, USERNAME_MAX } from '@/lib/textLimits';
import { assertAllowedUserText, fallbackProfileName } from '@/lib/contentFilter';
import { User } from '@/types';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isSignedIn: boolean;
  needsPasswordReset: boolean;
  signUp: (email: string, password: string, username: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isDuplicateProfile(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '23505' || (error?.message ?? '').includes('duplicate key');
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [needsPasswordReset, setNeedsPasswordReset] = useState(false);
  // Bumped around profile writes so an in-flight listener read cannot
  // overwrite the row we just saved.
  const profileEpoch = useRef(0);

  const loadProfile = async (userId: string): Promise<User | null> => {
    try {
      const profile = await fetchOwnProfile();
      if (!profile || profile.id !== userId) return null;
      const synced = await syncOwnTimeZone(profile);
      await configurePurchases(synced.id);
      return synced;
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
  }): Promise<User | null> => {
    const existing = await loadProfile(authUser.id);
    if (existing) return existing;

    const username = fallbackProfileName(authUser.email, authUser.id);
    const { error: insertError } = await supabase.from('users').insert({
      id: authUser.id,
      username,
      display_name: username,
    });

    if (insertError && !isDuplicateProfile(insertError)) {
      console.error('Failed to create user profile:', insertError.message);
      return null;
    }

    return loadProfile(authUser.id);
  };

  const publishProfile = (profile: User | null, epoch: number) => {
    if (epoch !== profileEpoch.current || !profile) return;
    setUser(profile);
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

    return () => {
      authListener?.subscription.unsubscribe();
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

    const profile = await fetchOrCreateProfile(data.user);
    if (profile) {
      setUser(profile);
    } else {
      throw new Error('Failed to load user profile');
    }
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
    await logOutPurchases();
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
