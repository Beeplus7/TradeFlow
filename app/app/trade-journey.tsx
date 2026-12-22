import { Redirect, Stack } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { CaptainIgnitionFrame } from '../../src/components/marketing/CaptainIgnitionFrame';
import { OsNotifyBar } from '../../src/components/os/OsNotifyBar';
import { colors } from '../../src/theme/colors';

/** Captain Ignition + TFC Wallet — FIRE only entry (no Start button). */
export default function TradeJourneyScreen() {
  const { user, loading } = useAuth();

  if (!loading && !user) {
    return <Redirect href="/app/login" />;
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, title: 'Trade Journey' }} />
      <OsNotifyBar />
      {Platform.OS === 'web' ? (
        <View style={styles.toolbar}>
          <Link href="/dashboard-preview" asChild>
            <Pressable>
              <Text style={styles.link}>← UPRM Home</Text>
            </Pressable>
          </Link>
          <Text style={styles.title}>CAPTAIN IGNITION • TFC WALLET</Text>
          <Link href={"/app/support" as never} asChild>
            <Pressable>
              <Text style={styles.link}>Help</Text>
            </Pressable>
          </Link>
          <Link href={"/app/mailbox" as never} asChild>
            <Pressable>
              <Text style={styles.link}>Mailbox</Text>
            </Pressable>
          </Link>
          <Link href="/app/station" asChild>
            <Pressable>
              <Text style={styles.link}>Command Center →</Text>
            </Pressable>
          </Link>
        </View>
      ) : null}
      <CaptainIgnitionFrame />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy, paddingBottom: 128 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.navyDeep,
    zIndex: 20,
  },
  title: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    letterSpacing: 1.2,
    color: colors.gold,
  },
  link: {
    fontFamily: 'Inter_600SemiBold',
    color: colors.goldLight,
    fontSize: 12,
  },
});