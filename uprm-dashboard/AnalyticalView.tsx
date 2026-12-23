import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bot, Lock, Check, Play, Pause, Zap, Shield, Radio, Wallet, Gauge,
  ChevronRight, RefreshCw, Eye, Flame, OctagonX, LayoutGrid,
  TrendingUp, Activity, X, Crosshair, Anchor, ScanLine, FlaskConical,
  ClipboardCheck, Rocket, HeartHandshake, Crown, CircleDot,
  Bell, LifeBuoy, Inbox, UserRound, ShieldCheck, AppWindow,
} from "lucide-react";

/* ---------- records API ---------- */
async function api(action: string, args: Record<string, unknown>) {
  const res = await fetch("actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json.error || `Request failed (${res.status})`);
  return json.data;
}
type Rec = { id: string; value: Record<string, unknown> };

/* ---------- domain ---------- */
const STAGES = ["Ignition","Market Scan","Simulation","Assessment","TFC Holds","Day 1","Day 2","Day 3","Day 4","Day 5","Legacy / Cash-out"];
const BOT_NAME_TO_SLUG: Record<string, string> = {
  "Eyes Boat": "eyes-boat",
  "Elite Tracker": "journey",
  "Alpha Scanner": "execution",
  "Simulator": "simulator",
  "Assessment": "uprm",
  "Journey Execution": "execution",
  "Discipline Coach": "discipline",
  "Guardian": "guardian",
  "Captain": "uprm",
};

const BOTS = [
  { name: "Eyes Boat", icon: Anchor, role: "Watches the water" },
  { name: "Elite Tracker", icon: Crosshair, role: "Tracks elite wallets" },
  { name: "Alpha Scanner", icon: ScanLine, role: "Scans for setups" },
  { name: "Simulator", icon: FlaskConical, role: "Runs paper sims" },
  { name: "Assessment", icon: ClipboardCheck, role: "Scores feasibility" },
  { name: "Journey Execution", icon: Rocket, role: "Executes the journey" },
  { name: "Discipline Coach", icon: HeartHandshake, role: "Holds the rules" },
  { name: "Guardian", icon: Shield, role: "Risk & kill-switch" },
];
const BOT_LINES: Record<string, string[]> = {
  "Eyes Boat": ["Scanning the horizon — conditions readable, no storm front on this market.","Tide check complete: flow is steady, holding course.","Visibility good. Watching for a change in the water before the next move."],
  "Elite Tracker": ["Elite wallet activity spotted in this market — logging the pattern, not chasing it.","Two elite wallets added exposure in the same direction. Noted for the Captain.","Elite flow quiet this cycle. No copy signal worth taking yet."],
  "Alpha Scanner": ["Setup forming near the planned zone. Strength building, waiting for confirmation.","Scan complete: one candidate setup, two rejected as noise.","Volatility inside the planned band. Scanner stays patient."],
  "Simulator": ["Paper simulation run finished — outcome inside the expected range.","Re-ran the week with a worse fill assumption. Journey still holds together.","Simulation says size is right. No increase recommended."],
  "Assessment": ["Assessment refreshed: feasibility holding above the 68% threshold.","Risk-adjusted score steady. Daily cap is the binding constraint today.","Assessment flags patience over pace — target stays as planned."],
  "Journey Execution": ["Paper position managed to plan. No manual override needed.","Execution checkpoint reached — partial progress banked on paper.","Holding the planned exposure. Next checkpoint at the day cap."],
  "Discipline Coach": ["Rules check passed: size, cap and stop all where the plan put them.","Reminder logged: the target is a range, not a promise. Stay the course.","No revenge-trade pattern detected. Discipline streak intact."],
  "Guardian": ["Guardian sweep clean: drawdown well inside the 8% first threshold.","Daily cap usage checked — headroom remains, no intervention.","Guardian armed and watching. Kill-switch ready if thresholds trip."],
  "Captain": ["Captain's log: crew aligned, journey on its planned heading.","Captain reviewed every pad. Orders unchanged: execute the plan.","Captain confirms the stage gate criteria before we advance."],
};

type Journey = {
  id: string; recId?: string; name: string; market: string; amount: number; target: number;
  stage: number; paused: boolean; pl: number; score: number; winLow: number; winHigh: number;
  capUsedPct: number; status: string; history: number[]; split: [number, number, number];
  heldTfc?: number;
  stageLabel?: string;
  dayDates?: Array<string | null>;
  legacyDate?: string | null;
  planScore?: number | null;
  marketScore?: number | null;
  gateStatus?: string | null;
};
type FeedEvent = { id: string; recId?: string; journeyId: string; bot: string; text: string; time: string; kind: string };
type Signal = {
  id: string; recId?: string; wallet_id?: string; code: string; market: string; asset: string; action: string;
  strength: number; winRate: number; ago: string; risk: string; watched?: boolean; used?: boolean;
};

const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const uid = () => Math.random().toString(36).slice(2, 9);
const gbp = (n: number) => `${n < 0 ? "−" : ""}£${Math.abs(n).toFixed(2)}`;
const signed = (n: number) => `${n >= 0 ? "+" : "−"}£${Math.abs(n).toFixed(2)}`;

const SEED_JOURNEYS: Journey[] = [
  { id: "j-a", name: "Journey A", market: "Crypto", amount: 50, target: 20, stage: 7, paused: false, pl: 11.4, score: 76, winLow: 56, winHigh: 69, capUsedPct: 42, status: "Wednesday execution — paper position managed to plan, Guardian sweep clean.", history: [0, 1.2, 2.8, 2.1, 4.6, 6.9, 6.2, 8.8, 10.1, 11.4], split: [35, 45, 20] },
  { id: "j-b", name: "Journey B", market: "Crypto", amount: 30, target: 10, stage: 2, paused: false, pl: 1.85, score: 71, winLow: 52, winHigh: 66, capUsedPct: 18, status: "Simulation running — re-testing the week with a worse fill assumption.", history: [0, .4, .9, .6, 1.3, 1.85], split: [50, 30, 20] },
  { id: "j-c", name: "Journey C", market: "Indices", amount: 20, target: 8, stage: 3, paused: true, pl: -0.9, score: 64, winLow: 47, winHigh: 61, capUsedPct: 55, status: "Paused at Assessment — score under the 68% gate, waiting on a cleaner setup.", history: [0, -.5, .3, -.9], split: [45, 30, 25] },
];
function seedEvents(j: Journey): FeedEvent[] {
  const bots = ["Captain", "Guardian", "Alpha Scanner", "Elite Tracker", "Simulator", "Discipline Coach"];
  return bots.map((b, i) => ({
    id: `${j.id}-e${i}`, journeyId: j.id, bot: b,
    text: BOT_LINES[b][i % BOT_LINES[b].length],
    time: ["09:02:11","09:14:40","09:31:05","09:47:52","10:05:18","10:21:33"][i],
    kind: "bot",
  })).reverse();
}
const SEED_SIGNALS: Signal[] = [
  { id: "s1", code: "ELITE-07", market: "Crypto", asset: "BTC / GBP watch zone", action: "Watch for pullback entry", strength: 84, winRate: 63, ago: "4 min ago", risk: "Medium" },
  { id: "s2", code: "ELITE-12", market: "Indices", asset: "FTSE 100 range break", action: "Copy signal — small size", strength: 78, winRate: 59, ago: "11 min ago", risk: "Low" },
  { id: "s3", code: "ELITE-03", market: "Forex", asset: "GBP / USD session drift", action: "Watch only", strength: 66, winRate: 57, ago: "19 min ago", risk: "Low" },
  { id: "s4", code: "ELITE-19", market: "Crypto", asset: "ETH momentum continuation", action: "Copy signal — capped size", strength: 81, winRate: 61, ago: "26 min ago", risk: "High" },
  { id: "s5", code: "ELITE-05", market: "Indices", asset: "US 500 opening range", action: "Watch for confirmation", strength: 72, winRate: 58, ago: "38 min ago", risk: "Medium" },
  { id: "s6", code: "ELITE-22", market: "Forex", asset: "EUR / GBP mean reversion", action: "Watch only", strength: 61, winRate: 55, ago: "52 min ago", risk: "Low" },
];
const SCAN_POOL: Omit<Signal, "id" | "ago">[] = [
  { code: "ELITE-09", market: "Crypto", asset: "SOL breakout retest", action: "Watch for retest hold", strength: 79, winRate: 60, risk: "Medium" },
  { code: "ELITE-14", market: "Forex", asset: "USD / JPY range edge", action: "Copy signal — small size", strength: 74, winRate: 58, risk: "Medium" },
  { code: "ELITE-27", market: "Indices", asset: "DAX morning momentum", action: "Watch for confirmation", strength: 83, winRate: 64, risk: "Medium" },
  { code: "ELITE-31", market: "Crypto", asset: "BTC range high rejection", action: "Watch only", strength: 69, winRate: 56, risk: "High" },
];

import type { AnalyticalDesk } from './useAnalyticalDesk';
import type { AbandonedJourney, ApiFeedRow, ApiJourney, ApiSignal } from './deskTypes';

const GUARDIAN_TRIPS = [8, 15, 25] as const;

function moneyFromAmount(amount: number) {
  const simulator = Math.round(amount * 0.1 * 100) / 100;
  const journey = Math.round(amount * 0.7 * 100) / 100;
  const safety = Math.round((amount - simulator - journey) * 100) / 100;
  const dailyCap = amount > 0 ? Math.round((journey / 5) * 100) / 100 : 0;
  return { simulator, journey, safety, dailyCap };
}

function mapJourney(j: ApiJourney): Journey {
  const amount = Number(j.amount_gbp ?? 0);
  return {
    id: j.id,
    name: j.name ?? "Journey",
    market: j.market ?? "Crypto",
    amount,
    target: Number(j.target_return_gbp ?? 0),
    stage: Number(j.stage_index) || 0,
    paused: Boolean(j.paused),
    pl: Number(j.paper_pl_gbp) || 0,
    score: Number(j.assessment_score) || 0,
    winLow: Number(j.win_low) || 52,
    winHigh: Number(j.win_high) || 66,
    capUsedPct: Number(j.daily_cap_used_pct) || 0,
    status: j.status_line ?? j.status ?? "Captain journey active.",
    history: j.pl_history?.length ? j.pl_history : [0],
    split: [10, 70, 20],
    heldTfc: Number(j.held_tfc) || 0,
    stageLabel: j.stage_label,
    dayDates: j.day_dates,
    legacyDate: j.legacy_date ?? null,
    planScore: j.plan_score ?? null,
    marketScore: j.market_score ?? null,
    gateStatus: j.gate_status ?? null,
  };
}

const PLACEHOLDER_JOURNEY: Journey = {
  id: "loading",
  name: "Loading…",
  market: "—",
  amount: 50,
  target: 0,
  stage: 0,
  paused: false,
  pl: 0,
  score: 0,
  winLow: 52,
  winHigh: 66,
  capUsedPct: 0,
  status: "Syncing desk from Supabase…",
  history: [0],
  split: [35, 45, 20],
};

function journeysFromDesk(desk?: AnalyticalDesk): Journey[] {
  if (!desk?.journeys?.length) return [];
  return desk.journeys.map(mapJourney);
}

function mapFeed(row: ApiFeedRow): FeedEvent {
  return {
    id: row.id,
    journeyId: row.journey_id,
    bot: row.bot,
    text: row.text,
    time: new Date(row.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    kind: row.kind,
  };
}

function mapSignal(s: ApiSignal): Signal {
  return {
    id: s.id,
    wallet_id: s.wallet_id,
    code: s.code,
    market: s.market,
    asset: s.asset,
    action: s.action,
    strength: s.strength,
    winRate: s.win_rate,
    ago: s.source_timestamp ? new Date(s.source_timestamp).toLocaleString() : '—',
    risk: s.risk,
    watched: s.watched,
  };
}

type Props = { desk?: AnalyticalDesk; production?: boolean; memberToken?: string | null };

const TRADE_JOURNEY_IGNITE = '/app/trade-journey?ignite=1';

/** Break out of the UPRM artifact iframe and navigate the OS shell. */
function requestOsNavigate(path: string) {
  if (typeof window === 'undefined') return;
  const origin = window.location.origin;
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'tradeflow_os_navigate', path }, origin);
  }
  try {
    (window.top ?? window).location.assign(`${origin}${path}`);
  } catch {
    /* top navigation blocked — parent should handle postMessage */
  }
}

function OsNavLink({
  path,
  className,
  children,
  'aria-label': ariaLabel,
  title,
  'data-testid': dataTestId,
}: {
  path: string;
  className?: string;
  children: ReactNode;
  'aria-label'?: string;
  title?: string;
  'data-testid'?: string;
}) {
  return (
    <a
      href={path}
      target="_top"
      rel="noopener noreferrer"
      className={className}
      aria-label={ariaLabel}
      title={title}
      data-testid={dataTestId}
      onClick={() => {
        requestOsNavigate(path);
      }}
    >
      {children}
    </a>
  );
}

function FireIgnitionControl({
  live: _live,
  className,
  children,
  onDemoIgnition,
  testId = "uprm-fire-ignition",
}: {
  live: boolean;
  className?: string;
  children: ReactNode;
  onDemoIgnition: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onDemoIgnition}
      aria-label="Start new journey"
      title="Start new journey"
      className={className}
    >
      {children}
    </button>
  );
}

const padIconClass =
  "relative grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/15 bg-white/5 text-[var(--gold2)] no-underline transition hover:border-[var(--gold)] hover:bg-[var(--gold)] hover:text-[#14100A]";

function formatAbandonedAt(value?: string | null) {
  if (!value) return "date unknown";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "date unknown";
  return d.toLocaleString([], { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function AbandonedJourneysPanel({
  rows,
  live,
  desk,
  onNotice,
}: {
  rows: AbandonedJourney[];
  live: boolean;
  desk?: AnalyticalDesk;
  onNotice: (msg: string) => void;
}) {
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  if (!rows.length) return null;
  const current = rows.find((r) => r.id === deleteId) || null;
  return (
    <section aria-label="Abandoned journeys" data-testid="uprm-abandoned-section" className="w-full rounded-3xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-6">
      <h2 className="font-cond text-2xl font-bold uppercase tracking-wide">Abandoned journeys</h2>
      <p className="mt-1 text-xs font-bold text-[var(--muted)]">Hidden from the main timeline. History is kept until you delete. TFC ledger stays.</p>
      <div className="mt-4 grid gap-3">
        {rows.map((row) => (
          <article key={row.id} data-testid={`uprm-abandoned-${row.id}`} className="rounded-2xl border border-white/10 bg-white/[.04] p-4">
            <p className="font-cond text-lg font-extrabold">{row.label}</p>
            <p className="mt-1 text-sm font-semibold text-[var(--muted)]">
              {String(row.market || "scan")} · £{Number(row.amount_gbp || 0).toFixed(2)} · target +£{Number(row.target_return_gbp || 0).toFixed(2)} · abandoned at {row.stage_label} · {formatAbandonedAt(row.abandoned_at)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" data-testid="uprm-delete-abandoned" className="rounded-lg bg-[var(--red)] px-3.5 py-2 text-sm font-extrabold text-white" onClick={() => { setDeleteId(row.id); setTyped(""); }}>
                Delete permanently
              </button>
              <button type="button" className="rounded-lg border border-[var(--line)] bg-white/5 px-3.5 py-2 text-sm font-bold" onClick={() => { setDeleteId(null); setTyped(""); onNotice("Abandoned journey kept."); }}>
                Keep abandoned
              </button>
            </div>
          </article>
        ))}
      </div>
      {current ? (
        <div data-testid="uprm-delete-confirm" className="mt-4 rounded-2xl border border-[var(--red)]/60 bg-black/30 p-4">
          <p className="text-sm font-extrabold">Delete this abandoned journey from your view?</p>
          <p className="mt-2 text-xs font-semibold text-[var(--muted)]">
            Journey, feed, score history, and Day dates will be removed from your view. TFC ledger and wallet history are not deleted. Type DELETE to confirm.
          </p>
          <input
            data-testid="uprm-delete-type"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Type DELETE"
            className="mt-3 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-sm font-bold"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="uprm-delete-confirm-btn"
              disabled={typed !== "DELETE"}
              className="rounded-lg bg-[var(--red)] px-3.5 py-2 text-sm font-extrabold text-white disabled:opacity-40"
              onClick={() => {
                if (!live || !desk || typed !== "DELETE") return;
                void desk.deleteAbandonedJourney(current.id, typed).then(() => {
                  setDeleteId(null);
                  setTyped("");
                  onNotice("Abandoned journey deleted from your view. Wallet ledger stays.");
                }).catch((e) => onNotice(e instanceof Error ? e.message : "delete_failed"));
              }}
            >
              Delete permanently
            </button>
            <button type="button" data-testid="uprm-delete-keep" className="rounded-lg border border-[var(--line)] bg-white/5 px-3.5 py-2 text-sm font-bold" onClick={() => { setDeleteId(null); setTyped(""); }}>
              Keep abandoned
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function openLaunchPad() {
  if (typeof window === "undefined") return;
  const origin = window.location.origin;
  if (window.parent !== window) {
    window.parent.postMessage({ type: "tradeflow_open_launch_pad" }, origin);
    return;
  }
  window.dispatchEvent(new CustomEvent("tradeflow-open-launch-pad"));
}

export default function AnalyticalView({ desk, production, memberToken }: Props) {
  const live = Boolean(production && desk);
  const [journeys, setJourneys] = useState<Journey[]>(() =>
    live ? journeysFromDesk(desk) : SEED_JOURNEYS,
  );
  const [events, setEvents] = useState<FeedEvent[]>(() => SEED_JOURNEYS.flatMap(seedEvents));
  const [signals, setSignals] = useState<Signal[]>(SEED_SIGNALS);
  const [selectedId, setSelectedId] = useState(live && desk?.selectedId ? desk.selectedId : "j-a");
  const [killed, setKilled] = useState(desk?.killed ?? false);
  const [filter, setFilter] = useState("All");
  const [padOpen, setPadOpen] = useState(false);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [notice, setNotice] = useState("");
  const [fireConfirm, setFireConfirm] = useState(false);
  const [abandonConfirm, setAbandonConfirm] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState("");
  const [approveOk, setApproveOk] = useState("");
  const [savedNote, setSavedNote] = useState("Loading saved records…");
  const [tickCount, setTickCount] = useState(0);
  const settingsRec = useRef<string | null>(null);
  const loaded = useRef(false);
  const scanIdx = useRef(0);

  const sel =
    journeys.find((j) => j.id === selectedId) ?? journeys[0] ?? PLACEHOLDER_JOURNEY;
  const selEvents = useMemo(() => events.filter((e) => e.journeyId === sel?.id), [events, sel?.id]);
  const tfc = live && desk ? desk.tfcAvailable : 1240 + journeys.reduce((s, j) => s + j.pl, 0) * 4;
  const tfcHeld = live && desk ? desk.tfcHeld : journeys.reduce((s, j) => s + Number(j.heldTfc || 0), 0);
  const tfcTotal = tfc + tfcHeld;
  const journeyMoney = moneyFromAmount(sel.amount);
  const dailyCap = journeyMoney.dailyCap;
  const capUsed = dailyCap * (sel.capUsedPct / 100);
  const activeBots = killed ? 1 : sel.paused ? 2 : 6;
  const watching = signals.find((s) => s.watched) ?? signals[0];
  const displayName = live && desk ? desk.displayName : "Trader";
  const headerStatus =
    live && desk?.statusLine
      ? desk.statusLine
      : `Watching ${watching?.code ?? "ELITE-07"} · Monitoring ${sel?.name ?? "Journey"} — ${STAGES[sel?.stage ?? 0]}${sel?.paused ? " · paused" : ""}`;
  const avatarInitials = live && desk ? desk.initials : displayName.slice(0, 2).toUpperCase();

  useEffect(() => {
    if (!memberToken || typeof window === "undefined") return;
    let alive = true;
    const load = () => {
      void fetch(`${window.location.origin}/api/notifications?limit=1`, {
        headers: { Authorization: `Bearer ${memberToken}` },
      })
        .then((r) => r.json().catch(() => ({})))
        .then((body: { unread?: number }) => {
          if (alive) setUnread(Number(body.unread) || 0);
        })
        .catch(() => {
          if (alive) setUnread(0);
        });
    };
    load();
    const id = window.setInterval(load, 20000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [memberToken]);

  useEffect(() => {
    const onOpen = () => setLaunchOpen(true);
    window.addEventListener("tradeflow-open-launch-pad", onOpen);
    return () => window.removeEventListener("tradeflow-open-launch-pad", onOpen);
  }, []);

  /* simulated live-feed figures, tied to paper state + ticks */
  const wiggle = (seed: number) => Math.sin((tickCount + seed) * 1.7) * seed;
  const ticker = [
    { sym: "BTC", price: 97420 + wiggle(140) + sel.pl * 18, chg: 2.4 + wiggle(0.2) },
    { sym: "ETH", price: 3418 + wiggle(9) + sel.pl * 1.2, chg: 1.8 + wiggle(0.15) },
    { sym: "SOL", price: 214.6 + wiggle(0.9) + sel.pl * 0.08, chg: -0.6 + wiggle(0.1) },
  ];

  const persistJourney = async (j: Journey) => {
    if (live) return;
    const { recId, ...value } = j;
    try {
      if (recId) await api("records.replace", { collection: "journeys", id: recId, value });
      else {
        const rec = (await api("records.create", { collection: "journeys", value })) as Rec;
        setJourneys((js) => js.map((x) => (x.id === j.id ? { ...x, recId: rec.id } : x)));
      }
    } catch { /* preview / offline */ }
  };
  const persistEvent = async (e: FeedEvent) => {
    if (live) return;
    const { recId, ...value } = e;
    try {
      const rec = (await api("records.create", { collection: "feed_events", value })) as Rec;
      setEvents((es) => es.map((x) => (x.id === e.id ? { ...x, recId: rec.id } : x)));
    } catch { /* offline */ }
  };
  const persistSignal = async (s: Signal) => {
    if (live) return;
    const { recId, ...value } = s;
    try {
      if (recId) await api("records.replace", { collection: "elite_signals", id: recId, value });
      else {
        const rec = (await api("records.create", { collection: "elite_signals", value })) as Rec;
        setSignals((ss) => ss.map((x) => (x.id === s.id ? { ...x, recId: rec.id } : x)));
      }
    } catch { /* offline */ }
  };
  const persistSettings = async (sid: string, k: boolean) => {
    if (live) return;
    try {
      if (settingsRec.current) await api("records.replace", { collection: "uprm_settings", id: settingsRec.current, value: { selectedId: sid, killed: k } });
      else {
        const rec = (await api("records.create", { collection: "uprm_settings", value: { selectedId: sid, killed: k } })) as Rec;
        settingsRec.current = rec.id;
      }
    } catch { /* offline */ }
  };

  useEffect(() => {
    if (!live || !desk) return;
    const js = desk.journeys.map(mapJourney);
    setJourneys(js);
    setEvents(desk.feed.map(mapFeed));
    setSignals(desk.signals.map(mapSignal));
    if (desk.selectedId) setSelectedId(desk.selectedId);
    setSavedNote(desk.eliteLabel || "Production desk — polling every 5s");
  }, [live, desk, desk?.journeys, desk?.feed, desk?.signals, desk?.selectedId, desk?.eliteLabel]);

  useEffect(() => {
    if (live) return;
    if (loaded.current) return;
    loaded.current = true;
    (async () => {
      try {
        const [j, e, s, set] = await Promise.all([
          api("records.list", { collection: "journeys" }),
          api("records.list", { collection: "feed_events" }),
          api("records.list", { collection: "elite_signals" }),
          api("records.list", { collection: "uprm_settings" }),
        ]) as [{ records: Rec[] }, { records: Rec[] }, { records: Rec[] }, { records: Rec[] }];
        if (j.records.length) {
          const js = j.records.map((r) => ({ ...(r.value as unknown as Journey), recId: r.id }));
          setJourneys(js);
          if (e.records.length) setEvents(e.records.map((r) => ({ ...(r.value as unknown as FeedEvent), recId: r.id })));
          if (s.records.length) setSignals(s.records.map((r) => ({ ...(r.value as unknown as Signal), recId: r.id })));
          const st = set.records[0];
          if (st) {
            settingsRec.current = st.id;
            const v = st.value as { selectedId?: string; killed?: boolean };
            if (v.selectedId && js.some((x) => x.id === v.selectedId)) setSelectedId(v.selectedId);
            setKilled(!!v.killed);
          }
          setSavedNote("Saved records loaded — journeys, feed and selection restored.");
        } else {
          for (const jn of SEED_JOURNEYS) await persistJourney(jn);
          for (const ev of SEED_JOURNEYS.flatMap(seedEvents)) await persistEvent(ev);
          for (const sg of SEED_SIGNALS) await persistSignal(sg);
          await persistSettings("j-a", false);
          setSavedNote("Prototype journeys saved to records.");
        }
      } catch {
        setSavedNote("PAPER prototype — saved records unavailable in this preview, showing the live prototype state.");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flash = (m: string) => setNotice(m);
  const addEvent = (journeyId: string, bot: string, text: string, kind = "bot") => {
    const e: FeedEvent = { id: uid(), journeyId, bot, text, time: now(), kind };
    setEvents((es) => [e, ...es].slice(0, 300));
    void persistEvent(e);
    return e;
  };
  const updateJourney = (id: string, patch: Partial<Journey>) => {
    setJourneys((js) => js.map((j) => {
      if (j.id !== id) return j;
      const next = { ...j, ...patch };
      void persistJourney(next);
      return next;
    }));
  };

  const switchTrade = (id: string) => {
    setSelectedId(id);
    try { window.localStorage.setItem("tradeflow_selected_journey", id); } catch { /* ignore */ }
    if (live && desk) desk.selectJourney(id);
    void persistSettings(id, killed);
    const j = journeys.find((x) => x.id === id);
    if (j) flash(`Now monitoring ${j.name} — ${j.market}, stage ${STAGES[j.stage]}. Every stretched card below switched together.`);
  };

  const openOsRoute = (path: string) => {
    requestOsNavigate(path);
  };

  const newIgnition = () => {
    if (journeys.length) {
      setFireConfirm(true);
      return;
    }
    if (live) {
      requestOsNavigate(TRADE_JOURNEY_IGNITE);
      return;
    }
    const letter = String.fromCharCode(65 + journeys.length);
    const markets = ["Crypto", "Indices", "Forex"];
    const j: Journey = {
      id: `j-${uid()}`, name: `Journey ${letter}`, market: markets[journeys.length % 3],
      amount: 40, target: 15, stage: 0, paused: false, pl: 0, score: 58, winLow: 45, winHigh: 60,
      capUsedPct: 0, status: "Ignition — Captain is assembling the crew and checking the plan.",
      history: [0], split: [50, 30, 20],
    };
    setJourneys((js) => [...js, j]);
    void persistJourney(j);
    addEvent(j.id, "Captain", `Ignition: ${j.name} created on paper — ${gbp(j.amount)} ${j.market}, target ${signed(j.target)}. Crew assembling.`, "captain");
    addEvent(j.id, "Guardian", "Guardian assigned to the new journey. Thresholds set at 8 / 15 / 25.", "guardian");
    setSelectedId(j.id);
    void persistSettings(j.id, killed);
    flash(`FIRE ignition — ${j.name} started at stage Ignition and selected in every card.`);
  };

  const londonToday = () => {
    const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
    const parts = Object.fromEntries(fmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const weekdayDate = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12));
    return `${dt.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
  };
  const liveAdvanceBlocked = (() => {
    if (!live || sel.stage < 5 || sel.stage > 9) return null;
    const nextDate = sel.stage === 9 ? sel.legacyDate : sel.dayDates?.[sel.stage - 4];
    if (!nextDate || londonToday() >= nextDate) return null;
    const label = sel.stage === 9 ? "Legacy" : `Day${sel.stage - 3}`;
    return `${label} opens ${weekdayDate(nextDate)}`;
  })();
  const marketClosed = (iso?: string | null) => {
    const closed = new Set(["2026-01-01","2026-04-03","2026-04-06","2026-05-04","2026-05-25","2026-08-31","2026-12-25","2026-12-28","2027-01-01","2027-03-26","2027-03-29","2027-05-03","2027-05-31","2027-08-30","2027-12-27","2027-12-28"]);
    const market = String(sel.market || "").toLowerCase();
    if (!iso || market === "crypto" || market === "scan") return null;
    return closed.has(iso) ? "Market closed — no deployment" : null;
  };

  const advanceStage = () => {
    if (sel.stage >= STAGES.length - 1) { flash(`${sel.name} is already at Legacy / Cash-out — the final stage.`); return; }
    if (live) {
      if (sel.stage < 5) {
        flash("Live prep stages stay on the Captain gate. Advance Stage cannot skip Day dates.");
        return;
      }
      if (liveAdvanceBlocked) {
        flash(liveAdvanceBlocked);
        return;
      }
      const nextDb = ["tuesday", "wednesday", "thursday", "friday", "legacy_uprm"][sel.stage - 5];
      if (!desk || !nextDb) return;
      void desk.advanceLiveDay(sel.id, nextDb).then(() => {
        flash(`${sel.name} advanced on the live dated stage.`);
      }).catch((e: unknown) => {
        flash(e instanceof Error ? e.message : "Advance blocked.");
      });
      return;
    }
    const next = sel.stage + 1;
    const gain = Math.round((sel.target / 9 + Math.random() * 1.4) * 100) / 100;
    const pl = Math.round((sel.pl + gain) * 100) / 100;
    updateJourney(sel.id, {
      stage: next, pl, history: [...sel.history, pl].slice(-14),
      score: Math.min(92, sel.score + 3),
      capUsedPct: Math.min(96, sel.capUsedPct + 9),
      status: `${STAGES[next]} — Captain advanced the journey after the stage-gate check. Paper P/L ${signed(pl)}.`,
    });
    addEvent(sel.id, "Captain", `Stage advanced: ${STAGES[sel.stage]} → ${STAGES[next]}. Gate criteria met, paper P/L now ${signed(pl)}.`, "captain");
    addEvent(sel.id, "Guardian", `Guardian re-armed for ${STAGES[next]}. Daily cap ${gbp(dailyCap)}, ${gbp(capUsed)} used so far.`, "guardian");
    flash(`${sel.name} advanced to ${STAGES[next]} — timeline, analytical, live feed, floater and Command Center updated.`);
  };

  const togglePause = (j: Journey = sel) => {
    if (live && desk) {
      void (j.paused ? desk.resumeJourney(j.id) : desk.pauseJourney(j.id));
      return;
    }
    const paused = !j.paused;
    updateJourney(j.id, { paused, status: paused ? `Paused at ${STAGES[j.stage]} — feed ticks and blinking stopped, Guardian still watching.` : `Resumed at ${STAGES[j.stage]} — crew back on station.` });
    addEvent(j.id, "Captain", paused ? `${j.name} paused by operator at ${STAGES[j.stage]}. Bots hold position.` : `${j.name} resumed at ${STAGES[j.stage]}. Crew back on station.`, "captain");
    flash(paused ? `${j.name} paused — blinking and feed ticks stopped.` : `${j.name} resumed — live feed ticking again.`);
  };

  const prepStage = sel.stage < 5;
  const abandonSelected = async () => {
    if (!prepStage) {
      flash(`${sel.name} has started trading. Abandon is only available in prep.`);
      setAbandonConfirm(false);
      return;
    }
    if (live && desk) {
      try {
        await desk.abandonJourney(sel.id);
        setAbandonConfirm(false);
        flash(`${sel.name} abandoned and removed from the UPRM timeline.`);
      } catch (e) {
        setAbandonConfirm(false);
        flash(e instanceof Error ? e.message : "abandon_failed");
      }
      return;
    }
    setJourneys((js) => js.filter((j) => j.id !== sel.id));
    setAbandonConfirm(false);
    flash(`${sel.name} abandoned and removed from the timeline.`);
  };

  const fireBot = (bot: string) => {
    if (live && desk) {
      const slug = BOT_NAME_TO_SLUG[bot] || bot.toLowerCase().replace(/\s+/g, "-");
      void desk.fireBot(slug).then(() => flash(`${bot} fired — desk feed polling will pick up the event.`));
      return;
    }
    if (killed && bot !== "Guardian") { flash("Fleet is kill-switched — only Guardian answers. Resume the fleet in Command Center."); return; }
    const lines = BOT_LINES[bot];
    addEvent(sel.id, bot, lines[Math.floor(Math.random() * lines.length)], "pad");
    updateJourney(sel.id, { status: `${bot} fired from the pad — reporting into ${sel.name} at ${STAGES[sel.stage]}.` });
    flash(`${bot} fired — its report landed at the top of the ${sel.name} feed.`);
  };

  const killSwitch = () => {
    if (live && desk) {
      void desk.killSwitch();
      return;
    }
    setKilled(true);
    void persistSettings(selectedId, true);
    journeys.forEach((j) => {
      if (!j.paused) updateJourney(j.id, { paused: true, status: `Kill-switch engaged at ${STAGES[j.stage]} — all bots stood down except Guardian.` });
      addEvent(j.id, "Guardian", "KILL-SWITCH engaged by operator. All bots paused except Guardian. Paper positions held, nothing closed in panic.", "guardian");
    });
    flash("Kill-switch engaged — every journey paused, only Guardian active. Feed event written to each trade.");
  };
  const resumeFleet = () => {
    setKilled(false);
    void persistSettings(selectedId, false);
    journeys.forEach((j) => {
      updateJourney(j.id, { paused: false, status: `Fleet resumed — back on station at ${STAGES[j.stage]}.` });
      addEvent(j.id, "Captain", "Fleet resumed from Command Center. Crew back on station, Guardian stood down to watch.", "captain");
    });
    flash("Fleet resumed — all journeys and bots active again.");
  };

  const useSignal = (s: Signal) => {
    if (live && desk && sel) {
      void desk.useSignal(s.id, sel.id);
      return;
    }
    const next = { ...s, used: true };
    setSignals((ss) => ss.map((x) => (x.id === s.id ? next : x)));
    void persistSignal(next);
    addEvent(sel.id, "Elite Tracker", `Elite signal used: ${s.code} — ${s.asset} (${s.action}, strength ${s.strength}). Routed into ${sel.name} on paper.`, "elite");
    updateJourney(sel.id, { status: `Captain is working elite signal ${s.code} (${s.asset}) into the ${STAGES[sel.stage]} plan — paper only.` });
    flash(`Signal ${s.code} added to ${sel.name} — see the top of the bot feed and the Captain status line.`);
  };
  const watchSignal = (s: Signal) => {
    if (live && desk) {
      void desk.watchSignal(s.wallet_id || s.id).then(() => desk.retry());
      flash(`Watchlist updated for ${s.code}.`);
      return;
    }
    const next = { ...s, watched: !s.watched };
    setSignals((ss) => ss.map((x) => (x.id === s.id ? next : x)));
    void persistSignal(next);
    flash(next.watched ? `Watching ${s.code} — Eyes Boat will flag changes.` : `Stopped watching ${s.code}.`);
  };
  const refreshScan = () => {
    if (live && desk) {
      void desk.retry();
      flash("Elite feed refreshed from Supabase (no synthetic signals in production).");
      return;
    }
    const base = SCAN_POOL[scanIdx.current % SCAN_POOL.length];
    scanIdx.current += 1;
    const s: Signal = { ...base, id: `s-${uid()}`, ago: "just now" };
    setSignals((ss) => [s, ...ss]);
    void persistSignal(s);
    addEvent(sel.id, "Alpha Scanner", `Elite scan refreshed — new signal ${s.code} (${s.asset}, strength ${s.strength}) at the top of the elite feed.`, "elite");
    flash(`Scan refreshed — ${s.code} landed at the top of the elite feed.`);
  };

  useEffect(() => {
    if (live) return;
    if (sel.paused || killed) return;
    const t = setInterval(() => {
      setTickCount((c) => c + 1);
      const bot = BOTS[Math.floor(Math.random() * BOTS.length)].name;
      const lines = BOT_LINES[bot];
      addEvent(sel.id, bot, lines[Math.floor(Math.random() * lines.length)]);
      const drift = Math.round((Math.random() - 0.38) * 60) / 100;
      setJourneys((js) => js.map((j) => j.id === sel.id
        ? { ...j, pl: Math.round((j.pl + drift) * 100) / 100, history: [...j.history, Math.round((j.pl + drift) * 100) / 100].slice(-14), capUsedPct: Math.min(97, j.capUsedPct + 1) }
        : j));
    }, 9000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel.id, sel.paused, killed]);

  const dayStatus = (dayIdx: number) => {
    if (!sel.dayDates?.[0] || sel.gateStatus === "awaiting_approval") {
      return { label: "WAITING APPROVAL", cls: "text-[var(--muted)] border-white/15" };
    }
    const stageForDay = 5 + dayIdx;
    if (sel.stage > stageForDay) return { label: "Done", cls: "text-[var(--green)] border-[var(--green)]/50" };
    if (sel.stage === stageForDay) return { label: sel.paused ? "Paused" : "Live now", cls: "text-[var(--gold)] border-[var(--gold)]" };
    return { label: "Locked", cls: "text-[var(--muted)] border-white/15" };
  };
  const maxHist = Math.max(4, ...sel.history.map((h) => Math.abs(h)));
  const shownSignals = signals.filter((s) => filter === "All" || s.market === filter);
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const btnGold = "rounded-lg bg-[var(--gold)] px-3.5 py-2 text-sm font-extrabold text-[#14100A] hover:bg-[var(--gold2)] transition";
  const btnGhost = "rounded-lg border border-[var(--line)] bg-white/5 px-3.5 py-2 text-sm font-bold text-[var(--ink)] hover:border-[var(--gold)] hover:text-[var(--gold2)] transition";
  const card = "w-full rounded-3xl border border-[var(--line)] bg-[var(--panel)] shadow-[0_18px_50px_rgba(0,0,0,.45)]";

  const abandonedRows = live && desk ? desk.abandonedJourneys : [];

  if (live && journeys.length === 0) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--navy)] px-6 text-[var(--ink)]">
        <p className="font-cond text-2xl font-bold text-[var(--gold)]">UPRM desk ready</p>
        <p className="max-w-md text-center text-sm font-semibold text-[var(--muted)]">
          No Captain journeys yet. Press FIRE to open Trade Journey — Captain Ignition, market scan, and your new journey wizard.
        </p>
        <FireIgnitionControl live={live} className="fire-ball grid h-24 w-24 place-items-center rounded-full border-4 border-[var(--gold2)] bg-[var(--gold)] text-[#14100A] no-underline" onDemoIgnition={newIgnition}>
          <Flame size={28} />
        </FireIgnitionControl>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <OsNavLink path="/app/station" className={`${btnGhost} inline-flex items-center gap-1.5 px-4 py-2 no-underline`}>
            <Gauge size={15} /> Command Center
          </OsNavLink>
          <OsNavLink path="/app/trade-journey" className={`${btnGhost} inline-flex items-center gap-1.5 px-4 py-2 no-underline`}>
            <LayoutGrid size={15} /> Trade Journey
          </OsNavLink>
        </div>
        <div className="mt-6 w-full max-w-3xl">
          <AbandonedJourneysPanel rows={abandonedRows} live={live} desk={desk} onNotice={setNotice} />
        </div>
      </div>
    );
  }

  return (
    <div data-safe-area-inset-root className="min-h-screen overflow-x-clip bg-[var(--navy)] text-[var(--ink)]"
      style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)" }}>
      <div aria-hidden className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(900px 420px at 85% -10%, rgba(212,175,55,.16), transparent 60%), radial-gradient(700px 500px at -10% 30%, rgba(38,84,160,.35), transparent 60%)" }} />

      <div className="relative mx-auto w-full max-w-6xl px-3 pb-48 pt-5 sm:px-5 sm:pt-7">
        {/* ===== 1. Top header stretch line ===== */}
        <header className="flex flex-wrap items-start gap-x-6 gap-y-5">
          <div className="min-w-0 flex-1 basis-[320px]">
            <p className="text-[11px] font-extrabold uppercase tracking-[.28em] text-[var(--gold)] sm:text-xs">UPRM Home · Welcome Back</p>
            <h1
              data-testid="uprm-welcome-display-name"
              className="font-cond mt-1 text-[clamp(2.4rem,8vw,4.2rem)] font-extrabold leading-[.95] [overflow-wrap:anywhere]"
            >
              Welcome back, {displayName}
            </h1>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-[var(--muted)] sm:text-base">
              <span className={`h-2.5 w-2.5 rounded-full ${sel.paused || killed ? "bg-[var(--amber)]" : "bg-[var(--gold)] blink"}`} />
              <span>{headerStatus}</span>
            </p>
            <span className="mt-2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--gold)]/50 bg-[var(--panel2)] text-sm font-extrabold text-[var(--gold2)]" aria-hidden>
              {avatarInitials}
            </span>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--green)]/60 bg-[var(--green)]/10 px-3 py-1.5 text-xs font-extrabold tracking-wider text-[var(--green)]">
              <span className={`h-2 w-2 rounded-full bg-[var(--green)] ${killed ? "" : "pulse-dot"}`} /> CONNECTED · PAPER
            </span>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {live ? (
                <>
                  <OsNavLink path="/app/station" className={`${btnGhost} inline-flex items-center gap-1.5 text-xs no-underline`}>
                    <Gauge size={14} /> Command Center
                  </OsNavLink>
                  <OsNavLink path="/app/trade-journey" className={`${btnGhost} inline-flex items-center gap-1.5 text-xs no-underline`}>
                    <LayoutGrid size={14} /> Trade Journey
                  </OsNavLink>
                </>
              ) : null}
              <button onClick={killSwitch} className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#8E1F1F] px-4 py-2 text-xs font-extrabold tracking-wide text-white hover:bg-[#B02828]">
                <OctagonX size={14} /> KILL-SWITCH
              </button>
              <OsNavLink
                path="/app/trade-journey"
                data-testid="uprm-tfc-wallet-link"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-white/5 px-3 py-2 text-xs font-bold text-inherit no-underline hover:border-[var(--gold2)]"
                title="Open Captain TFC wallet / buy packs"
              >
                <span>TFC balance <b className="text-[var(--gold2)]">{tfc.toFixed(0)} TFC</b></span>
                <span className="text-[10px] font-extrabold tracking-wider text-[var(--muted)]" data-testid="uprm-wallet-truth">
                  {tfc.toFixed(0)} available · {tfcHeld.toFixed(0)} held ({Number(desk?.holdBreakdown?.simulator || 0)} simulator / {Number(desk?.holdBreakdown?.journey || 0)} journey / {Number(desk?.holdBreakdown?.safety || 0)} safety) · {tfcTotal.toFixed(0)} total
                </span>
                <span className="text-[10px] font-extrabold tracking-wider text-[var(--muted)]">Buy pack →</span>
              </OsNavLink>
              <span className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--line)] bg-white/5 px-3 py-2 text-xs font-bold">
                <Shield size={14} className="text-[var(--gold)]" /> Guardian {killed ? "holding fleet" : "armed"}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-4 sm:gap-5">
            <div className="flex flex-col items-center gap-1.5">
              <FireIgnitionControl
                live={live}
                className="fire-ball grid h-[104px] w-[104px] shrink-0 place-items-center rounded-full border-4 border-[var(--gold2)] bg-[radial-gradient(circle_at_35%_30%,#F6DE8B,var(--gold)_62%,#B8941F)] text-[#14100A] shadow-[0_16px_40px_rgba(212,175,55,.35)] transition hover:scale-105 sm:h-[124px] sm:w-[124px] no-underline"
                onDemoIgnition={newIgnition}
              >
                <span className="flex flex-col items-center leading-none">
                  <Flame size={30} strokeWidth={2.4} />
                  <span className="font-cond mt-1 text-[26px] font-extrabold tracking-wide">FIRE</span>
                  <span className="text-[10px] font-extrabold tracking-[.3em]">IGNITION</span>
                </span>
              </FireIgnitionControl>
              <span className="max-w-[130px] text-center text-[11px] font-extrabold uppercase tracking-wider text-[var(--gold2)]">Start new journey</span>
              {journeys.length ? (
                <button
                  type="button"
                  data-testid="uprm-resume-saved"
                  className={btnGhost}
                  onClick={() => {
                    const saved = journeys.find((j) => j.paused) || sel;
                    if (live && desk) void desk.resumeJourney(saved.id);
                    requestOsNavigate(`/app/trade-journey?journey=${encodeURIComponent(saved.id)}`);
                  }}
                >
                  Resume {(journeys.find((j) => j.paused) || sel).name}
                </button>
              ) : null}
              {fireConfirm ? (
                <div data-testid="uprm-fire-confirm" className="mt-3 w-[min(92vw,360px)] rounded-2xl border border-[var(--gold)] bg-[var(--navy)] p-3 text-left">
                  <p className="text-sm font-extrabold">
                    {(journeys.find((j) => j.paused) || sel).name} is saved at {STAGES[(journeys.find((j) => j.paused) || sel).stage]}. Start Journey {String.fromCharCode(65 + journeys.length)} as a new journey? {(journeys.find((j) => j.paused) || sel).name} will stay saved and switchable.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" data-testid="uprm-start-next" className={btnGold} onClick={() => { setFireConfirm(false); requestOsNavigate(`${TRADE_JOURNEY_IGNITE}&create_new=1`); }}>
                      Start Journey {String.fromCharCode(65 + journeys.length)}
                    </button>
                    <button type="button" data-testid="uprm-confirm-resume" className={btnGhost} onClick={() => {
                      const saved = journeys.find((j) => j.paused) || sel;
                      setFireConfirm(false);
                      if (live && desk) void desk.resumeJourney(saved.id);
                      requestOsNavigate(`/app/trade-journey?journey=${encodeURIComponent(saved.id)}`);
                    }}>
                      Resume {(journeys.find((j) => j.paused) || sel).name}
                    </button>
                    <button type="button" data-testid="uprm-fire-cancel" className={btnGhost} onClick={() => setFireConfirm(false)}>Cancel</button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {notice && (
          <div role="status" className="feed-in mt-5 flex items-start gap-2 rounded-xl border border-[var(--gold)]/60 bg-[var(--gold)]/10 px-3.5 py-2.5 text-sm font-semibold text-[var(--gold2)]">
            <Zap size={16} className="mt-0.5 shrink-0" /><span className="[overflow-wrap:anywhere]">{notice}</span>
            <button aria-label="Dismiss" onClick={() => setNotice("")} className="ml-auto shrink-0"><X size={16} /></button>
          </div>
        )}
        <p className="mt-4 text-xs font-semibold text-[var(--muted)]">
          {savedNote}
          {live ? " Paper mode until exchange go-live is approved — targets are ranges, never guarantees." : " All figures are PAPER / SIMULATOR prototype data — no real prices, no guaranteed outcomes."}
        </p>

        <main className="mt-6 space-y-6 sm:space-y-8">
          {/* ===== 2. Ongoing trades, stretched ===== */}
          <section aria-label="Ongoing trades" className={`${card} p-4 sm:p-6`}>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h2 className="font-cond text-2xl font-bold uppercase tracking-wide">Ongoing Trade</h2>
              <span className="text-xs font-bold text-[var(--muted)]">{journeys.length} journeys on the system · tap one and every card below follows it</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {journeys.map((j) => {
                const on = j.id === sel.id;
                return (
                  <button key={j.id} data-testid={`uprm-journey-${j.name.replace(/\s+/g, '-').toLowerCase()}`} onClick={() => switchTrade(j.id)} aria-pressed={on}
                    className={`rounded-2xl border p-4 text-left transition ${on ? "border-[var(--gold)] bg-[var(--panel2)] shadow-[0_0_0_1px_var(--gold),0_14px_34px_rgba(0,0,0,.4)]" : "border-white/10 bg-white/[.04] hover:border-[var(--gold)]/60"}`}>
                    <span className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${j.paused ? "bg-[var(--amber)]" : "bg-[var(--gold)] blink"}`} />
                      <b className="font-cond text-xl leading-none">{j.name}</b>
                      <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-[var(--muted)]">{j.market}</span>
                    </span>
                    <span className="mt-2.5 block text-sm font-semibold text-[var(--muted)]">{gbp(j.amount)} · target {signed(j.target)} · {Number(j.heldTfc || 0)} TFC held</span>
                    <span className="mt-1 flex items-center justify-between gap-2 text-sm">
                      <span className={on ? "font-extrabold text-[var(--gold2)]" : "font-bold"}>{STAGES[j.stage]}{j.paused ? " · paused" : ""}</span>
                      <b className={j.pl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}>{signed(j.pl)}</b>
                    </span>
                    <span className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-white/10">
                      <span className="block h-full rounded-full bg-[var(--gold)]" style={{ width: `${(j.stage / (STAGES.length - 1)) * 100}%` }} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <AbandonedJourneysPanel rows={abandonedRows} live={live} desk={desk} onNotice={setNotice} />

          {/* ===== 3. TradeFlow Live Bot, stretched ===== */}
          <section aria-label="TradeFlow Live Bot" className={`${card} overflow-hidden`}>
            <div className="border-b border-[var(--line)] bg-gradient-to-b from-[var(--navy3)] to-[var(--panel)] p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-[var(--gold)] bg-[var(--navy3)] text-[var(--gold)]"><Bot size={30} /></span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[.2em] text-[var(--gold)]"><Crown size={13} /> TradeFlow Live Bot</p>
                  <h2 className="font-cond text-[clamp(1.6rem,5vw,2.4rem)] font-extrabold leading-none">the Captain — {sel.name}</h2>
                </div>
                <span className="ml-auto rounded-full border border-[var(--green)]/60 px-2.5 py-1 text-[11px] font-extrabold tracking-wider text-[var(--green)]">CONNECTED PAPER</span>
              </div>

              <h3 className="font-cond mt-6 text-center text-lg font-bold uppercase tracking-[.3em] text-[var(--gold2)]">Journey Timeline</h3>
              <div className="scroll-thin mt-3 overflow-x-auto pb-2">
                <ol className="flex min-w-[760px] items-start">
                  {STAGES.map((s, i) => {
                    const done = i < sel.stage, current = i === sel.stage;
                    return (
                      <li key={s} className="relative flex flex-1 flex-col items-center text-center">
                        {i > 0 && <span aria-hidden className={`absolute left-[-50%] top-[19px] h-[3px] w-full rounded ${i <= sel.stage ? "bg-[var(--gold)]" : "bg-white/15"}`} />}
                        <span className={`relative z-10 grid h-10 w-10 place-items-center rounded-full border-2 text-sm font-extrabold ${
                          current ? `border-[var(--gold)] bg-[var(--gold)] text-[#14100A] ${sel.paused || killed ? "" : "blink"}`
                          : done ? "border-[var(--gold)] bg-[var(--navy3)] text-[var(--gold)]"
                          : "border-white/20 bg-[var(--navy2)] text-[var(--muted)]"}`}>
                          {done ? <Check size={17} /> : current ? <CircleDot size={18} /> : <Lock size={15} />}
                        </span>
                        <span className={`mt-1.5 px-0.5 text-[11px] font-bold leading-tight ${current ? "text-[var(--gold2)]" : done ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}>{s}</span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-sm font-semibold">
                <Radio size={16} className={`mt-0.5 shrink-0 text-[var(--gold)] ${sel.paused || killed ? "" : "pulse-dot"}`} />
                <span className="[overflow-wrap:anywhere]"><b className="text-[var(--gold2)]">Live status:</b> {sel.status}</span>
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={() => setPadOpen(true)} className={`${btnGhost} inline-flex items-center gap-1.5`}><LayoutGrid size={15} /> TradeFlow Pad</button>
                <button
                  onClick={() => (live ? openOsRoute('/app/station') : scrollTo('command-center'))}
                  className={`${btnGhost} inline-flex items-center gap-1.5`}
                >
                  <Gauge size={15} /> {live ? 'Open Command Center' : 'Command Center'}
                </button>
                <button onClick={() => scrollTo("live-feed")} className={`${btnGhost} inline-flex items-center gap-1.5`}><TrendingUp size={15} /> Live Trading</button>
                <button onClick={advanceStage} disabled={sel.paused || killed || Boolean(liveAdvanceBlocked)} className={`${btnGold} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-40`} data-testid="uprm-advance-stage">
                  {liveAdvanceBlocked || "Advance Stage"} {liveAdvanceBlocked ? null : <ChevronRight size={15} />}
                </button>
                <button onClick={() => togglePause()} className={`${btnGhost} inline-flex items-center gap-1.5`}>
                  {sel.paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}
                </button>
                {prepStage ? (
                  abandonConfirm ? (
                    <>
                      <button type="button" data-testid="uprm-abandon-confirm" onClick={() => void abandonSelected()} className="rounded-lg bg-[var(--red)] px-3.5 py-2 text-sm font-extrabold text-white">
                        Confirm abandon
                      </button>
                      <button type="button" data-testid="uprm-abandon-keep" onClick={() => setAbandonConfirm(false)} className={btnGhost}>
                        Keep journey
                      </button>
                    </>
                  ) : (
                    <button type="button" data-testid="uprm-abandon" onClick={() => setAbandonConfirm(true)} className={`${btnGhost} inline-flex items-center gap-1.5`}>
                      <X size={15} /> Abandon journey
                    </button>
                  )
                ) : null}
              </div>
              {abandonConfirm && prepStage ? (
                <p className="mt-2 text-xs font-bold text-[var(--muted)]">
                  Abandon {sel.name}? Holds will be released. The journey leaves this UPRM timeline. History is kept, and you can then delete it from Abandoned journeys.
                </p>
              ) : null}
            </div>

            <div className="p-4 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="font-cond text-2xl font-bold uppercase tracking-wide">Bot workings feed</h3>
                <span className="rounded-full bg-[var(--gold)]/15 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--gold2)]">{sel.name} · {sel.paused || killed ? "held" : "live ticks on"}</span>
                <span className="ml-auto text-xs font-bold text-[var(--muted)]">{selEvents.length} events · newest first</span>
              </div>
              <div className="scroll-thin grid max-h-[520px] gap-2.5 overflow-y-auto pr-1 md:grid-cols-2" aria-live="polite">
                {selEvents.length === 0 && <p className="text-sm text-[var(--muted)]">No bot events yet for this journey.</p>}
                {selEvents.map((e, i) => (
                  <article key={e.id} className={`${i === 0 ? "feed-in border-[var(--gold)] bg-[var(--gold)]/[.08] md:col-span-2" : "border-white/10 bg-white/[.03]"} rounded-xl border px-3.5 py-2.5`}>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs font-extrabold uppercase tracking-wide">
                      <span className="text-[var(--gold2)]">{e.bot}</span>
                      <span className="font-bold normal-case tracking-normal text-[var(--muted)]">{e.time}</span>
                      {i === 0 && <span className="rounded-full bg-[var(--gold)] px-1.5 py-px text-[10px] text-[#14100A]">NEWEST</span>}
                      <span className="ml-auto rounded-full bg-white/10 px-1.5 py-px text-[10px] text-[var(--muted)]">PAPER</span>
                    </p>
                    <p className="mt-1 text-sm font-medium leading-snug [overflow-wrap:anywhere]">{e.text}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* ===== 4. Analytical, stretched ===== */}
          <section aria-label="Analytical panel" className={`${card} p-4 sm:p-6`}>
            <div className="flex flex-wrap items-center gap-2">
              <Activity size={20} className="text-[var(--gold)]" />
              <h2 className="font-cond text-2xl font-bold uppercase tracking-wide">Analytical — {sel.name}</h2>
              <span className="text-xs font-bold text-[var(--muted)]">{sel.market} · {sel.stageLabel || STAGES[sel.stage]}</span>
              <span className="ml-auto rounded-full bg-[var(--gold)]/15 px-2 py-0.5 text-[11px] font-extrabold text-[var(--gold2)]">PAPER</span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center sm:gap-3">
              {[
                { k: "Amount", v: gbp(sel.amount) },
                { k: "Target", v: signed(sel.target) },
                { k: "Paper P/L", v: signed(sel.pl) },
              ].map((x) => (
                <div key={x.k} className="rounded-2xl border border-white/10 bg-black/25 px-1 py-3.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)]">{x.k}</p>
                  <p className={`font-cond text-[clamp(1.2rem,4.5vw,2rem)] font-extrabold leading-tight ${x.k === "Paper P/L" ? (sel.pl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]") : ""}`}>{x.v}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10" aria-label="Progress to target">
              <div className="h-full rounded-full bg-gradient-to-r from-[#9A7B1E] to-[var(--gold)] transition-all" style={{ width: `${Math.max(0, Math.min(100, (sel.pl / sel.target) * 100))}%` }} />
            </div>
            <p className="mt-1.5 text-xs font-bold text-[var(--muted)]">{Math.max(0, Math.round((sel.pl / sel.target) * 100))}% of target on paper · win possibility {sel.winLow}–{sel.winHigh}% (range only, never guaranteed)</p>

            <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4">
                <p className="mb-2 flex justify-between text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)]"><span>Paper P/L path</span><span className="text-[var(--gold2)]">SIMULATOR</span></p>
                <div className="flex h-28 items-end gap-1.5">
                  {sel.history.map((h, i) => (
                    <div key={i} title={signed(h)} className={`flex-1 rounded-t ${h >= 0 ? "bg-[var(--gold)]" : "bg-[var(--red)]"} ${i === sel.history.length - 1 ? "opacity-100" : "opacity-60"}`}
                      style={{ height: `${Math.max(6, (Math.abs(h) / maxHist) * 100)}%` }} />
                  ))}
                </div>
                <p className="mt-2 text-xs font-bold text-[var(--muted)]">Latest point {signed(sel.pl)} · target {signed(sel.target)}</p>
              </div>

              <dl className="space-y-3.5 rounded-2xl border border-white/10 bg-black/25 p-4 text-sm font-semibold">
                <div>
                  <div className="flex justify-between gap-2"><dt>Daily cap used</dt><dd>{gbp(capUsed)} of {gbp(dailyCap)}</dd></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[var(--amber)]" style={{ width: `${sel.capUsedPct}%` }} /></div>
                </div>
                <div>
                  <div className="flex justify-between gap-2"><dt>Assessment score <span className="text-[var(--muted)]">(gate 68%)</span></dt>
                    <dd className={sel.score >= 68 ? "text-[var(--green)]" : "text-[var(--amber)]"}>{sel.score}% {sel.gateStatus === "awaiting_approval" ? "· OPEN AWAITING APPROVAL" : sel.score >= 68 ? "· gate passed" : "· below gate"}{sel.planScore != null && sel.marketScore != null ? ` · plan ${sel.planScore}% · market ${sel.marketScore}%` : ""}</dd></div>
                  <div className="relative mt-1 h-2 rounded-full bg-white/10">
                    <div className={`h-full rounded-full ${sel.score >= 68 ? "bg-[var(--green)]" : "bg-[var(--amber)]"}`} style={{ width: `${sel.score}%` }} />
                    <span aria-hidden className="absolute top-[-3px] h-[14px] w-[2px] bg-white" style={{ left: "68%" }} />
                  </div>
                  {approveOk ? <p data-testid="uprm-approve-success" className="mt-2 text-xs font-bold text-[var(--green)]">{approveOk}</p> : null}
                  {live && sel.gateStatus === "awaiting_approval" ? (
                    <div data-testid="uprm-gate-approval" className="mt-3 rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/10 p-3">
                      <p className="text-xs font-extrabold text-[var(--gold2)]">Gate OPEN AWAITING APPROVAL. Approve to lock TFC holds and write Day 1–5 dates.</p>
                      <button
                        type="button"
                        data-testid="uprm-approve-gate"
                        disabled={approving || !desk}
                        onClick={() => {
                          if (!desk || approving) return;
                          setApproving(true);
                          setApproveError("");
                          setApproveOk("");
                          void desk.approveGate(sel.id).then(() => {
                            setApproveOk("Gate approved. TFC holds locked. Day 1–5 dates written.");
                          }).catch((e: unknown) => {
                            setApproveError(e instanceof Error ? e.message : "Approval failed. Retry Approve gate / lock holds.");
                          }).finally(() => setApproving(false));
                        }}
                        className={`${btnGold} mt-2 disabled:opacity-50`}
                      >
                        {approving ? "Approving..." : "Approve gate / lock holds"}
                      </button>
                      {approveError ? (
                        <div data-testid="uprm-approve-error" className="mt-2 text-xs font-bold text-[var(--red)]">
                          <p>{approveError}</p>
                          <button type="button" data-testid="uprm-approve-retry" className={`${btnGhost} mt-2`} disabled={approving} onClick={() => {
                            if (!desk || approving) return;
                            setApproving(true);
                            setApproveError("");
                            void desk.approveGate(sel.id).then(() => {
                              setApproveOk("Gate approved. TFC holds locked. Day 1–5 dates written.");
                            }).catch((e: unknown) => {
                              setApproveError(e instanceof Error ? e.message : "Approval failed. Retry Approve gate / lock holds.");
                            }).finally(() => setApproving(false));
                          }}>Retry Approve</button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="flex justify-between gap-2"><dt>Feasibility</dt><dd>{sel.score >= 74 ? "Strong" : sel.score >= 68 ? "Workable" : "Weak — hold at gate"}</dd></div>
                <div>
                  <div className="flex flex-wrap justify-between gap-2"><dt>Deployment split</dt><dd className="text-[var(--muted)]">Sim {gbp(journeyMoney.simulator)} · Journey {gbp(journeyMoney.journey)} · Safety {gbp(journeyMoney.safety)}</dd></div>
                  <div className="flex flex-wrap justify-between gap-2"><dt>TFC holds</dt><dd className="text-[var(--muted)]" data-testid="uprm-hold-breakdown">{Number(desk?.holdBreakdown?.simulator || 0)} simulator / {Number(desk?.holdBreakdown?.journey || 0)} journey / {Number(desk?.holdBreakdown?.safety || 0)} safety = {Number(desk?.holdBreakdown?.total || sel.heldTfc || 0)}</dd></div>
                  <div className="mt-1 flex h-2.5 overflow-hidden rounded-full">
                    <span className="bg-[#5B8DEF]" style={{ width: `${sel.split[0]}%` }} />
                    <span className="bg-[var(--gold)]" style={{ width: `${sel.split[1]}%` }} />
                    <span className="bg-[var(--green)]" style={{ width: `${sel.split[2]}%` }} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt>Guardian thresholds</dt>
                  <dd className="flex gap-1.5">{GUARDIAN_TRIPS.map((t) => (
                    <span key={t} className="rounded-full border border-[var(--gold)]/50 px-2 py-0.5 text-xs font-extrabold text-[var(--gold2)]">{t}%</span>))}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="mt-4 grid grid-cols-5 gap-1.5 sm:gap-2.5">
              {["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"].map((d, i) => {
                const st = dayStatus(i);
                const date = sel.dayDates?.[i];
                return (
                  <div key={d} className={`rounded-2xl border bg-black/25 px-1 py-3 text-center ${st.cls.split(" ")[1]}`}>
                    <p className="font-cond text-lg font-bold leading-none sm:text-xl">{d}</p>
                    <p className="mt-1 text-[11px] font-bold text-[var(--muted)]">{date || "Date set when gate opens"}</p>
                    {!date ? <p className="mt-1 text-[11px] font-extrabold text-[var(--muted)]">WAITING APPROVAL</p> : null}
                    {marketClosed(date) ? <p className="mt-1 text-[11px] font-extrabold text-[var(--gold2)]">{marketClosed(date)}</p> : null}
                    <p className="mt-1 text-[11px] font-bold text-[var(--muted)]">{marketClosed(date) ? "no deployment" : `cap ${gbp(dailyCap)}`}</p>
                    <p className={`text-[11px] font-extrabold ${st.cls.split(" ")[0]}`}>{st.label}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ===== 5. Elite Traders Wallet, stretched ===== */}
          <section aria-label="Elite traders wallet feed" className={`${card} p-4 sm:p-6`}>
            <div className="flex flex-wrap items-center gap-2">
              <Wallet size={20} className="text-[var(--gold)]" />
              <h2 className="font-cond text-2xl font-bold uppercase tracking-wide">Elite Traders Wallet</h2>
              <button onClick={refreshScan} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-white/5 px-3 py-2 text-xs font-extrabold hover:border-[var(--gold)] hover:text-[var(--gold2)]">
                <RefreshCw size={13} /> Refresh Scan
              </button>
            </div>
            <p className="mt-1 text-xs font-semibold text-[var(--muted)] sm:text-sm">Latest elite signals you can route into {sel.name}. Historical win rate only — not guaranteed. PAPER / SIMULATOR.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {["All", "Crypto", "Indices", "Forex"].map((f) => (
                <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-extrabold ${filter === f ? "bg-[var(--gold)] text-[#14100A]" : "border border-white/15 bg-white/5 hover:border-[var(--gold)]"}`}>{f}</button>
              ))}
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {shownSignals.length === 0 && <p className="text-sm text-[var(--muted)]">No {filter} signals in the latest scan.</p>}
              {shownSignals.map((s, i) => (
                <article key={s.id} className={`${i === 0 && s.ago === "just now" ? "feed-in border-[var(--gold)]" : "border-white/10"} flex flex-col rounded-2xl border bg-black/25 p-4`}>
                  <p className="flex flex-wrap items-center gap-2">
                    <b className="font-cond text-xl leading-none text-[var(--gold2)]">{s.code}</b>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-extrabold uppercase">{s.market}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${s.risk === "High" ? "bg-[var(--red)]/20 text-[var(--red)]" : s.risk === "Medium" ? "bg-[var(--amber)]/20 text-[var(--amber)]" : "bg-[var(--green)]/20 text-[var(--green)]"}`}>{s.risk} risk</span>
                    <span className="ml-auto text-xs font-bold text-[var(--muted)]">{s.ago}</span>
                  </p>
                  <p className="mt-2 font-bold [overflow-wrap:anywhere]">{s.asset}</p>
                  <p className="text-sm font-semibold text-[var(--muted)]">{s.action}</p>
                  <div className="mt-2.5 flex items-center gap-2 text-xs font-bold">
                    <span className="shrink-0">Strength {s.strength}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full bg-[var(--gold)]" style={{ width: `${s.strength}%` }} /></span>
                    <span className="shrink-0 text-[var(--muted)]">hist. win {s.winRate}%</span>
                  </div>
                  <div className="mt-auto flex gap-2 pt-3.5">
                    <button onClick={() => useSignal(s)} className={`${btnGold} flex-1 text-[13px]`}>{s.used ? "Use Signal Again" : "Use Signal"}</button>
                    <button onClick={() => watchSignal(s)} aria-pressed={!!s.watched}
                      className={`${btnGhost} inline-flex items-center gap-1.5 text-[13px] ${s.watched ? "!border-[var(--gold)] text-[var(--gold2)]" : ""}`}>
                      <Eye size={14} /> {s.watched ? "Watching" : "Watch"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* ===== 6. Live Feed / Live Trading, stretched ===== */}
          <section id="live-feed" aria-label="Live feed and live trading" className={`${card} p-4 sm:p-6`}>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#C0392B] px-2.5 py-1 text-xs font-extrabold tracking-widest text-white">
                <span className={`h-2 w-2 rounded-full bg-white ${sel.paused || killed ? "" : "pulse-dot"}`} /> LIVE FEED
              </span>
              <h2 className="font-cond text-2xl font-bold uppercase tracking-wide">Live Trading — {sel.name}</h2>
              <span className="ml-auto text-xs font-extrabold uppercase tracking-wider text-[var(--muted)]">Simulated live feed · paper</span>
            </div>

            <div className="scroll-thin mt-4 flex gap-2.5 overflow-x-auto pb-1">
              {ticker.map((t) => (
                <div key={t.sym} className="min-w-[150px] flex-1 rounded-2xl border border-white/10 bg-black/25 px-4 py-3">
                  <p className="text-[11px] font-extrabold uppercase tracking-widest text-[var(--muted)]">{t.sym} / GBP simulated</p>
                  <p className="font-cond mt-0.5 text-2xl font-extrabold leading-none">£{t.price.toLocaleString("en-GB", { maximumFractionDigits: t.price < 1000 ? 2 : 0 })}</p>
                  <p className={`mt-1 text-xs font-extrabold ${t.chg >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{t.chg >= 0 ? "▲" : "▼"} {Math.abs(t.chg).toFixed(2)}% today</p>
                </div>
              ))}
              <div className="min-w-[150px] flex-1 rounded-2xl border border-[var(--gold)]/60 bg-[var(--gold)]/[.07] px-4 py-3">
                <p className="text-[11px] font-extrabold uppercase tracking-widest text-[var(--muted)]">PnL today · {sel.name}</p>
                <p className={`font-cond mt-0.5 text-2xl font-extrabold leading-none ${sel.pl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{signed(sel.pl)}</p>
                <p className="mt-1 text-xs font-bold text-[var(--muted)]">of {signed(sel.target)} target · {sel.stageLabel || STAGES[sel.stage]}</p>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-black/25 p-4">
              <p className="mb-2 flex flex-wrap justify-between gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                <span>Paper portfolio — {sel.name}</span><span className="text-[var(--gold2)]">{tfc.toFixed(0)} TFC · SIMULATED</span>
              </p>
              <div className="flex h-32 items-end gap-1.5 sm:gap-2">
                {sel.history.map((h, i) => (
                  <div key={i} title={signed(h)} className="flex flex-1 flex-col items-center justify-end gap-1 self-stretch">
                    <div className={`w-full rounded-t ${h >= 0 ? "bg-gradient-to-t from-[#9A7B1E] to-[var(--gold)]" : "bg-[var(--red)]"} ${i === sel.history.length - 1 ? "" : "opacity-65"}`}
                      style={{ height: `${Math.max(8, 22 + (h / maxHist) * 72)}%` }} />
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs font-bold text-[var(--muted)]">Gold bars follow the {sel.name} paper P/L path above. Simulated feed — not real market prices.</p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                { sym: "BTC", share: 0.5, note: "Main journey leg" },
                { sym: "ETH", share: 0.3, note: "Momentum leg" },
                { sym: "SOL", share: 0.2, note: "Watch leg" },
              ].map((p) => {
                const legPl = Math.round(sel.pl * p.share * 100) / 100;
                return (
                  <div key={p.sym} className="rounded-2xl border border-white/10 bg-black/25 p-4">
                    <p className="flex items-center justify-between">
                      <b className="font-cond text-xl leading-none">{p.sym}</b>
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-extrabold uppercase text-[var(--muted)]">{sel.paused || killed ? "Held" : "Open on paper"}</span>
                    </p>
                    <p className="mt-1.5 text-xs font-bold text-[var(--muted)]">{p.note} · size {gbp(journeyMoney.journey * p.share)}</p>
                    <p className={`font-cond mt-2 text-2xl font-extrabold leading-none ${legPl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{signed(legPl)}</p>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-sm font-semibold text-[var(--muted)]">
              Portfolio note: {sel.name} is at {sel.stageLabel || STAGES[sel.stage]} with {gbp(capUsed)} of the {gbp(dailyCap)} daily cap used.
              Safety reserve {gbp(journeyMoney.safety)} stays in this journey's TFC holds. Wallet held total is separate. Everything here is simulated paper trading.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={advanceStage} disabled={sel.paused || killed || Boolean(liveAdvanceBlocked)} className={`${btnGold} disabled:opacity-40`}>{liveAdvanceBlocked || "Advance Stage"}</button>
              <button onClick={() => togglePause()} className={btnGhost}>{sel.paused ? "Resume trade" : "Pause trade"}</button>
              {prepStage ? (
                <button type="button" data-testid="uprm-abandon-live" onClick={() => setAbandonConfirm(true)} className={btnGhost}>
                  Abandon journey
                </button>
              ) : null}
            </div>
          </section>

          {/* ===== 7. Command Center, stretched ===== */}
          <section id="command-center" aria-label="Command Center" className={`${card} p-4 sm:p-6`}>
            <div className="flex flex-wrap items-center gap-2">
              <Gauge size={20} className="text-[var(--gold)]" />
              <h2 className="font-cond text-2xl font-bold uppercase tracking-wide">Command Center</h2>
              <span className="rounded-full bg-[var(--gold)]/15 px-2 py-0.5 text-[11px] font-extrabold text-[var(--gold2)]">PAPER</span>
              <button onClick={() => setPadOpen(true)} className={`${btnGhost} ml-auto inline-flex items-center gap-1.5 !py-1.5 text-[13px]`}><LayoutGrid size={14} /> TradeFlow Pad</button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center sm:gap-3">
              <div className="rounded-2xl border border-white/10 bg-black/25 px-1 py-3.5"><p className="font-cond text-[clamp(1.3rem,4.5vw,2rem)] font-extrabold leading-none text-[var(--gold2)]">{activeBots}/8</p><p className="mt-1 text-[11px] font-extrabold uppercase text-[var(--muted)]">Bots active</p></div>
              <div className="rounded-2xl border border-white/10 bg-black/25 px-1 py-3.5"><p className="font-cond text-[clamp(1.3rem,4.5vw,2rem)] font-extrabold leading-none">{killed ? "HOLDING" : "ARMED"}</p><p className="mt-1 text-[11px] font-extrabold uppercase text-[var(--muted)]">Guardian</p></div>
              <div className="rounded-2xl border border-white/10 bg-black/25 px-1 py-3.5"><p className="font-cond text-[clamp(1.3rem,4.5vw,2rem)] font-extrabold leading-none">{gbp(capUsed)}</p><p className="mt-1 text-[11px] font-extrabold uppercase text-[var(--muted)]">of {gbp(dailyCap)} daily cap</p></div>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {BOTS.map((b, i) => {
                const st = killed ? (b.name === "Guardian" ? "active" : "paused") : sel.paused ? (i < 2 ? "active" : "standby") : i < 6 ? "active" : "standby";
                return <span key={b.name} className={`rounded-full border px-2.5 py-1 text-xs font-extrabold ${st === "active" ? "border-[var(--green)]/60 text-[var(--green)]" : st === "paused" ? "border-[var(--red)]/60 text-[var(--red)]" : "border-white/20 text-[var(--muted)]"}`}>{b.name}: {st}</span>;
              })}
            </div>

            <div className="scroll-thin mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm font-semibold">
                <thead><tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  <th className="py-2 pr-2">Trade</th><th className="py-2 pr-2">Market</th><th className="py-2 pr-2">Stage</th><th className="py-2 pr-2">Paper P/L</th><th className="py-2 pr-2">Score</th><th className="py-2">State</th></tr></thead>
                <tbody>
                  {journeys.map((j) => (
                    <tr key={j.id} className={`border-b border-white/10 ${j.id === sel.id ? "text-[var(--gold2)]" : ""}`}>
                      <td className="py-2.5 pr-2"><button className="font-extrabold underline-offset-2 hover:underline" onClick={() => switchTrade(j.id)}>{j.name}</button></td>
                      <td className="py-2.5 pr-2">{j.market} {gbp(j.amount)}</td>
                      <td className="py-2.5 pr-2">{j.stageLabel || STAGES[j.stage]}</td>
                      <td className={`py-2.5 pr-2 ${j.pl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{signed(j.pl)}</td>
                      <td className="py-2.5 pr-2">{j.score}%</td>
                      <td className="py-2.5">{j.paused ? "Paused" : "Running"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" data-testid="uprm-kill-switch" onClick={killSwitch} className="inline-flex items-center gap-1.5 rounded-lg bg-[#8E1F1F] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#B02828]"><OctagonX size={15} /> Kill-Switch — pause all</button>
              <button onClick={resumeFleet} className={`${btnGold} inline-flex items-center gap-1.5`}><Play size={15} /> Resume Fleet</button>
            </div>
            <p className="mt-2.5 text-xs font-semibold text-[var(--muted)]">Kill-switch pauses every trade and bot except Guardian, and writes a feed event into each journey. Resume Fleet restores all of them.</p>
          </section>
        </main>

        <p className="mt-6 text-center text-xs font-semibold text-[var(--muted)]">
          Sync check: switch trade, pause, use a signal, fire a pad or hit the kill-switch — every stretched card and the floater read the same state. Tick #{tickCount} this session.
        </p>
      </div>

      {/* Shell owns this bar on signed-in pages. Standalone artifact keeps its own. */}
      {typeof window !== 'undefined' && window.parent !== window ? null : (
      <div className="fixed inset-x-0 bottom-0 z-40 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-3">
        <div className="mx-auto max-w-6xl rounded-2xl border border-[var(--gold)]/60 bg-[#08142A]/95 px-2 py-2 shadow-[0_-10px_40px_rgba(0,0,0,.6)] backdrop-blur sm:px-3 sm:py-2.5">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <span className="flex min-w-0 items-center gap-2 lg:max-w-[16rem] lg:shrink-0">
              <span className={`h-3 w-3 shrink-0 rounded-full ${sel.paused || killed ? "bg-[var(--amber)]" : "bg-[var(--gold)] blink"}`} />
              <span className="min-w-0">
                <b className="font-cond block truncate text-sm leading-none sm:text-base">{sel.name} · {sel.stageLabel || STAGES[sel.stage]}</b>
                <span className="text-[11px] font-bold text-[var(--muted)]">{sel.paused || killed ? "held" : "live"} · paper {signed(sel.pl)}</span>
              </span>
            </span>
            <div className="scroll-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain" aria-label="Control pad">
              <span className="flex shrink-0 items-center gap-1" aria-label="Bot pads">
                {BOTS.map((b, i) => {
                  const active = killed ? b.name === "Guardian" : sel.paused ? i < 2 : i < 6;
                  const Icon = b.icon;
                  return (
                    <button key={b.name} onClick={() => fireBot(b.name)} title={`${b.name} — ${b.role}. ${active ? "Active" : "Standby"}. Tap to fire.`}
                      aria-label={`Fire ${b.name}. ${b.role}. Currently ${active ? "active" : "standby"}`}
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg border transition ${active ? "border-[var(--gold)]/70 bg-[var(--gold)]/15 text-[var(--gold2)] hover:bg-[var(--gold)] hover:text-[#14100A]" : "border-white/15 bg-white/5 text-[var(--muted)] hover:border-[var(--gold)]"}`}>
                      <Icon size={16} />
                    </button>
                  );
                })}
              </span>
              <span className="mx-1 h-6 w-px shrink-0 bg-white/15" aria-hidden />
              <span className="flex shrink-0 items-center gap-1" aria-label="Desk controls">
                <OsNavLink path="/app/mailbox" className={padIconClass} aria-label={`Messages, ${unread} unread`} title={`Messages — ${unread} unread`}>
                  <Bell size={16} />
                  <span className="absolute -right-1 -top-1 grid min-h-[16px] min-w-[16px] place-items-center rounded-full bg-[#E11D48] px-1 text-[9px] font-black leading-none text-white">{unread > 99 ? "99+" : unread}</span>
                </OsNavLink>
                <OsNavLink path="/app/support" className={padIconClass} aria-label="Help" title="Help">
                  <LifeBuoy size={16} />
                </OsNavLink>
                <OsNavLink path="/app/mailbox" className={padIconClass} aria-label="Mailbox" title="Mailbox">
                  <Inbox size={16} />
                </OsNavLink>
                <OsNavLink path="/app/profile" className={padIconClass} aria-label="Profile" title="Profile">
                  <UserRound size={16} />
                </OsNavLink>
                <OsNavLink path="/app/admin" className={padIconClass} aria-label="Admin" title="Admin">
                  <ShieldCheck size={16} />
                </OsNavLink>
                <OsNavLink path="/app/station" className={padIconClass} aria-label="Command Center" title="Command Center">
                  <Gauge size={16} />
                </OsNavLink>
                <button type="button" onClick={openLaunchPad} className={padIconClass} aria-label="Launch Pad — open bot command" title="Launch Pad — open bot command without Command Center">
                  <AppWindow size={16} />
                </button>
              </span>
              <span className="ml-1 shrink-0 text-[11px] font-extrabold text-[var(--muted)]">{activeBots} active · {8 - activeBots} standby</span>
            </div>
            <span className="flex shrink-0 items-center gap-1.5 lg:order-last">
              <span className="rounded-full bg-white/10 px-2 py-1.5 text-[11px] font-extrabold sm:px-2.5 sm:text-xs">{tfc.toFixed(0)} avail · {tfcHeld.toFixed(0)} held · {tfcTotal.toFixed(0)} total</span>
              <FireIgnitionControl
                live={live}
                className="fire-ball grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-[var(--gold2)] bg-[radial-gradient(circle_at_35%_30%,#F6DE8B,var(--gold)_62%,#B8941F)] text-[#14100A] transition hover:scale-105 no-underline"
                onDemoIgnition={newIgnition}
              >
                <span className="flex flex-col items-center leading-none"><Flame size={15} strokeWidth={2.6} /><span className="text-[8px] font-extrabold tracking-widest">FIRE</span></span>
              </FireIgnitionControl>
              <button onClick={() => togglePause()} title={sel.paused ? "Resume this journey" : "Pause this journey"} aria-label={sel.paused ? "Resume journey" : "Pause journey"} className="inline-flex h-10 items-center gap-1 rounded-lg border border-white/20 bg-white/5 px-2.5 text-xs font-extrabold hover:border-[var(--gold)]">
                {sel.paused ? <Play size={14} /> : <Pause size={14} />}
                <span className="hidden sm:inline">{sel.paused ? "Resume" : "Pause"}</span>
              </button>
              <button onClick={killSwitch} title="Kill-switch — pause every trade except Guardian" aria-label="Kill-switch" className="inline-flex h-10 items-center gap-1 rounded-lg bg-[#8E1F1F] px-2.5 text-xs font-extrabold text-white hover:bg-[#B02828]">
                <OctagonX size={14} />
                <span className="hidden sm:inline">Kill-Switch</span>
              </button>
            </span>
          </div>
        </div>
      </div>
      )}

      {launchOpen ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#06101f]" role="dialog" aria-modal="true" aria-label="Launch Pad">
          <div className="flex items-center gap-3 border-b border-[var(--gold)]/40 px-3 py-2">
            <AppWindow size={16} className="text-[var(--gold)]" />
            <p className="text-xs font-extrabold tracking-wide text-[var(--gold2)]">LAUNCH PAD · BOT COMMAND</p>
            <button type="button" onClick={() => setLaunchOpen(false)} className="ml-auto rounded-lg border border-white/15 px-3 py-1.5 text-xs font-extrabold hover:border-[var(--gold)]">Close</button>
          </div>
          <iframe
            title="TradeFlow Launch Pad"
            src="/artifacts/tradeflow-trading-station/index.html"
            className="min-h-0 w-full flex-1 border-0 bg-[#06101f]"
            onLoad={(ev) => {
              if (!memberToken) return;
              ev.currentTarget.contentWindow?.postMessage(
                { type: "tradflow_member_auth", token: memberToken },
                window.location.origin,
              );
            }}
          />
        </div>
      ) : null}

      {/* ===== TradeFlow Pad panel ===== */}
      {padOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 pt-[max(1rem,var(--safe-area-inset-top))] pb-6" role="dialog" aria-modal="true" aria-label="TradeFlow Pad">
          <div className="flex min-h-full items-start justify-center px-3 sm:items-center">
            <div className={`${card} feed-in max-w-2xl p-4 sm:p-6`}>
              <div className="flex items-center gap-2">
                <h2 className="font-cond text-2xl font-extrabold uppercase tracking-wide">TradeFlow Pad</h2>
                <span className="rounded-full bg-[var(--gold)]/15 px-2 py-0.5 text-[11px] font-extrabold text-[var(--gold2)]">PAPER</span>
                <button aria-label="Close panel" onClick={() => setPadOpen(false)} className="ml-auto grid h-9 w-9 place-items-center rounded-lg border border-white/15 hover:border-[var(--gold)]"><X size={17} /></button>
              </div>
              <p className="mt-3 text-sm font-semibold text-[var(--muted)]">Fire any pad — its report lands in the {sel.name} feed and updates the Captain status line.</p>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {BOTS.map((b, i) => {
                  const active = killed ? b.name === "Guardian" : sel.paused ? i < 2 : i < 6;
                  const Icon = b.icon;
                  return (
                    <button key={b.name} onClick={() => fireBot(b.name)}
                      className={`rounded-2xl border p-3.5 text-left transition hover:border-[var(--gold)] ${active ? "border-[var(--gold)]/60 bg-[var(--gold)]/[.07]" : "border-white/10 bg-white/[.03]"}`}>
                      <Icon size={22} className="text-[var(--gold)]" />
                      <span className="font-cond mt-2 block text-base font-bold leading-tight">{b.name}</span>
                      <span className="block text-xs font-semibold text-[var(--muted)]">{b.role}</span>
                      <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${active ? "bg-[var(--green)]/20 text-[var(--green)]" : "bg-white/10 text-[var(--muted)]"}`}>{active ? "Active" : "Standby"}</span>
                    </button>
                  );
                })}
              </div>
              <button onClick={() => setPadOpen(false)} className={`${btnGold} mt-4`}>Done — back to {sel.name}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
