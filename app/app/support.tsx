import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Link, Redirect, Stack, useFocusEffect } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { waitForMemberDeskToken, readMemberToken } from '../../src/lib/auth/memberDesk';
import { env } from '../../src/config/env';
import { colors } from '../../src/theme/colors';

type TicketRow = {
  id: string;
  subject: string;
  status: string;
  category: string;
  user_visible_reply?: string | null;
  created_at: string;
};

async function api(path: string, init?: RequestInit) {
  const token = readMemberToken();
  if (!token) throw new Error('Sign in required');
  const base = env.apiBaseUrl.replace(/\/$/, '') || (typeof window !== 'undefined' ? window.location.origin : '');
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

/** Member help desk — create tickets; status updates appear here + mailbox. */
export default function SupportScreen() {
  const { user, loading } = useAuth();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState('top_up');
  const [items, setItems] = useState<TicketRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [voucher, setVoucher] = useState('');
  const [voucherBusy, setVoucherBusy] = useState(false);

  const reload = useCallback(async () => {
    await waitForMemberDeskToken();
    const r = await api('/api/support/tickets');
    setItems(r.tickets || []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      reload().catch((e) => alive && setErr(e instanceof Error ? e.message : 'Failed'));
      return () => {
        alive = false;
      };
    }, [reload]),
  );

  if (!loading && !user) return <Redirect href="/app/login" />;

  const submit = async () => {
    if (!subject.trim() || !message.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await api('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          subject: subject.trim(),
          message: message.trim(),
          category,
          priority: category === 'top_up' ? 'high' : 'normal',
        }),
      });
      setSubject('');
      setMessage('');
      setNote('Ticket opened — admin will see diagnostics on your wallet and purchases.');
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create ticket');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.pad}>
      <Stack.Screen options={{ title: 'Help & support', headerShown: false }} />
      <Text style={styles.kicker}>TRADEFLOW HELP</Text>
      <Text style={styles.title}>Support</Text>
      <Text style={styles.sub}>
        Top-up issues, journey hangs, wallet questions — we diagnose from live data.
      </Text>

      <Text style={styles.label}>Category</Text>
      <View style={styles.chips}>
        {[
          ['top_up', 'Top-up'],
          ['trading_hang', 'Journey hang'],
          ['wallet', 'Wallet'],
          ['bot_tier', 'Bot / Tier'],
          ['payment', 'Payment'],
          ['general', 'General'],
        ].map(([id, label]) => (
          <Pressable
            key={id}
            style={[styles.chip, category === id && styles.chipOn]}
            onPress={() => setCategory(id)}
          >
            <Text style={[styles.chipText, category === id && styles.chipTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>Subject</Text>
      <TextInput
        style={styles.input}
        value={subject}
        onChangeText={setSubject}
        placeholder="e.g. Top-up paid but balance still 0"
        placeholderTextColor={colors.textMuted}
      />
      <Text style={styles.label}>Message</Text>
      <TextInput
        style={[styles.input, styles.area]}
        value={message}
        onChangeText={setMessage}
        placeholder="What happened, and when?"
        placeholderTextColor={colors.textMuted}
        multiline
      />
      <Pressable
        style={[styles.btn, busy && styles.btnOff]}
        disabled={busy}
        onPress={() => void submit()}
      >
        {busy ? (
          <ActivityIndicator color={colors.navy} />
        ) : (
          <Text style={styles.btnText}>Open ticket →</Text>
        )}
      </Pressable>
      {note ? <Text style={styles.ok}>{note}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}

      <Text style={[styles.kicker, { marginTop: 28 }]}>REDEEM VOUCHER</Text>
      <Text style={styles.sub}>Bonus TFC is non-withdrawable service credit. One redeem per code per account.</Text>
      <TextInput
        style={styles.input}
        value={voucher}
        onChangeText={setVoucher}
        autoCapitalize="characters"
        placeholder="Voucher code"
        placeholderTextColor={colors.textMuted}
      />
      <Pressable
        style={[styles.btn, voucherBusy && styles.btnOff]}
        disabled={voucherBusy}
        onPress={() => {
          void (async () => {
            if (!voucher.trim()) return;
            setVoucherBusy(true);
            setErr(null);
            try {
              const r = await api('/api/vouchers/redeem', {
                method: 'POST',
                body: JSON.stringify({ code: voucher.trim() }),
              });
              setNote(`Voucher credited · ${Number(r.amount_tfc || 0).toLocaleString()} TFC`);
              setVoucher('');
            } catch (e) {
              setErr(e instanceof Error ? e.message : 'Could not redeem voucher');
            } finally {
              setVoucherBusy(false);
            }
          })();
        }}
      >
        {voucherBusy ? (
          <ActivityIndicator color={colors.navy} />
        ) : (
          <Text style={styles.btnText}>Redeem voucher →</Text>
        )}
      </Pressable>

      <Text style={[styles.kicker, { marginTop: 28 }]}>YOUR TICKETS</Text>
      {items.length === 0 ? (
        <Text style={styles.sub}>No tickets yet.</Text>
      ) : (
        items.map((t) => (
          <View key={t.id} style={styles.card}>
            <Text style={styles.cardTitle}>{t.subject}</Text>
            <Text style={styles.cardMeta}>
              {t.status} · {t.category}
            </Text>
            {t.user_visible_reply ? (
              <Text style={styles.reply}>{t.user_visible_reply}</Text>
            ) : null}
          </View>
        ))
      )}

      <Link href={"/app/mailbox" as never} asChild>
        <Pressable style={styles.linkBtn}>
          <Text style={styles.linkText}>Open mailbox</Text>
        </Pressable>
      </Link>
      <Link href="/app/trade-journey" asChild>
        <Pressable style={styles.linkBtn}>
          <Text style={styles.linkText}>Trade Journey</Text>
        </Pressable>
      </Link>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  pad: { padding: 20, paddingBottom: 48, maxWidth: 560, width: '100%', alignSelf: 'center' },
  kicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 2,
    color: colors.gold,
  },
  title: {
    marginTop: 8,
    fontFamily: 'Montserrat_700Bold',
    fontSize: 28,
    color: colors.text,
  },
  sub: {
    marginTop: 8,
    fontFamily: 'Inter_400Regular',
    color: colors.textMuted,
    lineHeight: 22,
  },
  label: {
    marginTop: 16,
    marginBottom: 6,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    color: colors.goldLight,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.textMuted },
  chipTextOn: { color: colors.navy },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    color: colors.text,
    fontFamily: 'Inter_400Regular',
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  area: { minHeight: 100, textAlignVertical: 'top' },
  btn: {
    marginTop: 16,
    backgroundColor: colors.gold,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnOff: { opacity: 0.5 },
  btnText: { fontFamily: 'Montserrat_700Bold', color: colors.navy },
  ok: { marginTop: 10, fontFamily: 'Inter_400Regular', color: '#2ED573' },
  err: { marginTop: 10, fontFamily: 'Inter_600SemiBold', color: '#E8A0A0' },
  card: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 14,
  },
  cardTitle: { fontFamily: 'Inter_600SemiBold', color: colors.text },
  cardMeta: { marginTop: 4, fontFamily: 'JetBrainsMono_400Regular', fontSize: 11, color: colors.gold },
  reply: { marginTop: 8, fontFamily: 'Inter_400Regular', color: colors.textMuted, lineHeight: 20 },
  linkBtn: { marginTop: 12, alignItems: 'center', paddingVertical: 10 },
  linkText: { fontFamily: 'Inter_600SemiBold', color: colors.goldLight },
});
