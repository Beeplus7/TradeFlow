import { Link, Redirect, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { UprmDashboardFrame } from '../src/components/marketing/UprmDashboardFrame';
import { UprmNavChrome } from '../src/components/marketing/UprmNavChrome';
import { useAuth } from '../src/lib/auth/AuthProvider';
import { waitForMemberDeskToken } from '../src/lib/auth/memberDesk';
import { colors } from '../src/theme/colors';

type DeskState = 'waiting' | 'connecting' | 'ready' | 'failed';

/** Main UPRM production home — navy/gold desk (replaces plug-and-play artifact). */
export default function DashboardPreviewPage() {
  const { user, loading } = useAuth();
  const [deskState, setDeskState] = useState<DeskState>('waiting');

  useEffect(() => {
    if (Platform.OS !== 'web') {
      setDeskState('ready');
      return;
    }
    if (loading) {
      setDeskState('waiting');
      return;
    }
    if (!user) {
      setDeskState('waiting');
      return;
    }

    let cancelled = false;
    setDeskState('connecting');
    void waitForMemberDeskToken(20, 350)
      .then((token) => {
        if (!cancelled) setDeskState(token ? 'ready' : 'failed');
      })
      .catch(() => {
        if (!cancelled) setDeskState('failed');
      });

    return () => {
      cancelled = true;
    };
  }, [user, loading]);

  if (!loading && !user) {
    return <Redirect href="/app/login" />;
  }

  const showIframe = deskState === 'ready';

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, title: 'UPRM Home' }} />
      {!showIframe ? (
        <View style={styles.connecting}>
          {deskState === 'failed' ? (
            <>
              <Text style={styles.connectingText}>Could not open UPRM desk session.</Text>
              <Text style={styles.failHint}>
                Sign out, then sign in again with email + password or Google.
              </Text>
              <Link href="/app/login" asChild>
                <Pressable style={styles.loginBtn}>
                  <Text style={styles.loginBtnText}>Return to sign in</Text>
                </Pressable>
              </Link>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.gold} size="large" />
              <Text style={styles.connectingText}>
                {loading || deskState === 'waiting'
                  ? 'Loading your session…'
                  : 'Connecting UPRM desk…'}
              </Text>
            </>
          )}
        </View>
      ) : (
        <>
          <UprmNavChrome />
          <UprmDashboardFrame />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
    minHeight: Platform.OS === 'web' ? ('100%' as unknown as number) : undefined,
    backgroundColor: colors.navy,
    minWidth: 0,
  },
  connecting: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 24,
  },
  connectingText: {
    fontFamily: 'Montserrat_700Bold',
    fontSize: 15,
    color: colors.gold,
    textAlign: 'center',
  },
  failHint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 20,
    color: colors.textMuted,
    textAlign: 'center',
  },
  loginBtn: {
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    backgroundColor: colors.gold,
  },
  loginBtnText: {
    fontFamily: 'Montserrat_700Bold',
    fontSize: 14,
    color: colors.navy,
  },
});