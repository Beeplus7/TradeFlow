import React, { useEffect, useMemo, useState } from 'react';
import { Flame, HeartPulse, LayoutGrid, Shield, Sparkles, Wallet, Zap } from 'lucide-react';
import { ProductionSpine } from './ProductionSpine';
import {
  fireBotApi,
  killSwitchApi,
  useUpRmDesk,
} from './useUpRmDesk';

type Module = {
  href: string;
  title: string;
  subtitle: string;
  status: 'LIVE' | 'READY' | 'NEXT' | 'LOCKED';
};

const CORE_MODULES: Omit<Module, 'status'>[] = [
  { href: '/app/trade-journey', title: 'Trade Journey', subtitle: 'FIRE · Captain' },
  { href: '/app/onboarding', title: 'Onboarding', subtitle: 'Risk + keys' },
  { href: '/app/assessment', title: 'Assessment', subtitle: '68% GO' },
  { href: '/app/finance', title: 'Finance', subtitle: '£50 dish' },
  { href: '/app/journey', title: 'Journey', subtitle: 'Mon–Fri Heart' },
  { href: '/app/simulator', title: 'Simulator', subtitle: '£5 fake' },
  { href: '/app/execute', title: 'Execute', subtitle: '£7/day cap' },
  { href: '/app/station', title: 'Station', subtitle: 'Floater + bots' },
  { href: '/app/guardian', title: 'Guardian', subtitle: '8 / 15 / 25' },
  { href: '/app/legacy', title: 'Legacy', subtitle: '40/30/20/10' },
  { href: '/app/uprm', title: 'UPRM', subtitle: 'Journey memory' },
];

const FLOW_DAYS = [
  { key: 'mon', label: 'MON', title: 'Assessment GO' },
  { key: 'tue', label: 'TUE', title: 'EliteFlow' },
  { key: 'wed', label: 'WED', title: 'Simulator £5' },
  { key: 'thu', label: 'THU', title: 'Execute' },
  { key: 'fri', label: 'FRI', title: 'Legacy split' },
];

function welcomeName(email: string, display?: string | null) {
  if (display?.trim()) return display.trim().split(/\s+/)[0];
  const local = email.split('@')[0] ?? 'Trader';
  return local.charAt(0).toUpperCase() + local.slice(1);
}

function initials(name: string, fromProfile?: string | null) {
  if (fromProfile?.trim()) return fromProfile.trim().slice(0, 2).toUpperCase();
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function dayUiStatus(
  days: { day: string; status: string }[] | undefined,
  key: string,
): 'done' | 'open' | 'lock' {
  const row = days?.find((d) => d.day === key);
  if (!row) return 'lock';
  if (row.status === 'complete') return 'done';
  if (row.status === 'current') return 'open';
  return 'lock';
}

function companionLine(onboarding: boolean) {
  if (!onboarding) {
    return 'UPRM is ready. Finish onboarding so risk rails and your £50 dish lock in.';
  }
  return 'Your desk is live. Assessment → Heart → Execute. UPRM remembers the journey, not just this session.';
}

function statusTone(s: Module['status']) {
  if (s === 'LIVE' || s === 'NEXT') return 'text-[#D4AF37]';
  if (s === 'READY') return 'text-[#22C55E]';
  return 'text-[#EF4444]';
}

async function apiGet<T>(path: string, token: string | null): Promise<T | null> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const r = await fetch(path, { headers, credentials: 'same-origin' });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const [botsOk, setBotsOk] = useState(false);
  const [paperMode, setPaperMode] = useState(true);
  const [stationLive, setStationLive] = useState(false);
  const [fireBusy, setFireBusy] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const { desk, loading: deskLoading, error: deskError, retry } = useUpRmDesk(token, origin);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'tradflow_member_auth' && ev.data.token) {
        setToken(String(ev.data.token));
      }
    };
    window.addEventListener('message', onMsg);
    window.parent?.postMessage({ type: 'tradflow_dashboard_ready' }, '*');
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    if (!token) return;
    (async () => {
      const sess = await apiGet<{ ok: boolean; email?: string }>(
        `${origin}/api/member/session`,
        token,
      );
      if (sess?.email) setEmail(sess.email);
      const prof = await apiGet<{
        ok: boolean;
        profile?: { display_name?: string; onboarding_complete?: boolean };
      }>(`${origin}/api/member/profile`, token);
      if (prof?.profile) {
        setDisplayName(prof.profile.display_name ?? null);
        setOnboarding(Boolean(prof.profile.onboarding_complete));
      }
      if (desk?.profile) {
        setDisplayName(desk.profile.display_name ?? displayName);
        setOnboarding(Boolean(desk.profile.onboarding_complete));
      }
      const bots = await apiGet<{
        ok: boolean;
        paper_mode?: boolean;
        station?: { live?: boolean };
      }>(`${origin}/api/bots/status`, token);
      if (bots?.ok) {
        setBotsOk(true);
        setPaperMode(Boolean(bots.paper_mode ?? true));
        setStationLive(Boolean(bots.station?.live));
      }
    })();
  }, [token, origin, desk?.profile]);

  const chainDone = desk?.journey?.chainDone ?? 0;
  const journeyDays = desk?.journey?.days;
  const name = welcomeName(
    email ?? 'trader@tradflow.online',
    desk?.profile?.display_name ?? displayName,
  );
  const avatarLetters = initials(name, desk?.profile?.avatar_initials);
  const modules: Module[] = useMemo(() => {
    return CORE_MODULES.map((m) => {
      let status: Module['status'] = 'READY';
      if (!onboarding && m.href !== '/app/onboarding') status = 'LOCKED';
      else if (!onboarding && m.href === '/app/onboarding') status = 'NEXT';
      else if (m.href === '/app/trade-journey' || m.href === '/app/uprm' || m.href === '/app/guardian') status = 'LIVE';
      else if (m.href === '/app/assessment') status = onboarding ? 'NEXT' : 'LOCKED';
      return { ...m, status };
    });
  }, [onboarding]);

  const notifications =
    desk?.timeline?.length
      ? desk.timeline.slice(0, 5).map((t) => t.message || t.event_type)
      : desk?.welcome?.map((w) => w.message).filter(Boolean) ?? [
          onboarding
            ? 'Onboarding complete — Assessment unlocks the Mon–Fri Heart'
            : 'Finish onboarding to unlock Assessment GO',
        ];

  const capUsed = Number(desk?.finance?.cap?.cap_used_gbp ?? 0);
  const capMax = Number(desk?.finance?.dish?.daily_cap_gbp ?? 7);
  const assess = desk?.assessment;
  const health = [
    {
      label: 'FlowChain',
      value: `${chainDone}/5`,
      sub: 'Must-complete',
      pct: (chainDone / 5) * 100,
    },
    {
      label: 'Assessment GO',
      value: assess ? `${assess.score_pct}%` : '—',
      sub: assess
        ? assess.decision === 'go'
          ? 'GO from DB'
          : `NO-GO · need ${assess.threshold_pct}%`
        : 'Run ≥68%',
      pct: assess ? Number(assess.score_pct) : 0,
    },
    {
      label: '£7 day cap',
      value: `£${capUsed.toFixed(2)}/£${capMax.toFixed(0)}`,
      sub: capUsed >= capMax ? 'LOCKED' : 'Room left · PAPER',
      pct: Math.min(100, Math.round((capUsed / capMax) * 100)),
    },
    {
      label: 'Guardian',
      value: desk?.guardian?.settings?.armed ? 'OK' : 'HOLD',
      sub: `${desk?.guardian?.settings?.threshold_pct ?? 15}% · £${desk?.guardian?.settings?.safety_vault_gbp ?? 10} vault`,
      pct: desk?.guardian?.settings?.armed ? 35 : 90,
    },
  ];

  const dish = desk?.finance?.dish;
  const dishLines = dish
    ? [
        `£${Number(dish.total_gbp).toFixed(0)} dish total from DB`,
        `£${Number(dish.simulator_gbp).toFixed(0)} SIMULATOR · discipline`,
        `£${Number(dish.live_gbp).toFixed(0)} live · £${Number(dish.daily_cap_gbp).toFixed(0)}/day cap`,
        `£${Number(dish.safety_gbp).toFixed(0)} safety · Guardian vault`,
        `£${capUsed.toFixed(2)} of £${capMax.toFixed(0)} cap used today`,
      ]
    : ['Finance dish loads from Supabase finance_dishes'];

  const legacy = desk?.legacy;

  const navigate = (href: string) => {
    window.top!.location.href = href;
  };

  return (
    <div
      className="min-h-screen w-full overflow-x-clip bg-[#0A1931] text-[#F8F6E8]"
      style={{ paddingTop: 'var(--safe-area-inset-top, 0px)' }}
    >
      <header className="sticky top-0 z-40 border-b border-[#1E376B] bg-[#071426]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#D4AF37] text-lg font-black tracking-tighter text-[#0A1931]">
              TF
            </div>
            <div>
              <div className="text-[13px] font-black tracking-[0.14em]">TRADEFLOW OS</div>
              <div className="text-[11px] font-bold text-[#6B7BA0]">
                UPRM Home · Production desk · Navy vault · Gold key
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/app/station')}
              className="rounded-full border border-[#22D3EE]/50 px-3 py-1.5 text-[11px] font-black tracking-wide text-[#22D3EE]"
            >
              Command Center
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/settings')}
              className="rounded-full border border-[#D4AF37]/40 px-3 py-1.5 text-[11px] font-black tracking-wide text-[#D4AF37]"
            >
              Settings
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-8 px-4 py-8 md:px-8">
        {deskLoading && token ? (
          <p className="text-center text-sm font-bold text-[#6B7BA0]">Loading desk from Supabase…</p>
        ) : null}
        {deskError ? (
          <div className="rounded-xl border border-[#EF4444]/40 bg-[#1a0a0a] p-4 text-center">
            <p className="text-sm font-bold text-[#EF4444]">Desk error: {deskError}</p>
            <button
              type="button"
              onClick={() => retry()}
              className="mt-2 text-[12px] font-black text-[#D4AF37]"
            >
              Retry
            </button>
          </div>
        ) : null}

        <section className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex-1">
            <p className="mono text-[11px] font-semibold tracking-[0.2em] text-[#D4AF37]">
              UPRM HOME · WELCOME BACK
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight md:text-4xl">
              Welcome back,{' '}
              <span className="bg-gradient-to-r from-[#F2D67C] to-[#D4AF37] bg-clip-text text-transparent">
                {name}
              </span>
            </h1>
            {email ? (
              <p className="mt-2 text-[12px] font-bold text-[#6B7BA0]">{email}</p>
            ) : (
              <p className="mt-2 text-[12px] font-bold text-[#6B7BA0]">
                Sign in via /app/login — parent frame passes member session when embedded
              </p>
            )}
            {desk?.captain?.current_stage ? (
              <p className="mt-3 text-sm font-bold text-[#D4AF37]">
                Captain journey:{' '}
                <span
                  className={
                    desk.captain.status === 'paused'
                      ? 'text-[#6B7BA0]'
                      : 'stage-blink inline-block rounded px-2 py-0.5 bg-[#D4AF37]/15'
                  }
                >
                  {String(desk.captain.current_stage).replace(/_/g, ' ')}
                </span>
                {desk.captain.status === 'paused' ? ' · paused' : ''}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
            <button
              type="button"
              onClick={() => navigate('/app/trade-journey')}
              className="flex min-w-[200px] flex-1 items-center gap-3 rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-br from-[#0E1D3D] to-[#0A1931] px-4 py-4 text-left shadow-lg shadow-black/20 transition hover:border-[#D4AF37]"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#D4AF37] text-[#0A1931]">
                <Flame size={22} strokeWidth={2.4} />
              </span>
              <span>
                <span className="block text-[11px] font-black tracking-widest text-[#D4AF37]">TRADE JOURNEY</span>
                <span className="block text-sm font-bold text-[#F8F6E8]">FIRE Ignition · Captain bot</span>
              </span>
            </button>
            <div className="flex min-w-[200px] flex-1 items-center gap-3 rounded-2xl border border-[#D4AF37]/30 bg-[#0E1D3D] px-4 py-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#D4AF37] text-sm font-black text-[#0A1931]">
                {avatarLetters}
              </div>
              <div>
                <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">UPRM AVATAR</p>
                <p className="text-sm font-bold">Flow as One · Mon→Fri Heart</p>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <button
            type="button"
            onClick={() => navigate('/app/trade-journey')}
            className="rounded-2xl border border-[#1E376B] bg-[#0C1A33] p-5 text-left md:p-6"
          >
            <p className="text-[11px] font-black tracking-[0.18em] text-[#D4AF37]">CAPTAIN IGNITION</p>
            <p className="mt-2 text-sm font-bold text-[#E8E4D6]">
              {desk?.captain?.id
                ? desk.captain.status === 'paused'
                  ? 'Journey paused — Continue restores the same stage.'
                  : 'Captain is active — open Trade Journey to sync timeline.'
                : 'No active journey — press FIRE on Trade Journey to start.'}
            </p>
            <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#D4AF37] px-4 py-2 text-[11px] font-black text-[#0A1931]">
              <Flame size={14} /> {desk?.captain?.status === 'paused' ? 'CONTINUE JOURNEY' : 'OPEN TRADE JOURNEY'}
            </span>
          </button>
          <div className="rounded-2xl border border-[#1E376B] bg-[#0C1A33] p-5 md:p-6">
            <p className="flex items-center gap-2 text-[11px] font-black tracking-[0.18em] text-[#D4AF37]">
              <Wallet size={16} /> TFC WALLET
            </p>
            <p className="mt-3 text-4xl font-black">
              {desk?.tfc?.schema_pending ? '—' : Number(desk?.tfc?.available_tfc ?? 0)}{' '}
              <span className="text-xl text-[#D4AF37]">TFC</span>
            </p>
            <p className="mt-1 text-xs font-bold text-[#6B7BA0]">
              {desk?.tfc?.held_tfc ? `${desk.tfc.held_tfc} held · ` : ''}
              1 TFC = £1 · services & gates only
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/trade-journey')}
              className="mt-4 text-[12px] font-black text-[#D4AF37]"
            >
              Buy pack / manage wallet →
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-[#1E376B] bg-[#0C1A33] p-5 md:p-6">
          <div className="flex gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#D4AF37]">
              <HeartPulse size={22} />
            </div>
            <div>
              <p className="text-[11px] font-black tracking-[0.18em] text-[#D4AF37]">
                COMPANION · JOURNEY NOT SESSION
              </p>
              <p className="mt-2 text-[15px] font-bold leading-relaxed text-[#E8E4D6]">
                {companionLine(onboarding)}
              </p>
            </div>
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <div className="rounded-2xl border border-[#1E376B] bg-[#08162E] p-5">
            <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">
              UPRM TIMELINE NOTIFICATIONS
            </p>
            <ul className="mt-4 space-y-2 text-[13px] font-bold text-[#C5D0E5]">
              {notifications.map((line) => (
                <li key={line} className="flex gap-2">
                  <span className="text-[#D4AF37]">•</span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {health.map((h) => (
              <div
                key={h.label}
                className="rounded-2xl border border-[#1E376B] bg-[#08162E] p-3 text-center"
              >
                <p className="text-[10px] font-black tracking-wide text-[#6B7BA0]">{h.label}</p>
                <p className="mt-1 text-lg font-black">{h.value}</p>
                <p className="text-[10px] font-bold text-[#6B7BA0]">{h.sub}</p>
                <div className="mx-auto mt-2 h-1.5 w-full max-w-[88px] overflow-hidden rounded-full bg-[#162E54]">
                  <div
                    className="h-full rounded-full bg-[#D4AF37]"
                    style={{ width: `${h.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-[13px] font-black tracking-[0.16em]">
              <LayoutGrid size={16} className="text-[#D4AF37]" />
              OS MODULES · UPRM NAV
            </h2>
            <button
              type="button"
              onClick={() => navigate('/app')}
              className="text-[11px] font-black text-[#D4AF37]"
            >
              Live wiring desk →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {modules.map((m) => (
              <button
                key={m.href}
                type="button"
                disabled={m.status === 'LOCKED'}
                onClick={() => navigate(m.href)}
                className={`rounded-2xl border p-4 text-left transition ${
                  m.status === 'LOCKED'
                    ? 'cursor-not-allowed border-[#1E376B]/60 bg-[#060F1E] opacity-60'
                    : m.status === 'NEXT'
                      ? 'border-[#D4AF37] bg-[#0E1D3D] shadow-[0_0_0_1px_rgba(212,175,55,.25)]'
                      : 'border-[#1E376B] bg-[#0A1830] hover:border-[#D4AF37]/50'
                }`}
              >
                <span className={`text-[10px] font-black tracking-widest ${statusTone(m.status)}`}>
                  {m.status}
                </span>
                <p className="mt-2 text-[14px] font-black">{m.title}</p>
                <p className="mt-1 text-[11px] font-bold text-[#6B7BA0]">{m.subtitle}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#1E376B] bg-[#0A1830] p-5">
            <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">
              FLOWCHAIN · MON–FRI THE HEART
            </p>
            <FlowDaysGrid days={journeyDays} onSelect={navigate} />
          </div>
          <div className="space-y-4">
            <DeskCard
              kicker="£50 DISH"
              icon={<Sparkles size={18} className="text-[#D4AF37]" />}
              lines={dishLines}
              action={{ label: 'Open Finance →', href: '/app/finance' }}
              onNav={navigate}
            />
            <DeskCard
              kicker="LIVE CONSOLE · GATE 5"
              icon={<Zap size={18} className="text-[#22D3EE]" />}
              lines={[
                '→ £4.20 / £7 today',
                '✓ GO · Risk · Wed proof · Guardian · Cap',
                'Guardian PROTECTED · 10s check',
              ]}
              action={{ label: 'Open Execute →', href: '/app/execute' }}
              onNav={navigate}
            />
            <DeskCard
              kicker="GUARDIAN · LEGACY"
              icon={<Shield size={18} className="text-[#22C55E]" />}
              lines={[
                `Threshold ${desk?.guardian?.settings?.threshold_pct ?? 15}% · armed ${desk?.guardian?.settings?.armed ? 'yes' : 'no'}`,
                legacy
                  ? `Legacy split DB · vault unlock ${new Date(legacy.vault_unlock_at).toLocaleDateString()}`
                  : 'Legacy splits from DB · 40/30/20/10',
              ]}
              action={{ label: 'Open Guardian →', href: '/app/guardian' }}
              onNav={navigate}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-[#1E376B] bg-[#0A1830] p-5">
          <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">
            BOT MONITOR · v_bot_monitor + bot_events · PAPER
          </p>
          {!desk?.bots?.length ? (
            <p className="mt-3 text-sm font-bold text-[#6B7BA0]">No bots in DB for this member.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {desk.bots.map((b) => (
                <li
                  key={b.slug}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E376B] px-3 py-2"
                >
                  <span className="text-sm font-bold">
                    {b.name} · {b.status} · fired {b.fired_count}
                  </span>
                  {token && b.slug === 'eyes-boat' ? (
                    <button
                      type="button"
                      disabled={fireBusy === b.slug}
                      onClick={async () => {
                        setFireBusy(b.slug);
                        try {
                          await fireBotApi(origin, token, 'eyes');
                          await retry();
                        } finally {
                          setFireBusy(null);
                        }
                      }}
                      className="text-[11px] font-black text-[#D4AF37]"
                    >
                      {fireBusy === b.slug ? 'Firing…' : 'Fire (API)'}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {token ? (
            <button
              type="button"
              onClick={async () => {
                await killSwitchApi(origin, token);
                await retry();
              }}
              className="mt-4 text-[12px] font-black text-[#EF4444]"
            >
              Kill-switch (API) · Guardian stays armed
            </button>
          ) : null}
        </section>

        <ProductionSpine
          name={name}
          chainDone={chainDone}
          journeyDays={journeyDays}
          onboarding={onboarding}
          sessionOk={Boolean(token && email)}
          botsOk={botsOk}
          paperMode={paperMode}
          stationLive={stationLive}
          onNav={navigate}
        />

        <footer className="rounded-xl border border-[#1E376B] p-4 text-center text-[11px] font-bold text-[#6B7BA0]">
          Navy is the vault · Gold is the key · TradeFlow UPRM Home · Oldham England
        </footer>
      </main>
    </div>
  );
}

function DeskCard(props: {
  kicker: string;
  icon: React.ReactNode;
  lines: string[];
  action: { label: string; href: string };
  onNav: (href: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-[#1E376B] bg-[#0A1830] p-4">
      <div className="flex items-center gap-2">
        {props.icon}
        <p className="text-[10px] font-black tracking-widest text-[#D4AF37]">{props.kicker}</p>
      </div>
      <ul className="mt-3 space-y-1 text-[13px] font-bold text-[#C5D0E5]">
        {props.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => props.onNav(props.action.href)}
        className="mt-3 text-[12px] font-black text-[#D4AF37]"
      >
        {props.action.label}
      </button>
    </div>
  );
}

function FlowDaysGrid({
  days,
  onSelect,
}: {
  days?: { day: string; status: string }[];
  onSelect: (href: string) => void;
}) {
  const hrefs: Record<string, string> = {
    mon: '/app/assessment',
    tue: '/app/commonwealth',
    wed: '/app/simulator',
    thu: '/app/execute',
    fri: '/app/legacy',
  };
  return (
    <div className="mt-4 grid grid-cols-5 gap-2">
      {FLOW_DAYS.map((d) => {
        const ui = dayUiStatus(days, d.key);
        const done = ui === 'done';
        const open = ui === 'open';
        return (
          <button
            key={d.key}
            type="button"
            onClick={() => onSelect(hrefs[d.key] ?? '/app/journey')}
            className={`rounded-xl border px-1 py-3 text-center ${
              done
                ? 'border-[#22C55E]/50 bg-[#0D2818]'
                : open
                  ? 'border-[#D4AF37] bg-[#0E1D3D]'
                  : 'border-[#1E376B] bg-[#060F1E] opacity-70'
            }`}
          >
            <p className="text-[10px] font-black text-[#D4AF37]">{d.label}</p>
            <p className="mt-1 text-[9px] font-bold leading-tight text-[#6B7BA0]">{d.title}</p>
            <p
              className={`mt-2 text-[9px] font-black ${done ? 'text-[#22C55E]' : open ? 'text-[#D4AF37]' : 'text-[#EF4444]'}`}
            >
              {done ? 'DONE' : open ? 'OPEN' : 'LOCK'}
            </p>
          </button>
        );
      })}
    </div>
  );
}