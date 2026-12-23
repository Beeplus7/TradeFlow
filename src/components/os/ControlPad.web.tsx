import { createElement, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useAuth } from '../../lib/auth/AuthProvider';
import { readMemberToken } from '../../lib/auth/memberDesk';
import { fetchNotifications } from '../../lib/os/notifications';
import { TradingStationFrame } from '../marketing/TradingStationFrame';
import { colors } from '../../theme/colors';

const STAGES = [
  'Ignition',
  'Market Scan',
  'Simulation',
  'Assessment',
  'TFC Holds',
  'Day 1',
  'Day 2',
  'Day 3',
  'Day 4',
  'Day 5',
  'Legacy / Cash-out',
];

const BOTS: { name: string; slug: string; icon: string }[] = [
  { name: 'Eyes Boat', slug: 'eyes-boat', icon: 'M12 22V8M5 12H2a10 10 0 0 0 20 0h-3' },
  { name: 'Elite Tracker', slug: 'journey', icon: 'M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M22 12h-4M6 12H2M12 2v4M12 18v4' },
  { name: 'Alpha Scanner', slug: 'execution', icon: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10' },
  { name: 'Simulator', slug: 'simulator', icon: 'M10 2v7.5M14 2v7.5M8.5 2h7M7 22h10M9 15.5 7 22M15 15.5 17 22M6 11h12v4a6 6 0 0 1-12 0z' },
  { name: 'Assessment', slug: 'uprm', icon: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9zM9 14l2 2 4-4' },
  { name: 'Journey Execution', slug: 'execution', icon: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5' },
  { name: 'Discipline Coach', slug: 'discipline', icon: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z' },
  { name: 'Guardian', slug: 'guardian', icon: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' },
];

type JourneySnap = {
  id: string;
  name: string;
  stage: number;
  stageLabel?: string;
  paused: boolean;
  pl: number;
  amount: number;
  target: number;
};

function showOnPath(path: string): boolean {
  if (path === '/dashboard-preview' || path === '/plug-play-dashboard') return true;
  if (path.startsWith('/app/login')) return false;
  return path === '/app' || path.startsWith('/app/');
}

function Icon({ d }: { d: string }) {
  return createElement(
    'svg',
    {
      width: 16,
      height: 16,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    createElement('path', { d }),
  );
}

function pingDesk() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('iframe').forEach((frame) => {
    frame.contentWindow?.postMessage({ type: 'tradeflow_pad_refresh' }, window.location.origin);
  });
}

async function authed(path: string, method: 'GET' | 'POST' = 'GET') {
  const token = readMemberToken();
  if (!token) throw new Error('signed_out');
  const res = await fetch(`${window.location.origin}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

export function ControlPad() {
  const path = usePathname() || '/';
  const router = useRouter();
  const { user, loading } = useAuth();
  const visible = !loading && Boolean(user) && showOnPath(path);
  const [journey, setJourney] = useState<JourneySnap | null>(null);
  const [tfc, setTfc] = useState(0);
  const [tfcHeld, setTfcHeld] = useState(0);
  const [killed, setKilled] = useState(false);
  const [unread, setUnread] = useState(0);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!readMemberToken()) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const selectedJourneyId =
        params.get('journey') || window.localStorage.getItem('tradeflow_selected_journey');
      const desk = await authed(
        selectedJourneyId
          ? `/api/uprm/desk?journey=${encodeURIComponent(selectedJourneyId)}`
          : '/api/uprm/desk',
      );
      const selected = desk?.analytical?.selected_journey ?? desk?.analytical?.journeys?.[0];
      if (selected) {
        setJourney({
          id: String(selected.id),
          name: String(selected.name || 'Journey'),
          stage: Number(selected.stage_index) || 0,
          stageLabel: String(selected.stage_label || ''),
          paused: Boolean(selected.paused),
          pl: Number(selected.paper_pl_gbp) || 0,
          amount: Number(selected.amount_gbp) || 0,
          target: Number(selected.target_return_gbp) || 0,
        });
      } else {
        setJourney(null);
        try {
          window.localStorage.removeItem('tradeflow_selected_journey');
        } catch {
          /* ignore */
        }
      }
      setTfc(Number(desk?.tfc?.available_tfc) || 0);
      setTfcHeld(Number(desk?.tfc?.held_tfc) || 0);
      const bots = Array.isArray(desk?.bots) ? desk.bots : [];
      setKilled(bots.some((b: { slug?: string; status?: string }) => b.slug === 'guardian' && b.status === 'holding'));
    } catch {
      /* desk stays on the last good snapshot */
    }
    try {
      const notes = await fetchNotifications();
      setUnread(notes.unread || 0);
    } catch {
      /* mailbox badge is optional */
    }
  }, []);

  useEffect(() => {
    if (!visible || typeof document === 'undefined') return;
    const style = document.createElement('style');
    style.id = 'tradeflow-control-pad-space';
    style.textContent = [
      'html,body,#root{height:100%;background:#08142a}',
      '#root{box-sizing:border-box;padding-bottom:88px}',
      '[data-pad-dock="1"]{overflow-x:auto !important;overflow-y:hidden !important;scrollbar-width:none !important;-ms-overflow-style:none;background:#08142a !important}',
      '[data-pad-dock="1"]::-webkit-scrollbar{display:none;width:0;height:0}',
      '[data-pad-rail="1"]{overflow:visible !important;background:transparent !important;scrollbar-width:none}',
    ].join('');
    document.head.appendChild(style);
    const mark = () => {
      document.querySelector('[data-testid="control-dock"]')?.setAttribute('data-pad-dock', '1');
      document.querySelector('[data-testid="control-rail"]')?.setAttribute('data-pad-rail', '1');
    };
    mark();
    const timer = window.setTimeout(mark, 0);
    return () => {
      window.clearTimeout(timer);
      style.remove();
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    void load();
    const id = window.setInterval(() => void load(), 15000);
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradeflow_open_launch_pad') setLaunchOpen(true);
      if (ev.data?.type === 'tradeflow_pad_refresh') void load();
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('message', onMessage);
    };
  }, [visible, load]);

  if (!visible) return null;

  const go = (href: string) => {
    router.push(href as never);
  };

  const stage = journey ? journey.stageLabel || STAGES[journey.stage] || 'Ignition' : 'UPRM';
  const pl = journey ? `${journey.pl >= 0 ? '+' : '−'}£${Math.abs(journey.pl).toFixed(2)}` : '—';
  const held = Boolean(journey?.paused) || killed;
  const status = killed ? 'Kill-switch on' : journey?.paused ? 'Paused' : 'Live';

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
      pingDesk();
      await load();
    } catch {
      /* keep the bar usable if one action fails */
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.dock} accessibilityRole="toolbar" testID="control-dock">
        <Pressable testID="control-journey" style={styles.journey} onPress={() => go('/dashboard-preview')} accessibilityLabel="Open UPRM home">
          <View style={[styles.dot, held ? styles.dotHeld : null]} />
          <View style={styles.journeyText}>
            <Text style={styles.journeyName} numberOfLines={1}>
              {journey ? `${journey.name} · ${stage}` : 'UPRM Home'}
            </Text>
            <Text style={styles.journeyMeta} numberOfLines={1} testID="control-amount-target">
              {journey ? `${status} · amount £${journey.amount.toFixed(2)} · target +£${journey.target.toFixed(2)} · paper ${pl}` : 'Open the desk'}
            </Text>
          </View>
        </Pressable>

        <View style={styles.scroll} testID="control-rail">
          {BOTS.map((bot, index) => {
            const active = killed ? bot.slug === 'guardian' : journey?.paused ? index < 2 : index < 6;
            return (
              <Pressable
                key={bot.name}
                testID={`control-bot-${bot.name.replace(/\s+/g, '-').toLowerCase()}`}
                accessibilityLabel={`Fire ${bot.name}`}
                onPress={() => void run(() => authed(`/api/bots/${bot.slug}/fire`, 'POST').then(() => undefined))}
                style={[styles.iconBtn, active ? styles.iconOn : null]}
              >
                <Icon d={bot.icon} />
              </Pressable>
            );
          })}
          <View style={styles.rule} />
          <PadLink label={`Messages, ${unread} unread`} active={path.startsWith('/app/mailbox')} onPress={() => go('/app/mailbox')} icon="M10.268 21a2 2 0 0 0 3.464 0M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" badge={unread} />
          <PadLink label="Help" active={path.startsWith('/app/support')} onPress={() => go('/app/support')} icon="M4.93 4.93a10 10 0 1 0 14.14 14.14A10 10 0 0 0 4.93 4.93M12 16v.01M12 8a2.5 2.5 0 0 1 1.5 4.5c-.5.4-1.5 1-1.5 2" />
          <PadLink label="Mailbox" active={path.startsWith('/app/mailbox')} onPress={() => go('/app/mailbox')} icon="M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
          <PadLink label="Account" active={path.startsWith('/app/account') || path.startsWith('/app/profile') || path.startsWith('/app/settings')} onPress={() => go('/app/account')} icon="M18 20a6 6 0 0 0-12 0M12 14a4 4 0 1 0 0-8 4 4 0 0 0 0 8" />
          <PadLink label="Admin" active={path.startsWith('/app/admin')} onPress={() => go('/app/admin')} icon="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zM9 12l2 2 4-4" />
          <PadLink label="Command Center" active={path.startsWith('/app/station')} onPress={() => go('/app/station')} icon="M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
          <PadLink label="Launch Pad" active={launchOpen} onPress={() => setLaunchOpen(true)} icon="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 21h8M12 17v4" />
        </View>

        <View style={styles.actions}>
          <Pressable testID="control-tfc" style={styles.tfc} onPress={() => go('/app/trade-journey')} accessibilityLabel="TFC balance">
            <Text style={styles.tfcText}>{Math.round(tfc)} avail · {Math.round(tfcHeld)} held · {Math.round(tfc + tfcHeld)} total</Text>
          </Pressable>
          <Pressable testID="control-fire" style={styles.fire} onPress={() => go('/app/trade-journey?ignite=1')} accessibilityLabel="Start new journey">
            <Text style={styles.fireMark}>FIRE</Text>
          </Pressable>
          <Pressable
            testID="control-pause"
            style={[styles.pause, busy && styles.busy]}
            disabled={busy}
            accessibilityLabel={journey?.paused ? 'Resume journey' : 'Pause journey'}
            accessibilityState={{ disabled: busy }}
            onPress={() => {
              if (busy) return;
              if (!journey) {
                go('/dashboard-preview');
                return;
              }
              const next = journey.paused ? 'resume' : 'pause';
              const ask = journey.paused
                ? 'Resume this journey?'
                : 'Pause this journey? New ticks stop until you resume.';
              if (typeof window !== 'undefined' && !window.confirm(ask)) return;
              void run(() => authed(`/api/captain/journeys/${journey.id}/${next}`, 'POST').then(() => undefined));
            }}
          >
            <Text style={styles.actionText}>{journey?.paused ? 'Resume' : 'Pause'}</Text>
          </Pressable>
          <Pressable
            testID="control-kill"
            style={[styles.kill, busy && styles.busy]}
            disabled={busy}
            accessibilityLabel="Kill-switch"
            accessibilityState={{ disabled: busy }}
            onPress={() => {
              if (busy) return;
              if (typeof window !== 'undefined' && !window.confirm('Engage Kill-Switch? The fleet pauses. Paper positions stay open.')) return;
              void run(() => authed('/api/station/kill-switch', 'POST').then(() => undefined));
            }}
          >
            <Text style={styles.killText}>Kill-Switch</Text>
          </Pressable>
        </View>
      </View>

      {launchOpen ? (
        <View style={styles.launch}>
          <View style={styles.launchBar}>
            <Text style={styles.launchTitle}>LAUNCH PAD · BOT COMMAND</Text>
            <Pressable onPress={() => setLaunchOpen(false)} accessibilityLabel="Close launch pad" style={styles.close}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          <TradingStationFrame />
        </View>
      ) : null}
    </>
  );
}

function PadLink({
  label,
  icon,
  onPress,
  active,
  badge,
}: {
  label: string;
  icon: string;
  onPress: () => void;
  active?: boolean;
  badge?: number;
}) {
  return (
    <Pressable accessibilityLabel={label} onPress={onPress} style={[styles.iconBtn, active ? styles.iconOn : null]}>
      <Icon d={icon} />
      {typeof badge === 'number' ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : String(badge)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'fixed' as unknown as 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 80,
    height: 72,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.55)',
    backgroundColor: 'rgba(8,20,42,0.98)',
    overflow: 'hidden',
  },
  journey: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 240,
    minWidth: 148,
    flexShrink: 0,
    paddingRight: 10,
    borderRightWidth: 1,
    borderRightColor: 'rgba(255,255,255,0.12)',
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.gold },
  dotHeld: { backgroundColor: '#F5A524' },
  journeyText: { flex: 1, minWidth: 0 },
  journeyName: { color: colors.white, fontFamily: 'Montserrat_700Bold', fontSize: 13 },
  journeyMeta: { color: colors.textMuted, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  scroll: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 6,
    height: 44,
    backgroundColor: 'transparent',
  },
  busy: { opacity: 0.45 },
  rule: { width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.15)', marginHorizontal: 4 },
  iconBtn: {
    width: 36,
    height: 36,
    flexShrink: 0,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    color: colors.goldLight,
  },
  iconOn: { borderColor: 'rgba(212,175,55,0.7)', backgroundColor: 'rgba(212,175,55,0.15)' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: '#fff', fontSize: 9, fontFamily: 'Inter_600SemiBold' },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 6,
    paddingLeft: 10,
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(255,255,255,0.12)',
  },
  tfc: {
    height: 40,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tfcText: { color: colors.white, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  fire: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
    borderWidth: 2,
    borderColor: colors.goldLight,
  },
  fireMark: { color: '#14100A', fontFamily: 'Montserrat_800ExtraBold', fontSize: 9, letterSpacing: 0.4 },
  pause: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: colors.white, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  kill: {
    height: 40,
    borderRadius: 10,
    backgroundColor: '#8E1F1F',
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  killText: { color: '#fff', fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  launch: {
    position: 'fixed' as unknown as 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 92,
    zIndex: 70,
    backgroundColor: colors.navy,
  },
  launchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.navyDeep,
  },
  launchTitle: { color: colors.gold, fontFamily: 'JetBrainsMono_400Regular', fontSize: 11, letterSpacing: 1.2 },
  close: { borderWidth: 1, borderColor: colors.gold, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  closeText: { color: colors.gold, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
});
