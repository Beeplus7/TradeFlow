import { useCallback, useEffect, useState } from 'react';
import { Link } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  fetchNotifications,
  type MemberNotification,
} from '../../lib/os/notifications';
import { readMemberToken } from '../../lib/auth/memberDesk';
import { displayNotificationTitle } from '../../lib/os/stationNotice';
import { colors } from '../../theme/colors';

/** Top-of-OS strip: latest unread + mailbox bell. */
export function OsNotifyBar() {
  const [unread, setUnread] = useState(0);
  const [latest, setLatest] = useState<MemberNotification | null>(null);

  const load = useCallback(() => {
    if (!readMemberToken()) {
      setUnread(0);
      setLatest(null);
      return;
    }
    void fetchNotifications()
      .then((r) => {
        setUnread(r.unread || 0);
        const firstUnread = (r.items || []).find((n) => !n.read_at) || r.items?.[0] || null;
        setLatest(firstUnread);
      })
      .catch(() => {
        /* silent — bar is optional chrome */
      });
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 20000);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onFocus = () => load();
      window.addEventListener('focus', onFocus);
      return () => {
        clearInterval(id);
        window.removeEventListener('focus', onFocus);
      };
    }
    return () => clearInterval(id);
  }, [load]);

  if (!latest && unread === 0) {
    return (
      <View style={styles.bar}>
        <Text style={styles.quiet}>No new notifications</Text>
        <Link href={"/app/mailbox" as never} asChild>
          <Pressable>
            <Text style={styles.bell}>Mailbox</Text>
          </Pressable>
        </Link>
      </View>
    );
  }

  return (
    <View style={styles.bar}>
      <View style={styles.main}>
        {unread > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unread > 9 ? '9+' : String(unread)}</Text>
          </View>
        ) : null}
        <Text style={styles.cat}>{(latest?.category || 'system').toUpperCase()}</Text>
        <Text style={styles.title} numberOfLines={1}>
          {displayNotificationTitle(latest?.title)}
        </Text>
      </View>
      <Link href={"/app/mailbox" as never} asChild>
        <Pressable>
          <Text style={styles.bell}>Open mailbox →</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: 'rgba(212,175,55,0.12)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  badgeText: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 10,
    color: colors.navy,
    fontWeight: '800',
  },
  cat: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 9,
    letterSpacing: 1,
    color: colors.gold,
  },
  title: {
    flex: 1,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    color: colors.text,
  },
  quiet: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    color: colors.textMuted,
  },
  bell: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    color: colors.goldLight,
  },
});
