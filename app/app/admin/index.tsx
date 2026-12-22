import { useEffect, useState } from 'react';
import { Redirect, Stack, router } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../../src/lib/auth/AuthProvider';
import { AdminCommandFrame } from '../../../src/components/os/AdminCommandFrame';
import {
  ensureMemberTokenFromSupabase,
  readMemberToken,
} from '../../../src/lib/auth/memberDesk';
import { readCaptainToken } from '../../../src/lib/auth/captainDesk';
import { env } from '../../../src/config/env';
import { colors } from '../../../src/theme/colors';

/** Admin Command OS — oversight + support. Server enforces admin role on APIs. */
export default function AdminHome() {
  const { user, loading, captainDesk, localDesk, signOut } = useAuth();
  const [gate, setGate] = useState<'loading' | 'admin' | 'blocked'>('loading');
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) return;
    if (captainDesk || localDesk) {
      setGate('admin');
      return;
    }
    let alive = true;
    void (async () => {
      try {
        if (readCaptainToken()) {
          if (alive) setGate('admin');
          return;
        }
        const token = (await ensureMemberTokenFromSupabase()) || readMemberToken();
        if (!token) {
          if (alive) {
            setSignedInEmail(user.email || null);
            setGate('blocked');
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
        if (!alive) return;
        setSignedInEmail(data.email || user.email || null);
        setGate(data.admin ? 'admin' : 'blocked');
      } catch {
        if (alive) {
          setSignedInEmail(user.email || null);
          setGate('blocked');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [loading, user, captainDesk, localDesk]);

  if (loading || (user && gate === 'loading')) return null;
  if (!user) return <Redirect href="/app/login" />;

  if (Platform.OS !== 'web') {
    return (
      <View style={styles.fallback}>
        <Stack.Screen options={{ title: 'Admin Command OS', headerShown: false }} />
        <Text style={styles.kicker}>ADMIN COMMAND OS</Text>
        <Text style={styles.title}>Open on web</Text>
        <Text style={styles.sub}>
          Full Admin Command OS runs in the browser at /app/admin.
        </Text>
      </View>
    );
  }

  if (gate === 'blocked') {
    return (
      <View style={styles.fallback}>
        <Stack.Screen options={{ title: 'Admin Command OS', headerShown: false }} />
        <Text style={styles.kicker}>ADMIN COMMAND OS</Text>
        <Text style={styles.title}>Admin role required</Text>
        <Text style={styles.sub}>
          Signed in as {signedInEmail || user.email || 'this account'}. Admin
          Command OS only opens for allowlisted admin emails. Sign out, then
          sign in with the admin email.
        </Text>
        <Pressable
          style={styles.btn}
          onPress={() => {
            void signOut().then(() => router.replace('/app/login'));
          }}
        >
          <Text style={styles.btnText}>Sign out and switch account</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Admin Command OS', headerShown: false }} />
      <AdminCommandFrame />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A1931', width: '100%' },
  fallback: { flex: 1, backgroundColor: colors.navy, padding: 24, justifyContent: 'center' },
  kicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 2,
    color: colors.gold,
  },
  title: {
    marginTop: 8,
    fontFamily: 'Montserrat_800ExtraBold',
    fontSize: 28,
    color: colors.white,
  },
  sub: {
    marginTop: 8,
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
    lineHeight: 22,
  },
  btn: {
    marginTop: 20,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  btnText: {
    fontFamily: 'Montserrat_700Bold',
    color: colors.gold,
    fontSize: 14,
  },
  hint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
    color: colors.textMuted,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: 'rgba(212,175,55,0.08)',
  },
});
