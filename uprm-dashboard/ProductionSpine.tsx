import type { ReactNode } from 'react';
import { Anchor, Bot, HeartPulse, Radio, Shield, Zap } from 'lucide-react';

type Gate = { label: string; status: 'READY' | 'LIVE' | 'NEXT' | 'WAIT' };

const DAY_META = [
  { key: 'mon', label: 'MON', title: 'Assessment GO', href: '/app/assessment' },
  { key: 'tue', label: 'TUE', title: 'EliteFlow', href: '/app/commonwealth' },
  { key: 'wed', label: 'WED', title: 'Simulator £5', href: '/app/simulator' },
  { key: 'thu', label: 'THU', title: 'Execute', href: '/app/execute' },
  { key: 'fri', label: 'FRI', title: 'Legacy', href: '/app/legacy' },
];

function gateClass(s: Gate['status']) {
  if (s === 'READY' || s === 'LIVE') return 'text-[#22C55E]';
  if (s === 'NEXT') return 'text-[#D4AF37]';
  return 'text-[#FB923C]';
}

export function ProductionSpine(props: {
  name: string;
  chainDone: number;
  journeyDays?: { day: string; status: string }[];
  onboarding: boolean;
  sessionOk: boolean;
  botsOk: boolean;
  paperMode: boolean;
  stationLive: boolean;
  onNav: (href: string) => void;
}) {
  const progress = Math.round((props.chainDone / 5) * 100);
  const gates: Gate[] = [
    {
      label: 'Member desk · Welcome Back from profile',
      status: props.sessionOk ? 'LIVE' : 'NEXT',
    },
    { label: 'Marketing · tradflow.online home', status: 'READY' },
    {
      label: 'Journey Heart · Mon→Fri FlowChain guard',
      status: props.chainDone >= 5 ? 'LIVE' : props.onboarding ? 'READY' : 'NEXT',
    },
    {
      label: 'Bots + Station · paper persistence API',
      status: props.botsOk ? 'LIVE' : 'WAIT',
    },
    {
      label: 'Execute · £7/day cap · Gate 5',
      status: props.paperMode ? 'READY' : 'WAIT',
    },
    { label: 'Supabase spine · RLS migrations', status: 'WAIT' },
  ];

  const st = (key: string) => {
    const row = props.journeyDays?.find((d) => d.day === key);
    if (row?.status === 'complete') return 'done';
    if (row?.status === 'current') return 'open';
    return 'lock';
  };
  const journeyRows = [
    { day: 'Mon', task: 'Assessment GO · ≥68% regime', state: st('mon') },
    { day: 'Tue', task: 'EliteFlow · Commonwealth desk', state: st('tue') },
    { day: 'Wed', task: 'Simulator · £5 PAPER discipline', state: st('wed') },
  ];

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] font-black tracking-[0.2em] text-[#D4AF37]">
            PRODUCTION DESK · PLUG & PLAY WIRED
          </p>
          <h2 className="mt-1 text-xl font-black tracking-tight md:text-2xl">
            Build readiness ·{' '}
            <span className="text-[#D4AF37]">{progress}% Flow as One</span>
          </h2>
          <p className="mt-1 text-[12px] font-bold text-[#6B7BA0]">
            Welcome back, {props.name} — UPRM remembers journey not session
          </p>
        </div>
        <div className="rounded-full border border-[#D4AF37]/40 bg-[#0E1D3D] px-4 py-2 text-[11px] font-black tracking-wide text-[#D4AF37]">
          {props.stationLive ? 'STATION LIVE · PAPER' : 'STATION STANDBY · PAPER'}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-2xl border border-[#1E376B] bg-[#0A1830] p-5">
          <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">
            JOURNEY TIMELINE VISUAL · MUST-COMPLETE GUARDRAILS
          </p>
          <div className="mt-4 grid grid-cols-5 gap-2">
            {DAY_META.map((d, i) => {
              const done = i < props.chainDone;
              const open = i === props.chainDone;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => props.onNav(d.href)}
                  className={`rounded-xl border px-1 py-3 text-center transition ${
                    done
                      ? 'border-[#22C55E]/45 bg-[#0D2818]'
                      : open
                        ? 'border-[#D4AF37] bg-[#0E1D3D] shadow-[0_0_0_1px_rgba(212,175,55,.2)]'
                        : 'border-[#1E376B] bg-[#060F1E] opacity-75'
                  }`}
                >
                  <p className="text-[10px] font-black text-[#D4AF37]">{d.label}</p>
                  <p className="mt-1 text-[8px] font-bold leading-tight text-[#6B7BA0]">{d.title}</p>
                  <p
                    className={`mt-2 text-[8px] font-black ${
                      done ? 'text-[#22C55E]' : open ? 'text-[#D4AF37]' : 'text-[#EF4444]'
                    }`}
                  >
                    {done ? 'DONE' : open ? 'OPEN' : 'LOCK'}
                  </p>
                </button>
              );
            })}
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-[#162E54]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#22C55E] via-[#D4AF37] to-[#D4AF37]"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] font-bold text-[#6B7BA0]">
            Progress — Flow as One · PnL over Mon–Fri chain · Oldham England
          </p>

          <p className="mt-5 text-[11px] font-black tracking-widest text-[#D4AF37]">
            LAST JOURNEY DETAILS
          </p>
          <div className="mt-3 space-y-2">
            {journeyRows.map((r) => (
              <div
                key={r.day}
                className="flex items-center justify-between rounded-xl border border-[#1E376B] bg-[#08162E] px-3 py-2.5"
              >
                <div>
                  <p className="text-[12px] font-black">{r.day}</p>
                  <p className="text-[11px] font-bold text-[#6B7BA0]">{r.task}</p>
                </div>
                <span
                  className={`text-[10px] font-black ${
                    r.state === 'done'
                      ? 'text-[#22C55E]'
                      : r.state === 'open'
                        ? 'text-[#D4AF37]'
                        : 'text-[#6B7BA0]'
                  }`}
                >
                  {r.state === 'done' ? 'COMPLETE' : r.state === 'open' ? 'CURRENT' : 'LOCKED'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-[#D4AF37]/30 bg-[#0E1D3D] p-5">
            <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">
              BUILD READINESS · PRODUCTION GATES
            </p>
            <ul className="mt-3 space-y-2">
              {gates.map((g) => (
                <li
                  key={g.label}
                  className="flex items-start justify-between gap-3 text-[11px] font-bold text-[#C5D0E5]"
                >
                  <span className="leading-snug">{g.label}</span>
                  <span className={`shrink-0 font-black ${gateClass(g.status)}`}>{g.status}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <SpineCard
              icon={<Bot size={18} className="text-[#22D3EE]" />}
              title="Eyes Boat"
              sub="30s cron · paper scans"
              onClick={() => props.onNav('/app/station')}
            />
            <SpineCard
              icon={<Zap size={18} className="text-[#D4AF37]" />}
              title="Live Console"
              sub="£7/day · Gate 5"
              onClick={() => props.onNav('/app/execute')}
            />
            <SpineCard
              icon={<Shield size={18} className="text-[#22C55E]" />}
              title="Guardian"
              sub="8/15/25 · £10 vault"
              onClick={() => props.onNav('/app/guardian')}
            />
            <SpineCard
              icon={<HeartPulse size={18} className="text-[#F472B6]" />}
              title="UPRM"
              sub="Timeline recall"
              onClick={() => props.onNav('/app/uprm')}
            />
            <SpineCard
              icon={<Anchor size={18} className="text-[#F2D67C]" />}
              title="Legacy"
              sub="Fri 11pm split"
              onClick={() => props.onNav('/app/legacy')}
            />
            <SpineCard
              icon={<Radio size={18} className="text-[#A78BFA]" />}
              title="Station"
              sub="Floater + bots"
              onClick={() => props.onNav('/app/station')}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function SpineCard(props: {
  icon: ReactNode;
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="rounded-xl border border-[#1E376B] bg-[#08162E] p-3 text-left transition hover:border-[#D4AF37]/45"
    >
      <div className="flex items-center gap-2">{props.icon}</div>
      <p className="mt-2 text-[12px] font-black">{props.title}</p>
      <p className="text-[10px] font-bold text-[#6B7BA0]">{props.sub}</p>
    </button>
  );
}