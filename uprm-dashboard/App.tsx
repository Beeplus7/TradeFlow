import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  HeartPulse,
  LayoutGrid,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';

type Module = {
  href: string;
  title: string;
  subtitle: string;
  status: 'LIVE' | 'READY' | 'NEXT' | 'LOCKED';
};

const CORE_MODULES: Omit<Module, 'status'>[] = [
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

const SCHEMA_SQL = `-- TradFlow member desk (VPS API — tradeflow_member_store)
-- profiles + onboarding flags (JSON file or future DB)

CREATE TABLE IF NOT EXISTS tradeflow_members (
  email TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  risk_profile TEXT CHECK (risk_profile IN ('conservative','balanced','aggressive')),
  risk_pct SMALLINT CHECK (risk_pct IN (8, 15, 25)),
  experience_level TEXT,
  exchange_mode TEXT,
  onboarding_complete BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- UPRM spine: journey memory, not session amnesia
CREATE TABLE IF NOT EXISTS tradeflow_timeline (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_email TEXT REFERENCES tradeflow_members(email),
  event_key TEXT NOT NULL,
  payload JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_timeline_member ON tradeflow_timeline(member_email, created_at DESC);

-- Mon→Fri FlowChain (Heart must-complete)
CREATE TABLE IF NOT EXISTS tradeflow_journey_week (
  member_email TEXT PRIMARY KEY REFERENCES tradeflow_members(email),
  go_score SMALLINT,
  mon_done BOOLEAN DEFAULT FALSE,
  tue_done BOOLEAN DEFAULT FALSE,
  wed_done BOOLEAN DEFAULT FALSE,
  thu_done BOOLEAN DEFAULT FALSE,
  fri_done BOOLEAN DEFAULT FALSE,
  week_start DATE
);`;

function welcomeName(email: string, display?: string | null) {
  if (display?.trim()) return display.trim().split(/\s+/)[0];
  const local = email.split('@')[0] ?? 'Trader';
  return local.charAt(0).toUpperCase() + local.slice(1);
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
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
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [chainDone] = useState(3);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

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
    })();
  }, [token, origin]);

  const name = welcomeName(email ?? 'trader@tradflow.online', displayName);
  const modules: Module[] = useMemo(() => {
    return CORE_MODULES.map((m) => {
      let status: Module['status'] = 'READY';
      if (!onboarding && m.href !== '/app/onboarding') status = 'LOCKED';
      else if (!onboarding && m.href === '/app/onboarding') status = 'NEXT';
      else if (m.href === '/app/uprm' || m.href === '/app/guardian') status = 'LIVE';
      else if (m.href === '/app/assessment') status = onboarding ? 'NEXT' : 'LOCKED';
      return { ...m, status };
    });
  }, [onboarding]);

  const notifications = [
    onboarding
      ? 'Onboarding complete — Assessment unlocks the Mon–Fri Heart'
      : 'Finish onboarding to unlock Assessment GO',
    'UPRM remembers journey not session — timeline feeds nudges',
    chainDone >= 3 ? 'Wed Simulator £5 fake — discipline proof path' : 'FlowChain must-complete guardrails active',
    'Guardian 8/15/25 · £10 safety vault on tap-out',
    '£7/day live cap · Gate 5 before Execute buys',
  ];

  const health = [
    { label: 'FlowChain', value: `${chainDone}/5`, sub: 'Must-complete', pct: (chainDone / 5) * 100 },
    { label: 'Assessment GO', value: '—', sub: 'Run ≥68%', pct: 0 },
    { label: '£7 day cap', value: '£4/£7', sub: 'Room left', pct: 57 },
    { label: 'Guardian', value: 'OK', sub: 'Protected', pct: 35 },
  ];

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
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-[#D4AF37]/30 bg-[#0E1D3D] px-4 py-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#D4AF37] text-sm font-black text-[#0A1931]">
              {initials(name)}
            </div>
            <div>
              <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">UPRM AVATAR</p>
              <p className="text-sm font-bold">Flow as One · Mon→Fri Heart</p>
            </div>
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
            <FlowDaysGrid chainDone={chainDone} onSelect={navigate} />
          </div>
          <div className="space-y-4">
            <DeskCard
              kicker="£50 DISH"
              icon={<Sparkles size={18} className="text-[#D4AF37]" />}
              lines={[
                '£5 Fake · Simulator discipline',
                '£35 Live · £7/day Mon–Fri',
                '£10 Safety · Guardian vault',
                '£4.20 of £7 — £2.80 left today',
              ]}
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
                '8/15/25 tap-out shield · drawdown rails',
                'Fri 11pm legacySplit · 40/30/20/10',
              ]}
              action={{ label: 'Open Guardian →', href: '/app/guardian' }}
              onNav={navigate}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-[#1E376B] bg-[#060F1E]">
          <button
            type="button"
            onClick={() => setSchemaOpen((o) => !o)}
            className="flex w-full items-center justify-between px-5 py-4 text-left"
          >
            <div>
              <p className="text-[11px] font-black tracking-[0.18em] text-[#D4AF37]">
                DATA SCHEMA · TRADEFLOW UPRM ONLY
              </p>
              <p className="mt-1 text-[12px] font-bold text-[#6B7BA0]">
                Members, timeline memory, and FlowChain week — no marketing / plug-and-play noise
              </p>
            </div>
            {schemaOpen ? (
              <ChevronDown className="text-[#D4AF37]" />
            ) : (
              <ChevronRight className="text-[#6B7BA0]" />
            )}
          </button>
          {schemaOpen ? (
            <div className="border-t border-[#1E376B] px-5 pb-5 pt-4">
              <pre className="mono max-h-[420px] overflow-auto rounded-xl border border-[#1E376B] bg-[#0A1931] p-4 text-[11px] leading-relaxed text-[#9EB0D0]">
                {SCHEMA_SQL}
              </pre>
              <p className="mt-3 text-[11px] font-bold text-[#6B7BA0]">
                Production today: VPS{' '}
                <code className="text-[#D4AF37]">memberStore.mjs</code> JSON desk mirrors these
                tables until Supabase is linked.
              </p>
            </div>
          ) : null}
        </section>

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
  chainDone,
  onSelect,
}: {
  chainDone: number;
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
      {FLOW_DAYS.map((d, i) => {
        const done = i < chainDone;
        const open = i === chainDone;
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