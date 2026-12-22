import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabase } from '../supabase';
import { env, isGoogleAuthConfigured, isSupabaseConfigured } from '../../config/env';
import {
  captainDeskSession,
  loginCaptainOnServer,
  readCaptainDeskFlag,
  readCaptainToken,
  verifyCaptainToken,
  writeCaptainDeskFlag,
} from './captainDesk';
import {
  isLocalDeskHost,
  localDeskSession,
  readLocalDeskFlag,
  writeLocalDeskFlag,
} from './localDesk';
import {
  ensureMemberTokenFromSupabase,
  loginMemberOnServer,
  memberDeskSession,
  readMemberDeskFlag,
  readMemberToken,
  registerMemberOnServer,
  verifyMemberToken,
  writeMemberDeskFlag,
} from './memberDesk';
import { clearSignedInFrames } from './memberSession.mjs';

WebBrowser.maybeCompleteAuthSession();

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  configured: boolean;
  localDesk: boolean;
  captainDesk: boolean;
  memberDesk: boolean;
  signInWithGoogle: () => Promise<{ error?: string }>;
  signInWithEmail: (
    email: string,
    password: string,
  ) => Promise<{ error?: string }>;
  signUpWithEmail: (
    email: string,
    password: string,
  ) => Promise<{ error?: string; needsOnboarding?: boolean }>;
  signInLocalDesk: () => Promise<{ error?: string }>;
  signInCaptain: (password: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function redirectTo(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}/app`;
  }
  return 'tradflow://';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const configured = isSupabaseConfigured() && isGoogleAuthConfigured();
  const localDesk =
    Boolean(session?.access_token === 'local-desk') && isLocalDeskHost();
  const captainDesk = Boolean(session?.access_token === 'captain-desk');
  const memberDesk = Boolean(session?.access_token === 'member-desk');

  const restoreDeskSession = async (): Promise<Session | null> => {
    if (readLocalDeskFlag() && isLocalDeskHost()) {
      return localDeskSession();
    }
    if (readMemberDeskFlag()) {
      const token = readMemberToken();
      const email = token ? await verifyMemberToken(token) : null;
      if (email) {
        return memberDeskSession(email);
      }
      writeMemberDeskFlag(false);
    }
    if (readCaptainDeskFlag()) {
      const token = readCaptainToken();
      if (token && (await verifyCaptainToken(token))) {
        return captainDeskSession();
      }
      writeCaptainDeskFlag(false);
    }
    return null;
  };

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    void (async () => {
      const supabase = getSupabase();
      if (!supabase) {
        const desk = await restoreDeskSession();
        if (!cancelled) {
          setSession(desk);
          setLoading(false);
        }
        return;
      }

      try {
        const { data } = await supabase.auth.getSession();
        if (cancelled) return;
        if (data.session) {
          writeLocalDeskFlag(false);
          writeCaptainDeskFlag(false);
          setSession(data.session);
          void ensureMemberTokenFromSupabase();
        } else {
          const desk = await restoreDeskSession();
          setSession(desk);
        }
      } catch {
        if (!cancelled) {
          const desk = await restoreDeskSession();
          setSession(desk);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }

      const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
        if (next) {
          writeLocalDeskFlag(false);
          writeCaptainDeskFlag(false);
          setSession(next);
          void ensureMemberTokenFromSupabase();
          return;
        }
        void restoreDeskSession().then((desk) => setSession(desk));
      });

      unsubscribe = () => sub.subscription.unsubscribe();
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase) {
      return { error: 'Supabase is not configured' };
    }
    if (!env.googleWebClientId) {
      return { error: 'Google Client ID missing' };
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectTo(),
        skipBrowserRedirect: Platform.OS !== 'web',
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });

    if (error) {
      return { error: error.message };
    }

    if (Platform.OS !== 'web' && data?.url) {
      const result = await WebBrowser.openAuthSessionAsync(
        data.url,
        redirectTo(),
      );
      if (result.type !== 'success') {
        return { error: 'Google sign-in cancelled' };
      }
    }

    return {};
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    writeLocalDeskFlag(false);
    writeCaptainDeskFlag(false);
    const typed = email.trim().toLowerCase();

    const supabase = getSupabase();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const current = data.session?.user?.email?.trim().toLowerCase() || '';
      if (current && current !== typed) {
        await supabase.auth.signOut();
        writeMemberDeskFlag(false);
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (!error) {
        const member = await loginMemberOnServer(email, password);
        if (member.ok) {
          writeMemberDeskFlag(true, member.token);
        } else {
          writeMemberDeskFlag(false);
          await ensureMemberTokenFromSupabase();
        }
        return {};
      }
    }

    writeMemberDeskFlag(false);

    const member = await loginMemberOnServer(email, password);
    if (!member.ok) {
      return {
        error:
          member.error === 'invalid_credentials'
            ? 'Invalid email or password'
            : member.error,
      };
    }
    writeMemberDeskFlag(true, member.token);
    setSession(memberDeskSession(member.email));
    return {};
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    writeLocalDeskFlag(false);
    writeCaptainDeskFlag(false);
    writeMemberDeskFlag(false);

    const supabase = getSupabase();
    if (supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: email.trim().split('@')[0] },
          emailRedirectTo:
            Platform.OS === 'web' && typeof window !== 'undefined'
              ? `${window.location.origin}/app/onboarding`
              : undefined,
        },
      });
      if (!error && data.session) {
        return { needsOnboarding: true };
      }
    }

    let member = await registerMemberOnServer(email, password);
    if (!member.ok && member.error === 'already_registered') {
      member = await loginMemberOnServer(email, password);
    }
    if (!member.ok) {
      return { error: member.error };
    }
    writeMemberDeskFlag(true, member.token);
    setSession(memberDeskSession(member.email));
    return { needsOnboarding: true };
  }, []);

  const signInLocalDesk = useCallback(async () => {
    if (!isLocalDeskHost()) {
      return { error: 'Local desk is only available on localhost' };
    }
    writeCaptainDeskFlag(false);
    writeMemberDeskFlag(false);
    writeLocalDeskFlag(true);
    setSession(localDeskSession());
    return {};
  }, []);

  const signInCaptain = useCallback(async (password: string) => {
    const result = await loginCaptainOnServer(password);
    if (!result.ok) {
      return { error: result.error };
    }
    writeLocalDeskFlag(false);
    writeMemberDeskFlag(false);
    writeCaptainDeskFlag(true, result.token);
    setSession(captainDeskSession());
    return {};
  }, []);

  const signOut = useCallback(async () => {
    clearSignedInFrames();
    writeLocalDeskFlag(false);
    writeCaptainDeskFlag(false);
    writeMemberDeskFlag(false);
    const supabase = getSupabase();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
  }, []);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      configured,
      localDesk,
      captainDesk,
      memberDesk,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signInLocalDesk,
      signInCaptain,
      signOut,
    }),
    [
      session,
      loading,
      configured,
      localDesk,
      captainDesk,
      memberDesk,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signInLocalDesk,
      signInCaptain,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
