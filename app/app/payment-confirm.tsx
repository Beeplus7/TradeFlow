import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Link, Redirect, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../src/lib/auth/AuthProvider';
import { waitForMemberDeskToken } from '../../src/lib/auth/memberDesk';
import { fetchCheckoutSessionStatus } from '../../src/lib/os/notifications';
import { OsNotifyBar } from '../../src/components/os/OsNotifyBar';
import { colors } from '../../src/theme/colors';

type StatusPayload = {
  ok?: boolean;
  verdict?: string;
  mode?: string;
  payment_status?: string;
  status?: string;
  pack_gbp?: number | null;
  tfc_amount?: number | null;
  tier?: string | null;
  purchase_status?: string | null;
  wallet?: { available: number; held: number; tier: string | null } | null;
  rate?: string;
  error?: string;
};

export default function PaymentConfirmScreen() {
  const { user, loading } = useAuth();
  const params = useLocalSearchParams<{ session_id?: string; cancelled?: string }>();
  const sessionId = typeof params.session_id === 'string' ? params.session_id : '';
  const cancelled = params.cancelled === '1';
  const [boot, setBoot] = useState(true);
  const [data, setData] = useState<StatusPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        if (cancelled) {
          setBoot(false);
          return;
        }
        if (!sessionId) {
          setErr('Missing session_id — open this page from Stripe success redirect.');
          setBoot(false);
          return;
        }
        await waitForMemberDeskToken();
        try {
          // Webhook may lag a few seconds after redirect
          let last: StatusPayload | null = null;
          for (let i = 0; i < 6; i += 1) {
            last = (await fetchCheckoutSessionStatus(sessionId)) as StatusPayload;
            if (last.verdict === 'paid' && (last.wallet?.available ?? 0) > 0) break;
            if (last.verdict === 'paid' && last.purchase_status === 'paid') break;
            await new Promise((r) => setTimeout(r, 1200));
          }
          if (alive) setData(last);
        } catch (e) {
          if (alive) setErr(e instanceof Error ? e.message : 'Could not verify payment');
        } finally {
          if (alive) setBoot(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [sessionId, cancelled]),
  );

  if (!loading && !user) return <Redirect href="/app/login" />;

  const paid = data?.verdict === 'paid';
  const headline = cancelled
    ? 'Checkout cancelled'
    : boot
      ? 'Confirming payment…'
      : paid
        ? 'Payment confirmed'
        : data?.verdict === 'open'
          ? 'Checkout still open'
          : data?.verdict === 'expired'
            ? 'Checkout expired'
            : err
              ? 'Could not confirm'
              : 'Payment status';

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Payment confirmation', headerShown: false }} />
      <OsNotifyBar />
      <View style={styles.card}>
        <Text style={styles.kicker}>TRADEFLOW · STRIPE {data?.mode?.toUpperCase() || 'TEST'}</Text>
        <Text style={styles.title}>{headline}</Text>
        {boot ? (
          <ActivityIndicator color={colors.gold} style={{ marginTop: 24 }} />
        ) : cancelled ? (
          <Text style={styles.body}>No charge was made. You can buy a TFC pack any time from Trade Journey.</Text>
        ) : err ? (
          <Text style={styles.warn}>{err}</Text>
        ) : (
          <>
            <Text style={styles.body}>
              {paid
                ? 'Your pack purchase cleared. TFC is in your wallet and a mailbox entry was created.'
                : `Stripe status: ${data?.status || '—'} · payment: ${data?.payment_status || '—'}`}
            </Text>
            <View style={styles.grid}>
              <Row label="Pack" value={data?.pack_gbp != null ? `£${data.pack_gbp}` : '—'} />
              <Row
                label="TFC credited"
                value={
                  data?.tfc_amount != null ? Number(data.tfc_amount).toLocaleString() : '—'
                }
              />
              <Row label="Tier" value={data?.tier || '—'} />
              <Row
                label="Wallet available"
                value={
                  data?.wallet
                    ? `${Number(data.wallet.available).toLocaleString()} TFC`
                    : '—'
                }
              />
              <Row label="Rate" value={data?.rate || '£1 = 100 TFC'} />
              <Row label="Purchase row" value={data?.purchase_status || '—'} />
            </View>
          </>
        )}
        <View style={styles.actions}>
          <Link href={"/app/mailbox" as never} asChild>
            <Pressable style={styles.btnGhost}>
              <Text style={styles.btnGhostText}>Open mailbox</Text>
            </Pressable>
          </Link>
          <Link href="/app/trade-journey" asChild>
            <Pressable style={styles.btnGold}>
              <Text style={styles.btnGoldText}>Continue to Trade Journey</Text>
            </Pressable>
          </Link>
          <Link href="/dashboard-preview" asChild>
            <Pressable style={styles.btnGhost}>
              <Text style={styles.btnGhostText}>UPRM Home</Text>
            </Pressable>
          </Link>
        </View>
      </View>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  card: { padding: 24, maxWidth: 560, width: '100%', alignSelf: 'center' },
  kicker: {
    fontFamily: 'JetBrainsMono_400Regular',
    fontSize: 11,
    letterSpacing: 2,
    color: colors.gold,
    marginTop: 16,
  },
  title: {
    fontFamily: 'Montserrat_700Bold',
    fontSize: 28,
    color: colors.text,
    marginTop: 8,
  },
  body: {
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    color: colors.textMuted,
    marginTop: 12,
    lineHeight: 22,
  },
  warn: {
    fontFamily: 'Inter_600SemiBold',
    color: '#E8A0A0',
    marginTop: 12,
  },
  grid: {
    marginTop: 20,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowLabel: { fontFamily: 'Inter_400Regular', color: colors.textMuted, fontSize: 13 },
  rowValue: { fontFamily: 'Inter_600SemiBold', color: colors.goldLight, fontSize: 13 },
  actions: { marginTop: 28, gap: 10 },
  btnGold: {
    backgroundColor: colors.gold,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  btnGoldText: { fontFamily: 'Montserrat_700Bold', color: colors.navy, fontSize: 14 },
  btnGhost: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnGhostText: { fontFamily: 'Inter_600SemiBold', color: colors.goldLight, fontSize: 13 },
});
