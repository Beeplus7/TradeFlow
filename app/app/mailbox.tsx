import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Link, Redirect, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { waitForMemberDeskToken } from '../../src/lib/auth/memberDesk';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type MemberNotification,
} from '../../src/lib/os/notifications';
import { OsNotifyBar } from '../../src/components/os/OsNotifyBar';
import { displayNotificationTitle } from '../../src/lib/os/stationNotice';
import { colors } from '../../src/theme/colors';

export default function MailboxScreen() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<MemberNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [boot, setBoot] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(async () => {
    await waitForMemberDeskToken();
    const r = await fetchNotifications();
    setItems(r.items || []);
    setUnread(r.unread || 0);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setBoot(true);
      reload()
        .catch((e) => alive && setErr(e instanceof Error ? e.message : 'Failed to load'))
        .finally(() => alive && setBoot(false));
      return () => {
        alive = false;
      };
    }, [reload]),
  );

  if (!loading && !user) return <Redirect href="/app/login" />;

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Mailbox', headerShown: false }} />
      <OsNotifyBar />
      <View style={styles.head}>
        <Text style={styles.kicker}>TRADEFLOW MAILBOX</Text>
        <Text style={styles.title}>Notifications</Text>
        <Text style={styles.sub}>
          Payments, trading, and journey activity · {unread} unread
        </Text>
        <View style={styles.headActions}>
          <Pressable
            onPress={() => {
              void markAllNotificationsRead().then(reload).catch(() => {});
            }}
            style={styles.chip}
          >
            <Text style={styles.chipText}>Mark all read</Text>
          </Pressable>
          <Link href="/app/trade-journey" asChild>
            <Pressable style={styles.chip}>
              <Text style={styles.chipText}>Trade Journey</Text>
            </Pressable>
          </Link>
        </View>
      </View>
      {boot ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />
      ) : err ? (
        <Text style={styles.err}>{err}</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {items.length === 0 ? (
            <Text style={styles.empty}>No messages yet — pack purchases and journey events land here.</Text>
          ) : (
            items.map((n) => (
              <Pressable
                key={n.id}
                style={[styles.card, !n.read_at && styles.cardUnread]}
                onPress={() => {
                  void markNotificationRead(n.id).then(reload).catch(() => {});
                  if (n.href) router.push(n.href as never);
                }}
              >
                <View style={styles.cardTop}>
                  <Text style={styles.cat}>{n.category.toUpperCase()}</Text>
                  {!n.read_at ? <Text style={styles.dot}>NEW</Text> : null}
                  {n.email_status === 'sent' ? (
                    <Text style={styles.mail}>EMAIL SENT</Text>
                  ) : null}
                </View>
                <Text style={styles.cardTitle}>{displayNotificationTitle(n.title)}</Text>
                {n.body ? <Text style={styles.cardBody}>{n.body}</Text> : null}
                <Text style={styles.when}>
                  {n.created_at ? new Date(n.created_at).toLocaleString() : ''}
                </Text>
              </Pressable>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  head: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  kicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 2,
    color: colors.gold,
  },
  title: {
    fontFamily: 'Montserrat_700Bold',
    fontSize: 28,
    color: colors.text,
    marginTop: 6,
  },
  sub: {
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
    marginTop: 6,
    fontSize: 13,
  },
  headActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipText: { fontFamily: 'Inter_600SemiBold', color: colors.goldLight, fontSize: 12 },
  list: { padding: 16, paddingBottom: 48, gap: 10 },
  empty: {
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 40,
  },
  err: { color: '#E8A0A0', padding: 20, fontFamily: 'Inter_600SemiBold' },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    backgroundColor: colors.navyDeep,
  },
  cardUnread: { borderColor: colors.gold },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cat: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    letterSpacing: 1,
    color: colors.gold,
  },
  dot: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    color: colors.navy,
    backgroundColor: colors.gold,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  mail: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 9,
    color: colors.textMuted,
    marginLeft: 'auto',
  },
  cardTitle: {
    fontFamily: 'Inter_600SemiBold',
    color: colors.text,
    fontSize: 15,
    marginTop: 8,
  },
  cardBody: {
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  when: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 10,
  },
});
