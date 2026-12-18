import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  getSupabaseConfigError,
  isSupabaseConfigured,
  supabase,
} from '@/lib/supabase';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  created_at: string;
  updated_at: string;
}

export interface AuthActionResult {
  error: string | null;
}

export interface SignUpPayload {
  email: string;
  password: string;
  fullName?: string;
}

export interface SignUpResult extends AuthActionResult {
  requiresEmailConfirmation: boolean;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isRecoveryMode: boolean;
  isConfigured: boolean;
  configError: string | null;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (payload: SignUpPayload) => Promise<SignUpResult>;
  signOut: () => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
  updateProfileName: (fullName: string) => Promise<AuthActionResult>;
  refreshProfile: () => Promise<void>;
  clearRecoveryMode: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function mapAuthError(error: unknown, fallback = 'An unexpected authentication error occurred.'): string {
  const rawMessage =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message
        : '';

  const normalized = rawMessage.toLowerCase();

  if (!normalized) return fallback;
  if (normalized.includes('invalid login credentials')) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'Please confirm your email address via the link sent to your inbox before signing in.';
  }
  if (normalized.includes('already registered') || normalized.includes('already been registered')) {
    return 'An account with this email address already exists. Try signing in or resetting your password.';
  }
  if (normalized.includes('password should be at least') || normalized.includes('weak password')) {
    return 'Password must be at least 8 characters long and meet security requirements.';
  }
  if (normalized.includes('same password') || normalized.includes('different from the old password')) {
    return 'Your new password must be different from your previous password.';
  }
  if (normalized.includes('rate limit') || normalized.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (normalized.includes('auth session missing') || normalized.includes('session_not_found')) {
    return 'Your session is missing or expired. Please request a fresh link or sign in again.';
  }
  if (normalized.includes('failed to fetch') || normalized.includes('networkerror')) {
    return 'Unable to reach Supabase Auth. Check your internet connection and VITE_SUPABASE_URL.';
  }
  if (normalized.includes('expired') || normalized.includes('otp_expired')) {
    return 'This verification or recovery link has expired. Please request a new one.';
  }

  return rawMessage;
}

function hasRecoveryHashInUrl(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hash.includes('type=recovery');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(hasRecoveryHashInUrl);

  const configError = getSupabaseConfigError();

  const fetchProfile = useCallback(async (userId: string): Promise<UserProfile | null> => {
    if (!supabase) return null;

    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return data as UserProfile;
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user?.id) {
      setProfile(null);
      return;
    }
    const nextProfile = await fetchProfile(user.id);
    if (nextProfile) {
      setProfile(nextProfile);
    }
  }, [fetchProfile, user?.id]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (!error) {
          setSession(data.session ?? null);
          setUser(data.session?.user ?? null);
        }
        if (hasRecoveryHashInUrl()) {
          setIsRecoveryMode(true);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);

      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      } else if (event === 'SIGNED_OUT') {
        setProfile(null);
        setIsRecoveryMode(false);
      }

      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user?.id || !supabase) {
      setProfile(null);
      return;
    }

    let active = true;
    fetchProfile(user.id).then((nextProfile) => {
      if (active) {
        setProfile(nextProfile);
      }
    });

    return () => {
      active = false;
    };
  }, [fetchProfile, user?.id]);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthActionResult> => {
    if (!supabase) {
      return { error: configError ?? 'Supabase is not configured.' };
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return { error: mapAuthError(error, 'Unable to sign in.') };
    }

    return { error: null };
  }, [configError]);

  const signUp = useCallback(
    async ({ email, password, fullName }: SignUpPayload): Promise<SignUpResult> => {
      if (!supabase) {
        return {
          error: configError ?? 'Supabase is not configured.',
          requiresEmailConfirmation: false,
        };
      }

      const trimmedName = fullName?.trim() ?? '';
      const emailRedirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/dashboard` : undefined;

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: trimmedName ? { full_name: trimmedName } : undefined,
          emailRedirectTo,
        },
      });

      if (error) {
        return {
          error: mapAuthError(error, 'Unable to create your account.'),
          requiresEmailConfirmation: false,
        };
      }

      const requiresEmailConfirmation = !data.session;
      return { error: null, requiresEmailConfirmation };
    },
    [configError],
  );

  const signOut = useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase) {
      setSession(null);
      setUser(null);
      setProfile(null);
      setIsRecoveryMode(false);
      return { error: null };
    }

    const { error } = await supabase.auth.signOut();
    if (error) {
      return { error: mapAuthError(error, 'Unable to sign out.') };
    }

    setSession(null);
    setUser(null);
    setProfile(null);
    setIsRecoveryMode(false);
    return { error: null };
  }, []);

  const requestPasswordReset = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return { error: configError ?? 'Supabase is not configured.' };
      }

      const redirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined;

      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });

      if (error) {
        return { error: mapAuthError(error, 'Unable to send password reset email.') };
      }

      return { error: null };
    },
    [configError],
  );

  const updatePassword = useCallback(
    async (newPassword: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return { error: configError ?? 'Supabase is not configured.' };
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });

      if (error) {
        return { error: mapAuthError(error, 'Unable to update password.') };
      }

      setIsRecoveryMode(false);
      return { error: null };
    },
    [configError],
  );

  const updateProfileName = useCallback(
    async (fullName: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return { error: configError ?? 'Supabase is not configured.' };
      }
      if (!user?.id) {
        return { error: 'You must be signed in to update your profile.' };
      }

      const trimmed = fullName.trim();
      if (trimmed.length < 2) {
        return { error: 'Display name must be at least 2 characters.' };
      }
      if (trimmed.length > 80) {
        return { error: 'Display name must be 80 characters or fewer.' };
      }

      const { data, error } = await supabase
        .from('profiles')
        .update({ full_name: trimmed })
        .eq('id', user.id)
        .select('id, full_name, email, created_at, updated_at')
        .single();

      if (error) {
        return { error: mapAuthError(error, 'Unable to update profile name.') };
      }

      setProfile(data as UserProfile);
      return { error: null };
    },
    [configError, user?.id],
  );

  const clearRecoveryMode = useCallback(() => {
    setIsRecoveryMode(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      loading,
      isRecoveryMode,
      isConfigured: isSupabaseConfigured,
      configError,
      signIn,
      signUp,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateProfileName,
      refreshProfile,
      clearRecoveryMode,
    }),
    [
      session,
      user,
      profile,
      loading,
      isRecoveryMode,
      configError,
      signIn,
      signUp,
      signOut,
      requestPasswordReset,
      updatePassword,
      updateProfileName,
      refreshProfile,
      clearRecoveryMode,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
