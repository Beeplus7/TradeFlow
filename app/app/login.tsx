import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect, Link, router } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { isLocalDeskHost } from '../../src/lib/auth/localDesk';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../src/lib/auth/memberDesk';
import { env } from '../../src/config/env';
import {
  getCredentialStatuses,
  isGoogleAuthConfigured,
  isSupabaseConfigured,
} from '../../src/config/env';
import { ScreenFrame } from '../../src/components/layout/ScreenFrame';
import { brandCopy, colors } from '../../src/theme/colors';

type Mode = 'signin' | 'signup';

export default function LoginScreen() {
  const {
    user,
    loading,
    configured,
    localDesk,
    captainDesk,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    signInLocalDesk,
    signInCaptain,
    signOut,
  } = useAuth();
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captainPassword, setCaptainPassword] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<Mode>('signin');
  const statuses = getCredentialStatuses();
  const localHost = isLocalDeskHost();
  const supabaseReady = isSupabaseConfigured();
  const googleReady = configured && isGoogleAuthConfigured();
  const [adminHome, setAdminHome] = useState(false);
  const [homeReady, setHomeReady] = useState(false);

  useEffect(() => {
    if (loading || !user) {
      setHomeReady(false);
      return;
    }
    if (localDesk || captainDesk) {
      setAdminHome(true);
      setHomeReady(true);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const token = (await ensureMemberTokenFromSupabase()) || readMemberToken();
        if (!token) {
          if (alive) {
            setSignedInEmail(user.email || null);
            setAdminHome(false);
            setHomeReady(true);
          }
          return;
        }
        const base =
          env.apiBaseUrl.replace(/\/$/, '') ||
          (typeof window !== 'undefined' ? window.location.origin : '');
        const res = await fetch(`${base}/api/member/session`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json().catch(() => ({}))) as {
          admin?: boolean;
          email?: string;
        };
        if (alive) {
          setSignedInEmail(data.email || user.email || null);
          setAdminHome(Boolean(data.admin));
          setHomeReady(true);
        }
      } catch {
        if (alive) {
          setAdminHome(false);
          setHomeReady(true);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [loading, user, localDesk, captainDesk]);

  if (!loading && user && homeReady && (adminHome || localDesk || captainDesk)) {
    return <Redirect href="/app/admin" />;
  }
  if (!loading && user && !homeReady) return null;

  const onGoogle = async () => {
    setBusy(true);
    setError(null);
    const result = await signInWithGoogle();
    if (result.error) {
      setError(result.error);
    }
    setBusy(false);
  };

  const onEmail = async () => {
    setBusy(true);
    setError(null);
    const result =
      mode === 'signup'
        ? await signUpWithEmail(email, password)
        : await signInWithEmail(email, password);
    if ('error' in result && result.error) {
      setError(result.error);
      setBusy(false);
      return;
    }
    if (mode === 'signup' && 'needsOnboarding' in result && result.needsOnboarding) {
      router.replace('/app/onboarding');
    }
    setBusy(false);
  };

  const onLocalDesk = async () => {
    setBusy(true);
    setError(null);
    const result = await signInLocalDesk();
    if (result.error) {
      setError(result.error);
    }
    setBusy(false);
  };

  const onCaptain = async () => {
    setBusy(true);
    setError(null);
    const result = await signInCaptain(captainPassword);
    if (result.error) {
      setError(result.error);
    }
    setBusy(false);
  };

  return (
    <ScreenFrame maxWidth={420} centered scroll>
      <View style={styles.card}>
        <Link href="/" asChild>
          <Pressable>
            <Text style={styles.brand}>TradFlow</Text>
          </Pressable>
        </Link>
        <Text style={styles.tag}>{brandCopy.primary}</Text>
        <Text style={styles.sub}>{brandCopy.secondary}</Text>
        <Text style={styles.uprmHint}>
          Admin emails open Admin Command OS. Traders continue to UPRM Home.
        </Text>
        {user && homeReady && !adminHome ? (
          <View style={styles.sessionBox}>
            <Text style={styles.sessionText}>
              Signed in as {signedInEmail || user.email || 'this account'}. That
              account is a trader, so Admin Command OS stays blocked. Sign in
              with the admin email, or sign out first.
            </Text>
            <Pressable
              style={styles.localBtn}
              onPress={() => {
                void signOut();
              }}
            >
              <Text style={styles.localBtnText}>Sign out this account</Text>
            </Pressable>
            <Pressable
              style={styles.googleBtn}
              onPress={() =>
                router.replace(
                  Platform.OS === 'web' ? '/dashboard-preview' : '/app',
                )
              }
            >
              <Text style={styles.googleBtnText}>Continue to trader home</Text>
            </Pressable>
          </View>
        ) : null}

        {supabaseReady ? (
          <View style={styles.emailBlock}>
            <View style={styles.modeRow}>
              <Pressable
                style={[styles.modeBtn, mode === 'signin' && styles.modeBtnOn]}
                onPress={() => setMode('signin')}
              >
                <Text
                  style={[styles.modeText, mode === 'signin' && styles.modeTextOn]}
                >
                  Sign in
                </Text>
              </Pressable>
              <Pressable
                style={[styles.modeBtn, mode === 'signup' && styles.modeBtnOn]}
                onPress={() => setMode('signup')}
              >
                <Text
                  style={[styles.modeText, mode === 'signup' && styles.modeTextOn]}
                >
                  Register
                </Text>
              </Pressable>
            </View>
            <TextInput
              style={styles.emailInput}
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
            />
            <TextInput
              style={styles.emailInput}
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
            />
            <Pressable
              style={[
                styles.btn,
                (busy || !email || !password) && styles.btnDisabled,
              ]}
              disabled={busy || !email || !password}
              onPress={onEmail}
            >
              {busy ? (
                <ActivityIndicator color={colors.navy} />
              ) : (
                <Text style={styles.btnText}>
                  {mode === 'signup' ? 'Create account · Start onboarding' : 'Sign in'}
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {googleReady ? (
          <Pressable
            style={[styles.googleBtn, busy && styles.btnDisabled]}
            disabled={busy}
            onPress={onGoogle}
          >
            <Text style={styles.googleBtnText}>Continue with Google</Text>
          </Pressable>
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {localHost ? (
          <Pressable
            style={[styles.localBtn, busy && styles.btnDisabled]}
            disabled={busy}
            onPress={onLocalDesk}
          >
            <Text style={styles.localBtnText}>Open local admin · no VPS</Text>
          </Pressable>
        ) : (
          <View style={styles.captainBox}>
            <Text style={styles.captainLabel}>Captain · VPS admin</Text>
            <TextInput
              style={styles.captainInput}
              value={captainPassword}
              onChangeText={setCaptainPassword}
              placeholder="Captain password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              style={[styles.localBtn, (busy || !captainPassword) && styles.btnDisabled]}
              disabled={busy || !captainPassword}
              onPress={onCaptain}
            >
              <Text style={styles.localBtnText}>Enter admin area</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.statusBox}>
          {statuses.map((s) => (
            <Text key={s.group} style={styles.statusLine}>
              {s.ready ? '●' : '○'} {s.label}
            </Text>
          ))}
        </View>

        <Text style={styles.hint}>
          New traders: register, then complete onboarding (risk, £50 dish, keys).
          Google and email use the same TradFlow OS account.
        </Text>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingVertical: 32,
    paddingHorizontal: 28,
  },
  brand: {
    fontFamily: 'Montserrat_800ExtraBold',
    fontSize: 36,
    color: colors.gold,
    letterSpacing: -1,
  },
  tag: {
    marginTop: 12,
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 1.4,
    color: colors.goldLight,
  },
  sub: {
    marginTop: 8,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    color: colors.textMuted,
  },
  uprmHint: {
    marginTop: 10,
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    lineHeight: 16,
    color: colors.goldLight,
  },
  sessionBox: {
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.gold,
    backgroundColor: 'rgba(212,175,55,0.08)',
    gap: 8,
  },
  sessionText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 13,
    lineHeight: 18,
    color: colors.text,
  },
  emailBlock: { marginTop: 24, gap: 10 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  modeBtnOn: {
    borderColor: colors.gold,
    backgroundColor: 'rgba(212,175,55,0.12)',
  },
  modeText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: colors.textMuted,
  },
  modeTextOn: { color: colors.gold },
  emailInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.navyDeep,
  },
  btn: {
    marginTop: 4,
    backgroundColor: colors.gold,
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.5 },
  googleBtn: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  googleBtnText: {
    fontFamily: 'Montserrat_700Bold',
    color: colors.white,
    fontSize: 14,
  },
  localBtn: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.gold,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  localBtnText: {
    fontFamily: 'Montserrat_700Bold',
    color: colors.gold,
    fontSize: 14,
  },
  captainBox: {
    marginTop: 20,
    gap: 10,
  },
  captainLabel: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 1.2,
    color: colors.goldLight,
    textTransform: 'uppercase',
  },
  captainInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.navyDeep,
  },
  btnText: {
    fontFamily: 'Montserrat_700Bold',
    color: colors.navy,
    fontSize: 15,
  },
  error: {
    marginTop: 12,
    color: colors.danger,
    fontFamily: 'Inter_500Medium',
  },
  statusBox: {
    marginTop: 24,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.navyDeep,
    gap: 6,
  },
  statusLine: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    color: colors.textMuted,
  },
  hint: {
    marginTop: 16,
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    lineHeight: 18,
    color: colors.textMuted,
  },
});