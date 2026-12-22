import { Redirect, Stack } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { TradingStationFrame } from '../../src/components/marketing/TradingStationFrame';
import { OsNotifyBar } from '../../src/components/os/OsNotifyBar';
import { colors } from '../../src/theme/colors';

/** TIKCAST-style command center + TradFlow Floater — web station build. */
export default function TradingStationScreen() {
  const { user, loading } = useAuth();

  if (!loading && !user) {
    return <Redirect href="/app/login" />;
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, title: 'Trading Station' }} />
      <OsNotifyBar />
      {Platform.OS === 'web' ? (
        <View style={styles.toolbar}>
          <Link href="/app/execute" asChild>
            <Pressable>
              <Text style={styles.link}>← Execution OS</Text>
            </Pressable>
          </Link>
          <Text style={styles.title}>COMMAND CENTER • LIVE TEST</Text>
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
          <Link href="/dashboard-preview" asChild>
            <Pressable>
              <Text style={styles.link}>Dashboard</Text>
            </Pressable>
          </Link>
        </View>
      ) : null}
      <TradingStationFrame />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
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