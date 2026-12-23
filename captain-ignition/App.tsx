import { useCallback, useEffect, useRef, useState } from "react";
import {
  Anchor, Bot, Coins, Flame, Lock, Unlock, ShieldCheck, Radar, LineChart,
  FlaskConical, ClipboardCheck, Wallet, ArrowDownToLine, RotateCcw, Send,
  Check, Loader2, Eye, Crosshair, Gauge, Trash2, LifeBuoy, Pause, Play,
  LayoutGrid, Command, Activity, X,
} from "lucide-react";
import { apiGet, apiPost } from "./api";
import { useMemberToken, waitForMemberToken } from "./memberBridge";
import {
  explainerStageForJourney,
  holdsPlacedFromJourney,
  journeyToAnswers,
  journeyToUiStep,
  mapLedger,
  type ApiJourney,
  type UiStep,
  type WalletPayload,
} from "./journeyUi";
import { StageExplainer, seenStageKey } from "./StageExplainer";
import { buildGuardianExplainer, buildStageExplainer } from "./stageExplainers";
import { ASSESSMENT_GATE, assessmentGate, stageIndex, stageLabel } from "./stageModel";
import { dayCardLabel, marketClosedLabel, nextOpenMessage, stageDisplay, waitingApprovalLabel, waitingDateLabel } from "./dayLabels";
import type { LedgerEntry } from "./types";

type Step = UiStep;
type Panel = "" | "pad" | "command" | "live";
type Held = { simulator: number; journey: number; safety: number };
type Answers = { market: string; amount: number; target: number; guardian: number };
type History = { market: string; amount: number; target: number; stage: string; when: string } | null;

/** Captain model: £1 = 100 TFC. pack_gbp → Stripe charge; tfc = credits. */
const PACKS = [
  { pack_gbp: 10, tfc: 1000, label: "1,000 TFC" },
  { pack_gbp: 20, tfc: 2000, label: "2,000 TFC" },
  { pack_gbp: 49, tfc: 4900, label: "Starter · 4,900", popular: true },
  { pack_gbp: 99, tfc: 9900, label: "Pro · 9,900" },
  { pack_gbp: 299, tfc: 29900, label: "Elite · 29,900" },
];
const DAYS = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"];
const STAGES = ["Ignition", "Market Scan", "Simulation", "Assessment", "TFC Holds", "Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Legacy/Cash-out"];
const FLEET = [
  { name: "Eyes Boat", role: "Scanning the water for movement", icon: Eye },
  { name: "Elite Tracker", role: "Tracking the strongest names", icon: Crosshair },
  { name: "Alpha Scanner", role: "Checking for an edge", icon: Radar },
  { name: "Simulator Bot", role: "Running your paper journey Day 1 to Day 5", icon: FlaskConical },
  { name: "Assessment Bot", role: "Scoring feasibility, GO / NO-GO", icon: ClipboardCheck },
];
const ALL_BOTS = [
  { name: "Eyes Boat", group: "Data", duty: "Scanning what is trading now", standby: false },
  { name: "Elite Tracker", group: "Data", duty: "Tracking elite wallet activity", standby: false },
  { name: "Alpha Scanner", group: "Data", duty: "Checking for an edge", standby: false },
  { name: "Journey Execution", group: "Execution", duty: "Runs the Day 1 to Day 5 paper journey", standby: false },
  { name: "Discipline Coach", group: "Protection", duty: "Keeps the plan, stops chasing", standby: false },
  { name: "Guardian", group: "Protection", duty: "Pauses at your drawdown threshold", standby: false },
  { name: "Simulator Bot", group: "Standby after Day 1", duty: "Woken to re-check the route", standby: true },
  { name: "Assessment Bot", group: "Standby after Day 1", duty: "Woken to re-score GO / NO-GO", standby: true },
];

/* Prototype scan data — PAPER/SIMULATOR only, not real live prices. */
const SCAN: Record<string, { items: { name: string; note: string; signal: number }[]; elite: string; win: string }> = {
  Crypto: {
    items: [
      { name: "BTC", note: "Most traded in the system right now", signal: 78 },
      { name: "ETH", note: "Strong follow-through behind BTC", signal: 71 },
      { name: "SOL", note: "Selling pressure easing, watch closely", signal: 64 },
    ],
    elite: "Elite wallets in the prototype feed are accumulating BTC on dips, trimming smaller alts.",
    win: "55–68%",
  },
  Forex: {
    items: [
      { name: "EUR/USD", note: "Most traded pair in the system right now", signal: 72 },
      { name: "GBP/USD", note: "Steady range, clean levels", signal: 68 },
      { name: "USD/JPY", note: "Momentum building, higher risk", signal: 61 },
    ],
    elite: "Elite wallets in the prototype feed are favouring EUR/USD longs, light on USD/JPY.",
    win: "52–64%",
  },
  Indices: {
    items: [
      { name: "S&P 500", note: "Most traded index in the system right now", signal: 74 },
      { name: "Nasdaq 100", note: "Tech leading, signal strengthening", signal: 70 },
      { name: "FTSE 100", note: "Quiet, defensive rotation", signal: 58 },
    ],
    elite: "Elite wallets in the prototype feed are adding to broad indices, avoiding single names.",
    win: "54–66%",
  },
};
const scanFor = (market: string) => SCAN[market] ?? {
  items: [
    { name: "BTC (Crypto)", note: "Eyes Boat's strongest movement across markets", signal: 76 },
    { name: "S&P 500 (Indices)", note: "Second strongest, steadier route", signal: 71 },
    { name: "EUR/USD (Forex)", note: "Cleanest range in the system", signal: 66 },
  ],
  elite: "Elite wallets in the prototype feed are concentrated in BTC and broad indices today.",
  win: "54–67%",
};

const gbp = (n: number) => `£${Number.isInteger(n) ? n : n.toFixed(2)}`;
const nowTime = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function selectedJourneyQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("journey");
    const stored = window.localStorage.getItem("tradeflow_selected_journey");
    const id = fromUrl || stored;
    return id ? `?journey=${encodeURIComponent(id)}` : "";
  } catch {
    return "";
  }
}

function feasibility(amount: number, target: number) {
  const r = amount > 0 ? target / amount : 1;
  if (r > 1) return { label: "Unrealistic", score: 24, color: "var(--bad)", note: "Target is above the amount. The Captain requires a re-plan. The total score stays below the 68% gate." };
  if (r <= 0.25) return { label: "Possible", score: 88, color: "var(--good)", note: "A modest target against this deployment. Still not guaranteed — markets move, and the Guardian can stop the journey early." };
  if (r <= 0.6) return { label: "Tight", score: 68, color: "var(--warn)", note: "Plan feasibility is only half the score. Market strength from the scan can still move the total." };
  return { label: "Unrealistic", score: 40, color: "var(--bad)", note: "That return on this deployment is a tight plan. Keep scanning can still change the market half of the score." };
}

export default function App() {
  const token = useMemberToken();
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [journeys, setJourneys] = useState<Array<ApiJourney & { name?: string; letter?: string }>>([]);
  const [abandonedJourneys, setAbandonedJourneys] = useState<Array<{
    id: string;
    label: string;
    market?: string | null;
    amount_gbp?: number | null;
    target_return_gbp?: number | null;
    stage_label?: string;
    abandoned_at?: string | null;
  }>>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteTyped, setDeleteTyped] = useState("");
  const [holdsByJourney, setHoldsByJourney] = useState<Record<string, number>>({});
  const [heldTotalAll, setHeldTotalAll] = useState(0);
  const [confirmNew, setConfirmNew] = useState<null | {
    message: string;
    savedId: string;
    savedName: string;
    nextName: string;
  }>(null);
  const [syncing, setSyncing] = useState(false);
  const autoIgniteDone = useRef(false);
  const journeyIdRef = useRef<string | null>(null);
  const stepRef = useRef<Step>("idle");

  const [available, setAvailable] = useState(0);
  const [walletHeld, setWalletHeld] = useState(0);
  const [held, setHeld] = useState<Held>({ simulator: 0, journey: 0, safety: 0 });
  const [simPreview, setSimPreview] = useState(false);
  const [simDayIndex, setSimDayIndex] = useState(0);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [step, setStep] = useState<Step>("idle");
  journeyIdRef.current = journeyId;
  stepRef.current = step;
  const [answers, setAnswers] = useState<Answers>({ market: "", amount: 0, target: 0, guardian: 15 });
  const [currentStage, setCurrentStage] = useState("ignition");
  const [assessmentScore, setAssessmentScore] = useState(0);
  const [planScore, setPlanScore] = useState<number | null>(null);
  const [marketScore, setMarketScore] = useState<number | null>(null);
  const [gateStatus, setGateStatus] = useState("hold");
  const [approvalExpiresAt, setApprovalExpiresAt] = useState<string | null>(null);
  const [dayDates, setDayDates] = useState<Array<string | null>>([null, null, null, null, null]);
  const [legacyDate, setLegacyDate] = useState<string | null>(null);
  const [explainerRepeat, setExplainerRepeat] = useState(false);
  const [holdsPlaced, setHoldsPlaced] = useState(false);
  const [fleetDone, setFleetDone] = useState(0);
  const [customMode, setCustomMode] = useState<"" | "amount" | "target">("");
  const [customValue, setCustomValue] = useState("");
  const [notice, setNotice] = useState("");
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState("");
  const [approveOk, setApproveOk] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [paperNotice, setPaperNotice] = useState(
    "PAPER / SIMULATOR — prototype market scan, not live exchange prices. TFC packs use Stripe test mode.",
  );
  const [paused, setPaused] = useState(false);
  const [firePaused, setFirePaused] = useState(false);
  const [panel, setPanel] = useState<Panel>("");
  const [scanTick, setScanTick] = useState(0);
  const [dayIndex, setDayIndex] = useState(0); // 0 Day 1 … 4 Day 5, 5 Legacy/Cash-out
  const [history, setHistory] = useState<History>(null);
  const [killSwitch, setKillSwitch] = useState(false);
  const [botOn, setBotOn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(ALL_BOTS.map((b) => [b.name, !b.standby])),
  );
  const [confirmAbandon, setConfirmAbandon] = useState(false);

  const chatRef = useRef<HTMLDivElement>(null);
  const walletRef = useRef<HTMLDivElement>(null);

  const applyWallet = useCallback((w: WalletPayload) => {
    setAvailable(Number(w.available ?? 0));
    const nextHeld = Number(w.held ?? 0);
    setWalletHeld(nextHeld);
    setLedger(mapLedger(w.ledger));
  }, []);

  const hydrateJourney = useCallback((j: ApiJourney) => {
    setJourneyId(j.id);
    const mapped = journeyToAnswers(j);
    setAnswers({ market: mapped.market, amount: mapped.amount, target: mapped.target, guardian: mapped.guardian });
    setCurrentStage(String(j.current_stage || "ignition"));
    setAssessmentScore(Number(j.assessment_score ?? mapped.score ?? 0));
    setPlanScore(j.plan_score == null ? null : Number(j.plan_score));
    setMarketScore(j.market_score == null ? null : Number(j.market_score));
    setGateStatus(String(j.gate_status || "hold"));
    setApprovalExpiresAt(j.approval_expires_at || null);
    setDayDates([j.day1_date || null, j.day2_date || null, j.day3_date || null, j.day4_date || null, j.day5_date || null]);
    setLegacyDate(j.legacy_date || null);
    setStep(journeyToUiStep(j));
    setPaused(j.status === "paused");
    setHoldsPlaced(holdsPlacedFromJourney(j));
    const stage = String(j.current_stage || "ignition");
    const dayMap: Record<string, number> = { monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, legacy_uprm: 5 };
    if (stage in dayMap) setDayIndex(dayMap[stage]);
    else setDayIndex(0);
    setSimPreview(false);
    try {
      const key = seenStageKey(j.id, stage);
      const seen = window.sessionStorage.getItem(key) === "1";
      setExplainerRepeat(seen || j.status === "paused");
      window.sessionStorage.setItem(key, "1");
    } catch {
      setExplainerRepeat(j.status === "paused");
    }
    if ((j.scan_result as { items?: unknown[] })?.items?.length) setScanTick(3);
    else setScanTick(0);
  }, []);

  const syncProduction = useCallback(async () => {
    if (!token) return;
    setSyncing(true);
    try {
      const [ctx, wallet] = await Promise.all([
        apiGet<{
          journey: ApiJourney | null;
          journeys?: Array<ApiJourney & { name?: string; letter?: string }>;
          abandoned_journeys?: Array<{
            id: string;
            label: string;
            market?: string | null;
            amount_gbp?: number | null;
            target_return_gbp?: number | null;
            stage_label?: string;
            abandoned_at?: string | null;
          }>;
          holds_by_journey?: Record<string, number>;
          held_total_tfc?: number;
          holds_breakdown?: { simulator?: number; journey?: number; safety?: number; total?: number };
          journey_holds_breakdown?: { simulator?: number; journey?: number; safety?: number; total?: number };
          profile?: { display_name?: string };
          pause_new_fire?: boolean;
        }>(`/api/captain/context${selectedJourneyQuery()}`, token),
        apiGet<WalletPayload>("/api/tfc/wallet", token),
      ]);
      applyWallet(wallet);
      setFirePaused(Boolean(ctx.pause_new_fire));
      setJourneys(ctx.journeys ?? []);
      setAbandonedJourneys(ctx.abandoned_journeys ?? []);
      setHoldsByJourney(ctx.holds_by_journey ?? {});
      setHeldTotalAll(Number(ctx.held_total_tfc ?? wallet.held ?? 0));
      const breakdown = ctx.journey_holds_breakdown ?? ctx.holds_breakdown;
      setHeld({
        simulator: Number(breakdown?.simulator ?? 0),
        journey: Number(breakdown?.journey ?? 0),
        safety: Number(breakdown?.safety ?? 0),
      });
      if (ctx.journey) {
        hydrateJourney(ctx.journey);
        try { window.localStorage.setItem("tradeflow_selected_journey", ctx.journey.id); } catch { /* ignore */ }
      }
      else if (!journeyIdRef.current && stepRef.current === "idle") {
        // Avoid racing an in-flight FIRE/ignite that already advanced the wizard.
        setStep("idle");
        setJourneyId(null);
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "desk_sync_failed");
    } finally {
      setSyncing(false);
    }
  }, [token, applyWallet, hydrateJourney]);

  useEffect(() => {
    void syncProduction();
  }, [syncProduction]);

  useEffect(() => {
    if (!token || autoIgniteDone.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("ignite") !== "1") return;
    autoIgniteDone.current = true;
    if (params.get("create_new") === "1") void startConfirmedNewJourney();
    else void fire();
  }, [token]);

  const heldTotal = walletHeld;
  const walletTotal = available + walletHeld;
  const holdCopy = `${held.simulator} simulator / ${held.journey} journey / ${held.safety} safety`;
  const split = {
    simulator: Math.round(answers.amount * 0.1),
    journey: Math.round(answers.amount * 0.7),
    safety: answers.amount - Math.round(answers.amount * 0.1) - Math.round(answers.amount * 0.7),
  };
  const feas = feasibility(answers.amount, answers.target);
  const gate = assessmentGate(assessmentScore || feas.score);
  const explainerStage = currentStage || "ignition";
  const stageCopy = buildStageExplainer({
    stage: explainerStage,
    amount: answers.amount,
    target: answers.target,
    guardian: answers.guardian,
    score: assessmentScore || feas.score,
    planScore: planScore ?? undefined,
    marketScore: marketScore ?? undefined,
    gateStatus,
    approvalExpiresAt,
    day1Date: dayDates[0],
    market: answers.market,
    held: walletHeld,
    available,
  });
  const guardianCopy = buildGuardianExplainer({
    stage: explainerStage,
    amount: answers.amount,
    target: answers.target,
    guardian: answers.guardian,
    score: assessmentScore || feas.score,
  });
  // Starter fee preview (server recalculates with wallet tier on hold)
  const feePreview = Math.max(500, Math.round(answers.amount * 0.1 * 100));
  const requiredPreview = feePreview + 500;
  const shortfall = Math.max(0, requiredPreview - available);
  const scan = scanFor(answers.market);

  /* timeline position */
  const activeStage = stageIndex(currentStage);
  const journeyActive = step !== "idle";
  const statusLine = paused
    ? `Paused at ${STAGES[activeStage]} — your place is saved. Resume whenever you're ready.`
    : killSwitch
      ? "Kill-switch on (prototype) — fleet held. Turn it off in Command Center to resume."
      : step === "idle" ? "Standing by — press FIRE to ignite a journey."
      : step === "market" ? "Ignition — Captain is asking what you're trading with today."
      : step === "scan" ? (scanTick >= 3 ? "Market Scan complete — here's what is trading in the system." : "Eyes Boat scanning what is trading now…")
      : step === "amount" ? "Market Scan in — Captain is setting this week's deployment."
      : step === "target" ? "Captain is checking your target against the scan."
      : step === "guardian" ? "Guardian threshold being set before simulation."
      : step === "permission" ? "Waiting for your permission to wake Simulator Bot & Eyes Boat."
      : step === "declined" ? "Fleet asleep — no TFC moved. Wake them when ready."
      : step === "fleet" ? (fleetDone >= 4 ? "Assessment Bot scoring feasibility, GO / NO-GO…" : "Simulator Bot running your paper journey Day 1 to Day 5…")
      : holdsPlaced
        ? dayIndex >= 5 ? "Legacy/Cash-out — journey complete, results banked to your record." : `${STAGES[5 + dayIndex]} — paper journey running, daily cap ${gbp(split.journey / 5)}, Guardian at ${answers.guardian}%.`
        : gateStatus === "awaiting_approval"
          ? "Assessment gate OPEN AWAITING APPROVAL — approve within 12 hours. Trading does not start until you approve."
          : "Assessment HOLD — Date set when gate opens. Keep scanning, pause, or re-plan.";

  /* ---------- market scan animation ---------- */
  useEffect(() => {
    if (step !== "scan" || paused || scanTick >= 3) return;
    const t = setTimeout(() => setScanTick((n) => Math.min(3, n + 1)), 800);
    return () => clearTimeout(t);
  }, [step, paused, scanTick]);

  /* ---------- fleet animation ---------- */
  useEffect(() => {
    if (step !== "fleet" || paused || killSwitch) return;
    const iv = setInterval(() => {
      setFleetDone((d) => {
        if (d >= FLEET.length) {
          clearInterval(iv);
          setTimeout(() => {
            setCurrentStage("assessment");
            setStep("result");
          }, 650);
          return d;
        }
        return d + 1;
      });
    }, 750);
    return () => clearInterval(iv);
  }, [step, paused, killSwitch]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" });
  }, [step, fleetDone, holdsPlaced, ledger.length, scanTick, panel]);

  async function buyPack(pack: number) {
    if (!token) {
      setNotice("Sign in on TradeFlow OS — member session required.");
      return;
    }
    try {
      const res = await apiPost<{ url?: string }>("/api/tfc/checkout", token, { pack_gbp: pack });
      if (res.url) {
        (window.top ?? window).location.assign(res.url);
        return;
      }
      setNotice("Checkout could not start — Stripe test mode may be misconfigured.");
    } catch (e) {
      const err = e as { body?: { error?: string } };
      setNotice(err.body?.error === "stripe_not_configured" ? "Stripe test keys not set on server." : String((e as Error).message));
    }
  }

  async function withdraw() {
    if (!token || available <= 0) return;
    try {
      await apiPost("/api/tfc/withdraw-unused", token);
      await syncProduction();
      setNotice("Unused TFC withdrawal recorded — test-mode Stripe refund flow.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "withdraw_failed");
    }
  }

  async function pauseJourney() {
    if (!token || !journeyId) {
      setPaused(true);
      return;
    }
    try {
      const res = await apiPost<{ journey: ApiJourney }>(`/api/captain/journeys/${journeyId}/pause`, token);
      if (res.journey) hydrateJourney(res.journey);
      setPaused(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "pause_failed");
    }
  }

  async function resumeJourney() {
    if (!token || !journeyId) {
      setPaused(false);
      return;
    }
    try {
      const res = await apiPost<{ journey: ApiJourney }>(`/api/captain/journeys/${journeyId}/resume`, token);
      if (res.journey) hydrateJourney(res.journey);
      setPaused(false);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "resume_failed");
    }
  }

  async function fire() {
    let active = token;
    if (!active) {
      setNotice("Connecting your TradeFlow session…");
      active = await waitForMemberToken();
    }
    if (!active) {
      setNotice("Sign in on TradeFlow OS — member session was not received. Reload and try FIRE again.");
      return;
    }
    if (firePaused) {
      setNotice("New FIRE is temporarily paused by TradeFlow admin. Existing journeys are unaffected. Try again once the pause is lifted.");
      return;
    }
    try {
      const res = await apiPost<{ journey: ApiJourney }>("/api/captain/ignite", active, {});
      hydrateJourney(res.journey);
      setStep("market");
      setCurrentStage("ignition");
      setPaused(false);
      setExplainerRepeat(false);
      setNotice("");
      try { window.localStorage.setItem("tradeflow_selected_journey", res.journey.id); } catch { /* ignore */ }
    } catch (e) {
      const err = e as { body?: { error?: string; message?: string; saved_journey?: { id: string; name: string; current_stage: string }; next_journey_name?: string } };
      if (err.body?.error === "confirm_new_journey" && err.body.saved_journey) {
        setConfirmNew({
          message: err.body.message || `${err.body.saved_journey.name} is saved. Start ${err.body.next_journey_name || "a new journey"}?`,
          savedId: err.body.saved_journey.id,
          savedName: err.body.saved_journey.name,
          nextName: err.body.next_journey_name || "Journey B",
        });
        return;
      }
      setNotice(e instanceof Error ? e.message : "ignite_failed");
      return;
    }
    document.getElementById("captain")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function startConfirmedNewJourney() {
    if (!token) return;
    try {
      const res = await apiPost<{ journey: ApiJourney }>("/api/captain/ignite", token, { create_new: true });
      setConfirmNew(null);
      hydrateJourney(res.journey);
      setStep("market");
      setCurrentStage("ignition");
      setPaused(false);
      setExplainerRepeat(false);
      setNotice("");
      try { window.localStorage.setItem("tradeflow_selected_journey", res.journey.id); } catch { /* ignore */ }
      await syncProduction();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "ignite_failed");
    }
  }

  async function resumeSavedFromConfirm() {
    if (!token || !confirmNew) return;
    try {
      const res = await apiPost<{ journey: ApiJourney }>(`/api/captain/journeys/${confirmNew.savedId}/resume`, token);
      setConfirmNew(null);
      if (res.journey) hydrateJourney(res.journey);
      try { window.localStorage.setItem("tradeflow_selected_journey", confirmNew.savedId); } catch { /* ignore */ }
      setPaused(false);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "resume_failed");
    }
  }

  async function answerMarket(m: string) {
    if (!token || !journeyId) return;
    setAnswers((a) => ({ ...a, market: m }));
    setScanTick(0);
    setStep("scan");
    setCurrentStage("market_scan");
    setExplainerRepeat(false);
    try {
      await apiPost("/api/captain/advance", token, {
        action: "market",
        market: m.toLowerCase(),
        journey_id: journeyId,
      });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "market_scan_failed");
    }
  }
  function continueAfterScan() {
    if (!(answers.amount > 0)) {
      setStep("amount");
      return;
    }
    if (!(answers.target > 0)) {
      setStep("target");
      return;
    }
    if (!(assessmentScore > 0)) {
      setStep("guardian");
      return;
    }
    const score = assessmentScore || feasibility(answers.amount, answers.target).score;
    setAssessmentScore(score);
    setCurrentStage("assessment");
    setExplainerRepeat(false);
    setStep(assessmentGate(score).pass ? "permission" : "result");
  }
  function answerAmount(n: number) { setAnswers((a) => ({ ...a, amount: n })); setCustomMode(""); setStep("target"); }
  function answerTarget(n: number) { setAnswers((a) => ({ ...a, target: n })); setCustomMode(""); setStep("guardian"); setExplainerRepeat(false); }
  async function answerGuardian(n: number) {
    if (!token || !journeyId) return;
    setAnswers((a) => ({ ...a, guardian: n }));
    setCurrentStage("assessment");
    setExplainerRepeat(false);
    try {
      const res = await apiPost<{ journey?: ApiJourney; score?: { total?: number; pass?: boolean } }>("/api/captain/advance", token, {
        action: "answers",
        journey_id: journeyId,
        amount_gbp: answers.amount,
        target_return_gbp: answers.target,
        guardian_threshold: n,
      });
      if (res.journey) hydrateJourney(res.journey);
      const score = Number(res.journey?.assessment_score ?? res.score?.total ?? 0);
      setAssessmentScore(score);
      setStep(assessmentGate(score).pass ? "permission" : "result");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "assessment_failed");
    }
  }

  function submitCustom() {
    const n = Math.round(Number(customValue));
    if (!n || n <= 0) { setNotice("Enter an amount above £0."); return; }
    setCustomValue("");
    if (customMode === "amount") answerAmount(n); else answerTarget(n);
  }

  async function keepScanning() {
    if (!token || !journeyId) return;
    try {
      const res = await apiPost<{ journey?: ApiJourney; score?: { plan?: number; market?: number; total?: number } }>(
        `/api/captain/journeys/${journeyId}/keep-scan`,
        token,
      );
      if (res.journey) hydrateJourney(res.journey);
      setNotice(
        `Scan updated. Plan ${res.score?.plan ?? res.journey?.plan_score ?? "—"}% · market ${res.score?.market ?? res.journey?.market_score ?? "—"}% · total ${res.score?.total ?? res.journey?.assessment_score ?? "—"}%.`,
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "keep_scan_failed");
    }
  }

  async function pauseHold() {
    if (!token || !journeyId) return;
    try {
      const res = await apiPost<{ journey?: ApiJourney }>(`/api/captain/journeys/${journeyId}/pause-scan`, token);
      if (res.journey) hydrateJourney(res.journey);
      setPaused(true);
      setNotice("Journey paused. Keep scanning is off. Dates stay unset until the gate opens.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "pause_failed");
    }
  }

  function approvePlainError(e: unknown): string {
    const err = e as { body?: { error?: string; message?: string }; message?: string };
    if (err.body?.message) return err.body.message;
    const code = err.body?.error || "";
    const map: Record<string, string> = {
      not_at_assessment: "This journey is not ready for approval yet. Wait for the Assessment card, then retry.",
      gate_not_awaiting_approval: "The gate is not open for approval. Keep scanning until the score is 68% or higher.",
      score_below_gate: "The score is under 68%. Keep scanning or re-plan before approving.",
      score_expired: "The assessment score expired. Keep scanning for a fresh score, then approve.",
      approval_expired: "The 12-hour approval window closed. Keep scanning for a fresh score, then approve.",
      insufficient_tfc: "Not enough TFC to lock holds. Buy a pack, then retry Approve.",
      fire_paused: "New FIRE is paused by TradeFlow admin. Existing journeys keep running.",
      journey_forbidden: "This journey is not on your account.",
      invalid_session: "Sign in again, then retry Approve.",
    };
    return map[code] || err.message || "Approval failed. Retry Approve gate / lock holds.";
  }

  async function placeHolds() {
    if (approving || holdsPlaced) return;
    if (!token) {
      setApproveError("Sign in on TradeFlow OS, then retry Approve gate / lock holds.");
      return;
    }
    if (!journeyId) {
      setApproveError("Journey id missing. Reload Trade Journey, then retry Approve.");
      return;
    }
    if (available < requiredPreview) {
      setApproveError(`Not enough TFC to lock holds. Need ${requiredPreview} TFC (fee + FIRE buffer). Buy a pack, then retry.`);
      setNotice("Insufficient TFC — buy a pack below. Journey pauses at TFC holds until funded.");
      return;
    }
    setApproving(true);
    setApproveError("");
    setApproveOk("");
    try {
      const res = await apiPost<{ journey?: ApiJourney; holds?: Record<string, number> }>(
        `/api/captain/journeys/${journeyId}/approve`,
        token,
      );
      if (res.journey) hydrateJourney(res.journey);
      setHoldsPlaced(true);
      setDayIndex(0);
      setCurrentStage("monday");
      setExplainerRepeat(false);
      setHistory({
        market: answers.market,
        amount: answers.amount,
        target: answers.target,
        stage: "Gate approved — Day 1 dated",
        when: new Date().toLocaleDateString(),
      });
      const ok = "Gate approved. TFC holds locked on this journey. Day 1 date written. Wallet updated from server ledger.";
      setApproveOk(ok);
      setNotice(ok);
      await syncProduction();
    } catch (e) {
      const err = e as { body?: { error?: string; needs_pack?: boolean; journey?: ApiJourney; message?: string } };
      const plain = approvePlainError(e);
      setApproveError(plain);
      if (err.body?.error === "insufficient_tfc") {
        if (err.body.journey) hydrateJourney(err.body.journey);
        setPaused(true);
        setNotice(plain);
        return;
      }
      if (err.body?.error === "fire_paused") {
        setFirePaused(true);
        setNotice(plain);
        return;
      }
      setNotice(plain);
    } finally {
      setApproving(false);
    }
  }

  function rememberJourney(stage: string) {
    if (answers.market) {
      setHistory({ market: answers.market, amount: answers.amount, target: answers.target, stage, when: new Date().toLocaleDateString() });
    }
  }

  function releaseHolds() {
    if (!holdsPlaced) return;
    setNotice("To release holds, abandon the journey or complete the week — balances follow server ledger.");
  }

  function startAgain() {
    rememberJourney(holdsPlaced ? "Holds released to re-plot" : "Re-plotted before holds");
    releaseHolds();
    setHoldsPlaced(false);
    setDayIndex(0);
    setPaused(false);
    setAnswers({ market: "", amount: 0, target: 0, guardian: 15 });
    setCurrentStage("ignition");
    setAssessmentScore(0);
    setExplainerRepeat(false);
    setCustomMode("");
    setStep("market");
    setNotice("");
    document.getElementById("captain")?.scrollIntoView({ behavior: "smooth" });
  }

  async function abandonJourney() {
    const id = journeyId;
    if (token && id) {
      try {
        await apiPost(`/api/captain/journeys/${id}/abandon`, token);
      } catch (e) {
        const err = e as { message?: string; body?: { message?: string; error?: string } };
        setConfirmAbandon(false);
        setNotice(err.body?.message || err.message || "abandon_failed");
        return;
      }
    }
    rememberJourney("Journey abandoned — ledger kept");
    releaseHolds();
    setHoldsPlaced(false);
    setDayIndex(0);
    setPaused(false);
    setConfirmAbandon(false);
    setAnswers({ market: "", amount: 0, target: 0, guardian: 15 });
    setCurrentStage("ignition");
    setAssessmentScore(0);
    setExplainerRepeat(false);
    setCustomMode("");
    setJourneyId(null);
    setStep("idle");
    try {
      if (id && window.localStorage.getItem("tradeflow_selected_journey") === id) {
        window.localStorage.removeItem("tradeflow_selected_journey");
      }
    } catch { /* ignore */ }
    setNotice("Journey abandoned. Holds released. Hidden from the UPRM timeline. History kept — delete it from Abandoned journeys if you want.");
    if (token) await syncProduction();
  }

  const liveAdvanceBlocked = nextOpenMessage(dayIndex, dayDates, legacyDate);

  async function advanceDay() {
    if (dayIndex >= 5) return;
    if (liveAdvanceBlocked) {
      setNotice(liveAdvanceBlocked);
      return;
    }
    if (!token || !journeyId) return;
    const next = dayIndex + 1;
    const nextStage = next >= 5 ? "legacy_uprm" : ["monday", "tuesday", "wednesday", "thursday", "friday"][next];
    try {
      const res = await apiPost<{ journey?: ApiJourney; message?: string }>("/api/captain/advance", token, {
        action: "advance_day",
        stage: nextStage,
        journey_id: journeyId,
      });
      if (res.journey) hydrateJourney(res.journey);
      setExplainerRepeat(false);
      await syncProduction();
      setNotice(next >= 5 ? "Legacy/Cash-out date reached. Holds stay locked until settlement." : `${STAGES[5 + next]} is open.`);
    } catch (e) {
      const err = e as { message?: string; body?: { message?: string } };
      setNotice(err.body?.message || err.message || liveAdvanceBlocked || "Advance blocked.");
    }
  }

  function previewSimulationDay() {
    if (simDayIndex >= 5) return;
    const next = simDayIndex + 1;
    setSimPreview(true);
    setSimDayIndex(next);
    setNotice(
      next >= 5
        ? "SIMULATION only — live stage, Legacy bank, and holds are unchanged."
        : `SIMULATION Day ${next + 1} preview. Live stage stays on ${STAGES[5 + dayIndex]}. Holds stay locked.`,
    );
  }

  async function resetPrototype() {
    setConfirmReset(false);
    setNotice("Refresh from server — wallet and journey state come from Supabase.");
    await syncProduction();
  }

  const stepIndex = ["market", "scan", "amount", "target", "guardian", "permission"].indexOf(step);
  const suggestedPack = PACKS.find((p) => p.tfc >= shortfall) ?? PACKS[2];
  const afterScan = ["amount", "target", "guardian", "permission", "declined", "fleet", "result"].includes(step);
  const greetingHistory = history
    ? `Good to see you back. From your saved record: last journey was ${gbp(history.amount)} on ${history.market}, targeting +${gbp(history.target)} — ${history.stage.toLowerCase()} (${history.when}). Wallet: ${available} TFC available${heldTotal ? `, ${heldTotal} held` : ""}. The bots are equipped with that history.`
    : ledger.length > 0
      ? `From your saved prototype record: ${available} TFC available${heldTotal ? `, ${heldTotal} held` : ""}, ${ledger.length} ledger movement${ledger.length === 1 ? "" : "s"} so far. No completed journey on record yet.`
      : "This is our first journey together — no trading history on record yet, so we build it from here, paper first.";

  return (
    <div
      data-safe-area-inset-root
      className="min-h-screen overflow-x-clip bg-[var(--navy)] pb-36 text-[var(--ink)]"
      style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)" }}
    >
      {/* header */}
      <header
        data-safe-area-sticky-top
        className="sticky z-20 border-b border-[var(--line)] bg-[var(--navy)]/95 backdrop-blur"
        style={{ top: "var(--safe-area-inset-top)" }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--gold)] text-[var(--navy)]"><Anchor size={20} strokeWidth={2.6} /></span>
            <span className="font-display text-lg font-black tracking-tight">TradeFlow <span className="text-[var(--gold)]">OS</span></span>
          </div>
          <a
            href="/dashboard-preview"
            data-testid="captain-save-exit"
            className="rounded-full border border-white/20 px-3 py-1.5 text-xs font-extrabold text-[var(--muted)] hover:border-[var(--gold)] hover:text-[var(--gold)]"
          >
            Save &amp; exit → UPRM
          </a>
          <span className="rounded-full border border-[var(--gold)] px-2.5 py-1 text-[11px] font-extrabold tracking-widest text-[var(--gold)]">PAPER / SIMULATOR</span>
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold tracking-widest text-[var(--muted)]">TFC PROTOTYPE CHECKOUT</span>
          <div className="ml-auto flex items-center gap-2 rounded-full bg-[var(--navy-3)] px-3.5 py-1.5">
            <Coins size={16} className="text-[var(--gold)]" />
            <span className="font-display text-base font-black" data-testid="captain-wallet-available">{available} TFC</span>
            <span className="text-xs font-bold text-[var(--muted)]" data-testid="captain-wallet-held">{heldTotal} held · {holdCopy}</span>
            <span className="text-xs font-bold text-[var(--muted)]" data-testid="captain-wallet-total">{walletTotal} total</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        {/* ignition + wallet */}
        <section className="grid gap-5 pt-6 lg:grid-cols-[1fr_1.15fr]">
          <div className="rise rounded-3xl border border-[var(--line)] bg-gradient-to-b from-[var(--navy-3)] to-[var(--navy-2)] p-6 text-center sm:p-8">
            <h1 className="font-display text-[clamp(1.7rem,5vw,2.6rem)] font-black leading-tight">
              Captain Ignition
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm font-medium leading-relaxed text-[var(--muted)]">
              Press FIRE and the Captain — TradeFlow Live Bot — will talk you through this week's paper journey, step by step.
            </p>
            <button
              type="button"
              data-testid="captain-fire-ignition"
              onClick={() => void fire()}
              aria-label="Start new journey"
              className="fire-pulse group mx-auto mt-7 flex h-44 w-44 flex-col items-center justify-center rounded-full border-4 border-[var(--gold-2)] bg-gradient-to-b from-[#e8c85a] to-[var(--gold)] text-[var(--navy)] transition-transform active:scale-95 sm:h-52 sm:w-52"
            >
              <Flame size={44} strokeWidth={2.4} className="transition-transform group-hover:scale-110" />
              <span className="font-display text-4xl font-black tracking-tight">FIRE</span>
              <span className="text-[11px] font-extrabold tracking-[0.25em]">START NEW JOURNEY</span>
            </button>
            {journeys.length > 0 ? (
              <button
                type="button"
                data-testid="captain-resume-saved"
                onClick={() => {
                  const saved = journeys.find((j) => j.status === "paused") || journeys[0];
                  if (!saved) return;
                  void (async () => {
                    if (!token) return;
                    const res = await apiPost<{ journey: ApiJourney }>(`/api/captain/journeys/${saved.id}/resume`, token);
                    if (res.journey) hydrateJourney(res.journey);
                    try { window.localStorage.setItem("tradeflow_selected_journey", saved.id); } catch { /* ignore */ }
                  })();
                }}
                className="mx-auto mt-4 rounded-full border border-[var(--gold)] px-4 py-2 text-xs font-extrabold text-[var(--gold)]"
              >
                Resume {journeys.find((j) => j.status === "paused")?.name || journeys[0]?.name || "saved journey"}
              </button>
            ) : null}
            {confirmNew ? (
              <div data-testid="captain-fire-confirm" className="mx-auto mt-4 max-w-md rounded-2xl border border-[var(--gold)]/50 bg-[var(--navy)] p-4 text-left">
                <p className="text-sm font-extrabold text-[var(--ink)]">{confirmNew.message}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" data-testid="captain-start-next-journey" onClick={() => void startConfirmedNewJourney()} className="rounded-full bg-[var(--gold)] px-4 py-2 text-xs font-black text-[var(--navy)]">
                    Start {confirmNew.nextName}
                  </button>
                  <button type="button" data-testid="captain-confirm-resume" onClick={() => void resumeSavedFromConfirm()} className="rounded-full border border-[var(--gold)] px-4 py-2 text-xs font-extrabold text-[var(--gold)]">
                    Resume {confirmNew.savedName}
                  </button>
                  <button type="button" data-testid="captain-confirm-cancel" onClick={() => setConfirmNew(null)} className="rounded-full bg-white/10 px-4 py-2 text-xs font-extrabold">
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
            {firePaused ? (
              <p className="mx-auto mt-4 max-w-sm rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs font-extrabold text-rose-200">
                New FIRE is paused by TradeFlow admin. Existing journeys keep running.
              </p>
            ) : null}
            {notice ? (
              <p data-testid="captain-fire-notice" className="mx-auto mt-4 max-w-sm rounded-xl bg-[var(--gold)]/15 px-3 py-2 text-xs font-extrabold text-[var(--gold-2)] [overflow-wrap:anywhere]" role="status">
                {notice}
              </p>
            ) : null}
            {abandonedJourneys.length ? (
              <div data-testid="captain-abandoned-section" className="mx-auto mt-5 max-w-md rounded-2xl border border-white/15 bg-[var(--navy)] p-4 text-left">
                <p className="text-xs font-black tracking-widest text-[var(--gold)]">ABANDONED JOURNEYS</p>
                <p className="mt-1 text-xs font-semibold text-[var(--muted)]">Hidden from the main timeline. Delete only if you want them gone from your view. TFC ledger stays.</p>
                <div className="mt-3 grid gap-3">
                  {abandonedJourneys.map((row) => (
                    <article key={row.id} className="rounded-xl border border-white/10 bg-white/[.04] p-3">
                      <p className="text-sm font-extrabold">{row.label}</p>
                      <p className="mt-1 text-xs font-semibold text-[var(--muted)]">
                        {String(row.market || "scan")} · £{Number(row.amount_gbp || 0).toFixed(2)} · target +£{Number(row.target_return_gbp || 0).toFixed(2)} · {row.stage_label || "stage"} · {row.abandoned_at ? new Date(row.abandoned_at).toLocaleString() : "date unknown"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" data-testid="captain-delete-abandoned" className="rounded-full bg-[var(--bad)] px-3 py-1.5 text-xs font-black text-[var(--navy)]" onClick={() => { setDeleteId(row.id); setDeleteTyped(""); }}>
                          Delete permanently
                        </button>
                        <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold" onClick={() => { setDeleteId(null); setDeleteTyped(""); setNotice("Abandoned journey kept."); }}>
                          Keep abandoned
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                {deleteId ? (
                  <div data-testid="captain-delete-confirm" className="mt-3 rounded-xl border border-[var(--bad)]/50 p-3">
                    <p className="text-xs font-extrabold">Delete this abandoned journey from your view?</p>
                    <p className="mt-1 text-xs font-semibold text-[var(--muted)]">Journey, feed, score history, and Day dates leave your view. TFC ledger and wallet history stay. Type DELETE to confirm.</p>
                    <input data-testid="captain-delete-type" value={deleteTyped} onChange={(e) => setDeleteTyped(e.target.value)} placeholder="Type DELETE" className="mt-2 w-full rounded-lg border border-white/20 bg-black/30 px-3 py-2 text-xs font-bold" />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid="captain-delete-confirm-btn"
                        disabled={deleteTyped !== "DELETE" || !token}
                        className="rounded-full bg-[var(--bad)] px-3 py-1.5 text-xs font-black text-[var(--navy)] disabled:opacity-40"
                        onClick={() => {
                          if (!token || deleteTyped !== "DELETE" || !deleteId) return;
                          void apiPost(`/api/captain/journeys/${deleteId}/delete`, token, { confirm: deleteTyped })
                            .then(async () => {
                              setDeleteId(null);
                              setDeleteTyped("");
                              setNotice("Abandoned journey deleted from your view. Wallet ledger stays.");
                              await syncProduction();
                            })
                            .catch((e) => setNotice(e instanceof Error ? e.message : "delete_failed"));
                        }}
                      >
                        Delete permanently
                      </button>
                      <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold" onClick={() => { setDeleteId(null); setDeleteTyped(""); }}>
                        Keep abandoned
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <p className="mt-6 text-xs font-bold tracking-widest text-[var(--muted)]">
              {step === "idle" ? "ENGINE COLD — READY WHEN YOU ARE" : paused ? `PAUSED AT ${STAGES[activeStage].toUpperCase()} — PLACE SAVED` : step === "result" ? "JOURNEY PLOTTED — SEE THE CAPTAIN'S CARD" : "ENGINE RUNNING — CAPTAIN IS TALKING"}
            </p>
            <div className="mx-auto mt-5 grid max-w-md grid-cols-3 gap-2 text-center">
              {[
                { icon: Bot, t: "Captain guides" },
                { icon: FlaskConical, t: "Bots simulate" },
                { icon: ShieldCheck, t: "Guardian protects" },
              ].map(({ icon: Icon, t }) => (
                <div key={t} className="rounded-2xl bg-black/25 px-2 py-3">
                  <Icon size={18} className="mx-auto text-[var(--gold)]" />
                  <p className="mt-1.5 text-[11px] font-bold leading-tight">{t}</p>
                </div>
              ))}
            </div>
          </div>

          {/* wallet */}
          <div ref={walletRef} className="rise rounded-3xl border border-[var(--line)] bg-[var(--panel)] p-6 sm:p-7" style={{ animationDelay: "80ms" }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 text-xs font-extrabold tracking-widest text-[var(--muted)]"><Wallet size={14} className="text-[var(--gold)]" /> TFC WALLET</p>
                <p className="font-display mt-1 text-[clamp(2.2rem,7vw,3.4rem)] font-black leading-none">
                  {available} <span className="text-xl text-[var(--gold)]">TFC</span>
                </p>
                <p className="mt-1.5 text-sm font-semibold text-[var(--muted)]">
                  Available · £1 = 100 TFC{heldTotal > 0 ? ` · ${heldTotal} TFC held (${holdCopy}) · ${walletTotal} total` : ` · ${walletTotal} total`}
                </p>
              </div>
              <button
                onClick={withdraw}
                disabled={available <= 0}
                className="flex items-center gap-2 rounded-full border border-[var(--gold)] px-4 py-2.5 text-sm font-extrabold text-[var(--gold)] transition enabled:hover:bg-[var(--gold)] enabled:hover:text-[var(--navy)] disabled:opacity-35"
              >
                <ArrowDownToLine size={16} /> Withdraw unused TFC
              </button>
            </div>

            <p className="mt-6 text-xs font-extrabold tracking-widest text-[var(--muted)]">BUY A PACK — STRIPE TEST MODE · £1 = 100 TFC</p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {PACKS.map((p) => (
                <button
                  key={p.pack_gbp}
                  type="button"
                  data-testid={`tfc-pack-${p.pack_gbp}`}
                  onClick={() => buyPack(p.pack_gbp)}
                  className="rounded-2xl border border-[var(--line)] bg-[var(--navy)] px-3 py-4 text-left transition hover:border-[var(--gold)] hover:bg-[var(--navy-3)] active:scale-[0.98]"
                >
                  <Coins size={18} className="text-[var(--gold)]" />
                  <span className="font-display mt-2 block text-xl font-black sm:text-2xl">{p.label}</span>
                  <span className="text-sm font-bold text-[var(--muted)]">{gbp(p.pack_gbp)} · {p.tfc.toLocaleString()} TFC</span>
                </button>
              ))}
            </div>

            <p className="mt-5 border-t border-white/10 pt-4 text-[13px] font-medium leading-relaxed text-[var(--muted)]">
              The boundary: TFC pays for TradeFlow services and journey deployment gates inside this system.
              Your trading capital and any profit stay in your own exchange account — TradeFlow never holds them.
              Unused TFC is refundable to your original payment method.
            </p>
            {syncing && <p className="mt-2 text-xs font-semibold text-[var(--muted)]">Syncing wallet &amp; journey…</p>}
            {paperNotice && <p className="mt-2 text-xs font-semibold text-[var(--warn)]">{paperNotice}</p>}
          </div>
        </section>

        {/* captain chat */}
        <section
          id="captain"
          data-testid="captain-wizard"
          data-step={step}
          className="mt-5 overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--panel)]"
        >
          <div className="border-b border-white/10 px-5 py-4 sm:px-7">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gold)] text-[var(--navy)]"><Bot size={24} strokeWidth={2.4} /></span>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-black leading-tight">TradeFlow Live Bot — the Captain</h2>
                <p className="text-xs font-bold text-[var(--muted)]">
                  {step === "idle" ? "Standing by. Press FIRE to start." : paused ? "Paused — journey saved at this exact stage." : step === "fleet" ? "Fleet is working…" : step === "result" ? "Journey plotted. Review the card below." : "Guiding your ignition, one question at a time."}
                </p>
              </div>
              {stepIndex >= 0 && (
                <div className="ml-auto flex items-center gap-1.5" aria-label={`Question ${stepIndex + 1} of 6`}>
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <span key={i} className={`h-2 rounded-full transition-all ${i <= stepIndex ? "w-6 bg-[var(--gold)]" : "w-2 bg-white/20"}`} />
                  ))}
                </div>
              )}
            </div>

            {step !== "idle" ? (
              <div className="mt-4 space-y-3">
                <StageExplainer copy={stageCopy} repeat={explainerRepeat} />
                {step === "guardian" ? <StageExplainer copy={guardianCopy} repeat={explainerRepeat} /> : null}
              </div>
            ) : null}

            {/* journey timeline */}
            <div className="mt-4 rounded-2xl bg-[var(--navy)] px-3 py-3 sm:px-4">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className="text-[11px] font-black tracking-widest text-[var(--gold)]"
                  data-testid="captain-answers-summary"
                >
                  JOURNEY TIMELINE{answers.market ? ` — ${answers.market.toUpperCase()} ${gbp(answers.amount)} · target +${gbp(answers.target)}` : ""} · {stageDisplay(currentStage, { day1_date: dayDates[0], day2_date: dayDates[1], day3_date: dayDates[2], day4_date: dayDates[3], day5_date: dayDates[4], legacy_date: legacyDate }) || stageLabel(currentStage)}
                </p>
                <p className="sr-only" data-testid="captain-amount-target">
                  amount £{Number(answers.amount || 0).toFixed(2)} target +£{Number(answers.target || 0).toFixed(2)} stage {stageLabel(currentStage)}
                </p>
                {paused && <span className="rounded-full bg-[var(--warn)] px-2.5 py-0.5 text-[11px] font-black tracking-wide text-[var(--navy)]">PAUSED</span>}
                <div className="ml-auto flex flex-wrap gap-2">
                  {journeyActive && (paused ? (
                    <button type="button" data-testid="captain-resume" onClick={() => void resumeJourney()} className="flex items-center gap-1.5 rounded-full bg-[var(--gold)] px-3.5 py-1.5 text-xs font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)]">
                      <Play size={13} strokeWidth={3} /> Continue / Resume
                    </button>
                  ) : (
                    <button type="button" data-testid="captain-pause" onClick={() => void pauseJourney()} className="flex items-center gap-1.5 rounded-full border border-[var(--gold)] px-3.5 py-1.5 text-xs font-extrabold text-[var(--gold)] transition hover:bg-[var(--gold)]/10">
                      <Pause size={13} strokeWidth={3} /> Pause journey
                    </button>
                  ))}
                  {journeyActive && !paused && (
                    <button onClick={() => document.getElementById("captain")?.scrollIntoView({ behavior: "smooth" })} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-extrabold transition hover:bg-white/20">
                      <Play size={13} strokeWidth={3} /> Continue
                    </button>
                  )}
                  {journeyActive && ["ignition", "market_scan", "simulation", "assessment", "tfc_holds"].includes(currentStage) && (confirmAbandon ? (
                    <>
                      <button data-testid="captain-abandon-confirm" onClick={() => void abandonJourney()} className="rounded-full bg-[var(--bad)] px-3.5 py-1.5 text-xs font-black text-[var(--navy)]">Confirm abandon</button>
                      <button onClick={() => setConfirmAbandon(false)} className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-extrabold">Keep journey</button>
                      <p className="basis-full text-[11px] font-semibold text-[var(--muted)]">Holds will be released. Journey hides from UPRM. History kept. You can delete it later from Abandoned journeys.</p>
                    </>
                  ) : (
                    <button data-testid="captain-abandon" onClick={() => setConfirmAbandon(true)} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-extrabold transition hover:bg-white/20">
                      <X size={13} strokeWidth={3} /> Abandon journey
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 overflow-x-auto pb-1" aria-label="Journey timeline stages">
                <ol className="flex min-w-[720px] items-start">
                  {STAGES.map((s, i) => {
                    const done = journeyActive && i < activeStage;
                    const active = journeyActive && i === activeStage;
                    return (
                      <li key={s} className="relative flex flex-1 flex-col items-center text-center">
                        {i > 0 && <span className={`absolute right-1/2 top-[15px] h-1 w-full rounded ${done || active ? "bg-[var(--gold)]" : "bg-white/15"}`} />}
                        <span
                          className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-black ${
                            done ? "border-[var(--gold)] bg-[var(--gold)] text-[var(--navy)]"
                            : active && paused ? "border-[var(--warn)] bg-[var(--warn)] text-[var(--navy)]"
                            : active ? "stage-blink border-[var(--gold)] bg-[var(--gold)] text-[var(--navy)]"
                            : "border-white/25 bg-[var(--navy-3)] text-[var(--muted)]"
                          }`}
                        >
                          {done ? <Check size={15} strokeWidth={3.5} /> : active ? i + 1 : <Lock size={12} />}
                        </span>
                        <span className={`mt-1.5 px-0.5 text-[10px] font-extrabold leading-tight ${active ? "text-[var(--gold-2)]" : done ? "text-[var(--ink)]" : "text-[var(--muted)] opacity-70"}`}>
                          {s}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
              <p className="mt-2 flex items-center gap-2 text-[13px] font-bold text-[var(--gold-2)]" aria-live="polite">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${paused ? "bg-[var(--warn)]" : journeyActive ? "stage-blink bg-[var(--gold)]" : "bg-white/30"}`} />
                <span className="[overflow-wrap:anywhere]">{statusLine}</span>
              </p>
            </div>

            {/* connected access */}
            <div className="mt-3 flex flex-wrap gap-2">
              {([
                { id: "pad" as Panel, label: "TradeFlow Pad", icon: LayoutGrid },
                { id: "command" as Panel, label: "Command Center", icon: Command },
                { id: "live" as Panel, label: "Live Trading", icon: Activity },
              ]).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setPanel(panel === id ? "" : id)}
                  aria-pressed={panel === id}
                  className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold transition active:scale-[0.97] ${
                    panel === id ? "bg-[var(--gold)] text-[var(--navy)]" : "border border-[var(--line)] bg-[var(--navy)] hover:border-[var(--gold)] hover:text-[var(--gold-2)]"
                  }`}
                >
                  <Icon size={16} /> {label}
                </button>
              ))}
              <span className="ml-auto self-center text-[11px] font-bold tracking-widest text-[var(--muted)]">CONNECTED · PAPER</span>
            </div>

            {panel === "pad" && (
              <div className="rise mt-3 rounded-2xl bg-[var(--navy)] p-4 sm:p-5">
                <p className="text-sm font-extrabold">TradeFlow Pad — 8 bots, 6 active Day 1 to Day 5, 2 on standby</p>
                <p className="mt-0.5 text-xs font-semibold text-[var(--muted)]">Fire or pause a bot pad (prototype status only — paper system).</p>
                <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {ALL_BOTS.map((b) => {
                    const on = !!botOn[b.name];
                    return (
                      <li key={b.name} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3.5 py-3">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${on ? "stage-blink bg-[var(--good)]" : "bg-white/30"}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-extrabold">{b.name} <span className="text-[11px] font-bold text-[var(--gold)]">{b.group.toUpperCase()}</span></span>
                          <span className="block text-xs font-semibold text-[var(--muted)]">{b.duty} · {on ? (b.standby ? "Fired from standby" : "Active Day 1–5") : b.standby ? "On standby" : "Paused"}</span>
                        </span>
                        <button
                          onClick={() => setBotOn((s) => ({ ...s, [b.name]: !on }))}
                          className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-black transition active:scale-95 ${on ? "bg-white/10 hover:bg-white/20" : "bg-[var(--gold)] text-[var(--navy)] hover:bg-[var(--gold-2)]"}`}
                        >
                          {on ? "Pause" : "Fire"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {panel === "command" && (
              <div className="rise mt-3 rounded-2xl bg-[var(--navy)] p-4 sm:p-5">
                <p className="text-sm font-extrabold">Command Center — fleet status</p>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  <div className="rounded-2xl bg-white/5 p-3.5">
                    <p className="text-[11px] font-black tracking-widest text-[var(--muted)]">FLEET</p>
                    <p className="font-display mt-1 text-xl font-black">{Object.values(botOn).filter(Boolean).length} / 8 fired</p>
                    <p className="text-xs font-semibold text-[var(--muted)]">{paused ? "Journey paused" : journeyActive ? `At ${STAGES[activeStage]}` : "No journey ignited"}</p>
                  </div>
                  <div className="rounded-2xl bg-white/5 p-3.5">
                    <p className="flex items-center gap-1.5 text-[11px] font-black tracking-widest text-[var(--muted)]"><ShieldCheck size={13} className="text-[var(--gold)]" /> GUARDIAN</p>
                    <p className="font-display mt-1 text-xl font-black">{answers.guardian}% threshold</p>
                    <p className="text-xs font-semibold text-[var(--muted)]">Pauses the journey at this drawdown</p>
                  </div>
                  <div className="rounded-2xl bg-white/5 p-3.5">
                    <p className="text-[11px] font-black tracking-widest text-[var(--muted)]">DAILY CAP</p>
                    <p className="font-display mt-1 text-xl font-black">{gbp(split.journey / 5)} / day</p>
                    <p className="text-xs font-semibold text-[var(--muted)]">{gbp(split.journey)} journey hold across Day 1 to Day 5</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 p-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold">Kill-switch (prototype)</span>
                    <span className="block text-xs font-semibold text-[var(--muted)]">{killSwitch ? "On — fleet held, journey paused." : "Off — fleet free to run the paper journey."}</span>
                  </span>
                  <button
                    onClick={() => { const next = !killSwitch; setKillSwitch(next); if (next && journeyActive) setPaused(true); }}
                    aria-pressed={killSwitch}
                    className={`rounded-full px-5 py-2.5 text-sm font-black transition active:scale-95 ${killSwitch ? "bg-[var(--bad)] text-[var(--navy)]" : "bg-white/10 hover:bg-white/20"}`}
                  >
                    {killSwitch ? "Kill-switch ON — release" : "Engage kill-switch"}
                  </button>
                </div>
              </div>
            )}

            {panel === "live" && (
              <div className="rise mt-3 rounded-2xl bg-[var(--navy)] p-4 sm:p-5">
                <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold">
                  Live Trading
                  <span className="rounded-full border border-[var(--gold)] px-2.5 py-0.5 text-[11px] font-black tracking-widest text-[var(--gold)]">PAPER — PROTOTYPE FEED</span>
                </p>
                {answers.market ? (
                  <>
                    <p className="mt-1 text-xs font-semibold text-[var(--muted)]">Positions/signals pulled from the {answers.market} market scan. Prototype data, not real live prices.</p>
                    <ul className="mt-3 space-y-2.5">
                      {scan.items.map((it) => (
                        <li key={it.name} className="rounded-2xl bg-white/5 px-3.5 py-3">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                            <span className="font-extrabold">{it.name} <span className="font-semibold text-[var(--muted)]">· {it.note}</span></span>
                            <span className="font-display font-black text-[var(--gold-2)]">Signal {it.signal}%</span>
                          </div>
                          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
                            <div className="h-full rounded-full bg-[var(--gold)]" style={{ width: `${it.signal}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="mt-2 text-sm font-semibold text-[var(--muted)]">No scan yet — press FIRE and choose a market, and the signals land here.</p>
                )}
                <div className="mt-4 grid grid-cols-5 gap-2">
                  {DAYS.map((d, i) => {
                    const waiting = !holdsPlaced || !dayDates[0];
                    const state = waiting ? "waiting" : i < dayIndex ? "done" : i === dayIndex ? "current" : "locked";
                    const card = dayCardLabel(i, dayDates);
                    return (
                      <div key={d} className={`rounded-2xl px-2 py-3 text-center ${state === "current" ? "border border-[var(--gold)] bg-[var(--gold)]/15" : "bg-white/5 opacity-70"}`}>
                        <p className="font-display text-sm font-black sm:text-base">{card.title}</p>
                        <p className="mt-0.5 text-[10px] font-bold text-[var(--muted)]">{waiting ? waitingDateLabel() : card.secondary}</p>
                        <p className="mt-0.5 text-xs font-extrabold text-[var(--gold-2)]">{marketClosedLabel(dayDates[i], answers.market) ? "No deployment" : gbp(split.journey / 5)}</p>
                        {marketClosedLabel(dayDates[i], answers.market) ? <p className="mt-0.5 text-[10px] font-extrabold text-[var(--warn)]">{marketClosedLabel(dayDates[i], answers.market)}</p> : null}
                        <p className="mt-1.5 flex items-center justify-center gap-1 text-[10px] font-extrabold tracking-wide text-[var(--muted)]">
                          {state === "done" ? <><Check size={11} /> DONE</> : state === "current" ? <><Unlock size={11} /> CURRENT</> : state === "waiting" ? <><Lock size={11} /> {waitingApprovalLabel()}</> : <><Lock size={11} /> LOCKED</>}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div ref={chatRef} className="max-h-[720px] space-y-4 overflow-y-auto px-5 py-6 sm:px-7">
            {step === "idle" ? (
              <Captain>Welcome aboard. I'm the Captain. Hit the big FIRE button and I'll say hello properly, check our history, and ask what you're trading with today.</Captain>
            ) : (
              <>
                <Captain>Hello, how are you? {greetingHistory}</Captain>
                {step === "market" ? <Captain>What are you trading with today?</Captain> : null}
              </>
            )}
            {answers.market && step !== "market" && step !== "idle" && <User>{answers.market}</User>}

            {(step === "scan" || afterScan) && (
              <Captain>
                {step === "scan" && scanTick < 3
                  ? "Eyes Boat, Elite Tracker and Alpha Scanner are running through the system now — checking what is selling and trading currently…"
                  : `Scan complete. In the system right now: ${scan.items.map((i) => i.name).join(", ")}. ${scan.elite} Possibility of winning on this route: roughly ${scan.win} in the paper model — a possibility, never a guarantee.`}
              </Captain>
            )}

            {step === "scan" && scanTick >= 3 && (
              <div className="rise ml-0 max-w-2xl rounded-3xl border border-[var(--line)] bg-[var(--navy)] p-5 sm:ml-12" data-testid="captain-scan-result">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="flex items-center gap-2 text-sm font-black"><Radar size={17} className="text-[var(--gold)]" /> Market Scan — {answers.market}</p>
                  <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-black tracking-widest text-[var(--muted)]">PAPER/SIMULATOR PROTOTYPE DATA — NOT REAL LIVE PRICES</span>
                </div>
                <p className="mt-3 text-xs font-extrabold tracking-widest text-[var(--muted)]">TOP TRADING / SELLING IN THE SYSTEM NOW</p>
                <ul className="mt-2 space-y-2.5">
                  {scan.items.map((it) => (
                    <li key={it.name}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                        <span className="font-extrabold">{it.name} <span className="font-semibold text-[var(--muted)]">· {it.note}</span></span>
                        <span className="font-display font-black text-[var(--gold-2)]">Signal {it.signal}%</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-[var(--gold)]" style={{ width: `${it.signal}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-sm font-semibold leading-relaxed text-[var(--muted)]">
                  <span className="font-extrabold text-[var(--ink)]">Elite wallet activity:</span> {scan.elite}
                </p>
                <p className="mt-2 text-sm font-semibold leading-relaxed text-[var(--muted)]">
                  <span className="font-extrabold text-[var(--ink)]">Possibility of winning:</span> roughly {scan.win} on this route in the paper model.
                  That is a simulated possibility, never a guarantee — the Guardian and daily cap exist because it can go the other way.
                </p>
              </div>
            )}
            {step === "scan" && scanTick < 3 && (
              <div className="rise ml-12 flex items-center gap-2 rounded-3xl rounded-tl-md bg-[var(--navy)] px-5 py-3.5 text-sm font-bold text-[var(--muted)]">
                <Loader2 size={16} className="animate-spin text-[var(--gold)]" />
                Scanning{".".repeat(scanTick + 1)} {["Eyes Boat on the water", "Elite Tracker on the wallets", "Alpha Scanner checking the edge"][scanTick] ?? ""}
              </div>
            )}

            {step === "scan" && scanTick >= 3 ? <Captain>Scan is in. Continue to set this week's amount, or pause. No paper size is chosen until you decide.</Captain> : null}
            {afterScan && <Captain>How much are you deploying this week? Use the amount on this journey, not a default.</Captain>}
            {["target", "guardian", "permission", "declined", "fleet", "result"].includes(step) && <User>{gbp(answers.amount)} this week</User>}

            {["target", "guardian", "permission", "declined", "fleet", "result"].includes(step) && (
              <Captain>And what return are you hoping for, and by when? Be honest — I'll tell you straight if it's realistic.</Captain>
            )}
            {["guardian", "permission", "declined", "fleet", "result"].includes(step) && <User>+{gbp(answers.target)} by Day 5</User>}

            {["guardian", "permission", "declined", "fleet", "result"].includes(step) && (
              <Captain>Set the Guardian threshold — the drawdown level where protection steps in and pauses the journey.</Captain>
            )}
            {["permission", "declined", "fleet", "result"].includes(step) && <User>Guardian at {answers.guardian}%</User>}

            {["permission", "declined", "fleet", "result"].includes(step) && (
              <Captain>
                Permission to wake the Simulator Bot and Eyes Boat? They'll run a paper simulation of a {gbp(answers.amount)} {answers.market} journey
                aiming for +{gbp(answers.target)} by Day 5, and check whether it's actually possible in that time. Paper only — nothing real moves.
              </Captain>
            )}
            {["fleet", "result"].includes(step) && <User>Yes — wake them up</User>}
            {step === "declined" && <User>Not yet</User>}
            {step === "declined" && (
              <Captain>No problem — the fleet stays asleep and no TFC moves. Say the word whenever you're ready and I'll wake them.</Captain>
            )}

            {step === "fleet" && (
              <div className="rise ml-12 max-w-xl rounded-3xl rounded-tl-md bg-[var(--navy)] p-5">
                <p className="text-xs font-extrabold tracking-widest text-[var(--gold)]">FLEET WORKING — PAPER SIMULATION</p>
                <ul className="mt-3 space-y-3">
                  {FLEET.map((b, i) => {
                    const Icon = b.icon;
                    const done = i < fleetDone;
                    const active = i === fleetDone;
                    return (
                      <li key={b.name} className={`flex items-center gap-3 ${done || active ? "" : "opacity-40"}`}>
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${done ? "bg-[var(--good)]/20 text-[var(--good)]" : "bg-white/10 text-[var(--gold)]"}`}>
                          {done ? <Check size={17} strokeWidth={3} /> : active ? <Loader2 size={17} className="animate-spin" /> : <Icon size={17} />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-extrabold">{b.name}</span>
                          <span className="block text-xs font-semibold text-[var(--muted)]">{done ? "Report in." : b.role}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {step === "result" && (
              <>
                <Captain>
                  Reports are in. Here's the collated picture for {gbp(answers.amount)} on {answers.market}, targeting +{gbp(answers.target)} by Day 5
                  with the Guardian at {answers.guardian}%. Read it before you commit any TFC.
                </Captain>
                <div className="rise ml-0 max-w-3xl rounded-3xl border border-[var(--line)] bg-[var(--navy)] p-5 sm:ml-12 sm:p-6">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full px-3.5 py-1.5 text-sm font-black tracking-wide" style={{ background: "rgba(255,255,255,0.08)", color: feas.color }}>
                      FEASIBILITY: {feas.label.toUpperCase()}
                    </span>
                    <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold tracking-widest text-[var(--muted)]">SIMULATED — NOT A GUARANTEE</span>
                  </div>
                  <p className="mt-3 text-sm font-medium leading-relaxed text-[var(--muted)]">{feas.note}</p>

                  {/* assessment */}
                  <div className="mt-5 rounded-2xl bg-white/5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-sm font-extrabold"><Gauge size={16} className="text-[var(--gold)]" /> Assessment Bot score</p>
                      <p className="font-display text-2xl font-black" style={{ color: feas.color }}>
                        {gate.score}% <span className="text-sm">{gateStatus === "awaiting_approval" || gate.pass ? "OPEN" : "HOLD"}</span>
                      </p>
                    </div>
                    <div className="mt-2 h-3 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${gate.score}%`, background: feas.color }} />
                    </div>
                    <p className="mt-2 text-xs font-semibold text-[var(--muted)]">
                      Plan feasibility {planScore ?? "—"}% · Market strength {marketScore ?? "—"}% · Total {gate.score}%.
                      Simulated score from the paper run. Past simulation is not a promise of any return.
                    </p>
                    <p className="mt-1 text-xs font-semibold text-[var(--muted)]" data-testid="captain-waiting-dates">
                      {dayDates[0] ? stageDisplay("monday", { day1_date: dayDates[0] }) : waitingDateLabel()}
                      {approvalExpiresAt ? ` · Approval expires ${new Date(approvalExpiresAt).toLocaleString("en-GB")}` : ""}
                    </p>
                  </div>

                  {/* split */}
                  <h3 className="mt-6 text-xs font-extrabold tracking-widest text-[var(--muted)]">HOW THE {gbp(answers.amount).toUpperCase()} IS DEPLOYED</h3>
                  <div className="mt-3 space-y-3">
                    {[
                      { label: "Simulator", pct: 10, amt: split.simulator, desc: "Paper journey runs first, proves the route", color: "#7dd3fc" },
                      { label: "Journey Day 1–5", pct: 70, amt: split.journey, desc: `${gbp(split.journey / 5)} per day, Day 1 to Day 5`, color: "var(--gold)" },
                      { label: "Safety reserve", pct: 20, amt: split.safety, desc: "Held back, untouched unless the Guardian calls", color: "var(--good)" },
                    ].map((s) => (
                      <div key={s.label}>
                        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                          <span className="font-extrabold">{s.label} <span className="font-bold text-[var(--muted)]">· {s.pct}% · {s.desc}</span></span>
                          <span className="font-display text-lg font-black">{gbp(s.amt)}</span>
                        </div>
                        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/10">
                          <div className="h-full rounded-full" style={{ width: `${s.pct}%`, background: s.color }} />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* bots */}
                  <h3 className="mt-6 text-xs font-extrabold tracking-widest text-[var(--muted)]">BOT ALLOCATION — 8 TOTAL, 6 ACTIVE DAY 1–5</h3>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                    <BotGroup title="3 · Data" bots={["Eyes Boat", "Elite Tracker", "Alpha Scanner"]} />
                    <BotGroup title="1 · Execution" bots={["Journey Execution"]} />
                    <BotGroup title="2 · Protection" bots={["Discipline Coach", "Guardian"]} />
                  </div>
                  <p className="mt-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--muted)]">
                    <LifeBuoy size={14} className="shrink-0 text-[var(--gold)]" />
                    2 on standby after Day 1: Assessment Bot and Simulator Bot, woken only if the plan needs re-checking.
                  </p>

                  {/* days */}
                  <h3 className="mt-6 text-xs font-extrabold tracking-widest text-[var(--muted)]">THE WEEK — DAILY CAP {gbp(split.journey / 5)}</h3>
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    {DAYS.map((d, i) => {
                      const waiting = !holdsPlaced || !dayDates[0];
                      const state = waiting ? "waiting" : i < dayIndex ? "done" : i === dayIndex ? "current" : "locked";
                      const card = dayCardLabel(i, dayDates);
                      return (
                        <div key={d} data-testid={`captain-day-${i + 1}`} className={`rounded-2xl px-2 py-3 text-center ${state === "current" ? "border border-[var(--gold)] bg-[var(--gold)]/15" : "bg-white/5 opacity-70"}`}>
                          <p className="font-display text-sm font-black sm:text-base">{card.title}</p>
                          <p className="mt-0.5 text-[10px] font-bold text-[var(--muted)]">{waiting ? waitingDateLabel() : card.secondary}</p>
                          <p className="mt-0.5 text-xs font-extrabold text-[var(--gold-2)]">{marketClosedLabel(dayDates[i], answers.market) ? "No deployment" : gbp(split.journey / 5)}</p>
                          {marketClosedLabel(dayDates[i], answers.market) ? <p className="mt-0.5 text-[10px] font-extrabold text-[var(--warn)]">{marketClosedLabel(dayDates[i], answers.market)}</p> : null}
                          <p className="mt-1.5 flex items-center justify-center gap-1 text-[10px] font-extrabold tracking-wide text-[var(--muted)]">
                            {state === "done" ? <><Check size={11} /> DONE</> : state === "current" ? <><Unlock size={11} /> CURRENT</> : state === "waiting" ? <><Lock size={11} /> {waitingApprovalLabel()}</> : <><Lock size={11} /> LOCKED</>}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {/* commit */}
                  <div className="mt-6 border-t border-white/10 pt-5">
                    {!gate.pass && !holdsPlaced ? (
                      <div data-testid="captain-gate-hold">
                        <p className="text-base font-extrabold text-[var(--bad)]">{gate.reason}</p>
                        <p className="mt-1 text-sm font-semibold text-[var(--muted)]">
                          Advance is blocked. {answers.target > answers.amount ? "Target is above the amount — re-plan required. " : ""}
                          Keep scanning can change the market half of the score. {waitingDateLabel()}. TFC holds stay closed.
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2.5">
                          <button disabled className="flex items-center gap-2 rounded-full bg-white/10 px-6 py-3.5 text-base font-black opacity-40">
                            Advance blocked — score {gate.score}% is under {ASSESSMENT_GATE}%
                          </button>
                          <button data-testid="captain-keep-scanning" onClick={() => void keepScanning()} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-5 py-3 text-sm font-black text-[var(--navy)]">
                            Keep scanning
                          </button>
                          <button data-testid="captain-hold-pause" onClick={() => void pauseHold()} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm font-extrabold transition hover:bg-white/20">
                            <Pause size={15} /> Pause
                          </button>
                          <button data-testid="captain-hold-replan" onClick={startAgain} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm font-extrabold transition hover:bg-white/20">
                            <RotateCcw size={15} /> Re-plan
                          </button>
                        </div>
                      </div>
                    ) : holdsPlaced ? (
                      <div>
                        {approveOk ? (
                          <p data-testid="captain-approve-success" className="mb-3 rounded-xl bg-[var(--good)]/15 px-3 py-2 text-sm font-bold text-[var(--good)]">{approveOk}</p>
                        ) : null}
                        <p className="flex items-center gap-2 text-base font-extrabold text-[var(--good)]"><Check size={19} strokeWidth={3} /> TFC holds placed — paper journey {dayIndex >= 5 ? "on Legacy/Cash-out" : `on ${STAGES[5 + dayIndex]}`}.</p>
                        <p className="mt-1 text-sm font-semibold text-[var(--muted)]">
                          Deployment {gbp(split.simulator)} / {gbp(split.journey)} / {gbp(split.safety)}. Wallet {available} available, {heldTotal} held ({holdCopy}), {walletTotal} total.
                        </p>
                        {simPreview ? (
                          <p data-testid="captain-simulation-banner" className="mt-2 rounded-xl bg-[var(--warn)]/15 px-3 py-2 text-sm font-bold text-[var(--warn)]">
                            SIMULATION preview Day {Math.min(simDayIndex + 1, 5)}. Live stage stays {STAGES[5 + Math.min(dayIndex, 5)]}. Holds stay locked. Legacy is not banked.
                          </p>
                        ) : null}
                        <div className="mt-4 flex flex-wrap gap-2.5">
                          {dayIndex < 5 && (
                            <button
                              type="button"
                              data-testid="captain-advance-day"
                              onClick={() => void advanceDay()}
                              disabled={paused || Boolean(liveAdvanceBlocked)}
                              className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-5 py-3 text-sm font-black text-[var(--navy)] transition enabled:hover:bg-[var(--gold-2)] disabled:opacity-40"
                            >
                              <Play size={15} strokeWidth={3} /> {liveAdvanceBlocked || `Advance to ${STAGES[6 + dayIndex]}`}
                            </button>
                          )}
                          {dayIndex < 5 && (
                            <button
                              type="button"
                              data-testid="captain-simulation-preview"
                              onClick={previewSimulationDay}
                              className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm font-extrabold transition hover:bg-white/20"
                            >
                              SIMULATION preview next day
                            </button>
                          )}
                          <button onClick={startAgain} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm font-extrabold transition hover:bg-white/20">
                            <RotateCcw size={16} strokeWidth={2.6} /> Re-plot — release holds &amp; ignite again
                          </button>
                        </div>
                      </div>
                    ) : shortfall > 0 ? (
                      <div>
                        <p className="text-base font-extrabold">You need {requiredPreview} TFC (fee {feePreview} + FIRE buffer 500) for £{answers.amount} — you have {available}.</p>
                        <p className="mt-1 text-sm font-semibold text-[var(--muted)]">Buy a pack first (Stripe test · £1 = 100 TFC), then place holds (fee + 500 FIRE buffer). Unused TFC stays refundable.</p>
                        <div className="mt-4 flex flex-wrap gap-2.5">
                          <button type="button" onClick={() => buyPack(suggestedPack.pack_gbp)} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-5 py-3 text-sm font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)] active:scale-[0.98]">
                            <Coins size={16} /> Buy {gbp(suggestedPack.pack_gbp)} ({suggestedPack.tfc.toLocaleString()} TFC)
                          </button>
                          <button onClick={() => walletRef.current?.scrollIntoView({ behavior: "smooth" })} className="rounded-full border border-[var(--gold)] px-5 py-3 text-sm font-extrabold text-[var(--gold)] transition hover:bg-[var(--gold)]/10">
                            See all packs
                          </button>
                          <button onClick={startAgain} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm font-extrabold transition hover:bg-white/20">
                            <RotateCcw size={15} /> Re-plot journey
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div data-testid="captain-gate-approval">
                        <p className="text-base font-extrabold">Gate OPEN AWAITING APPROVAL. Balance covers it: {available} TFC available.</p>
                        <p className="mt-1 text-sm font-semibold text-[var(--muted)]">Approving locks {requiredPreview} TFC (fee {feePreview} + FIRE buffer 500; £1 = 100 TFC) into simulator, journey and safety holds on this journey only, then writes Day 1–5 dates. Trading does not start until you approve. Approval window 12 hours.</p>
                        <div className="mt-4 flex flex-wrap gap-2.5">
                          <button data-testid="captain-approve-gate" type="button" disabled={approving} onClick={() => void placeHolds()} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-6 py-3.5 text-base font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)] active:scale-[0.98] disabled:opacity-50">
                            <Flame size={18} strokeWidth={2.6} /> {approving ? "Approving..." : "Approve gate / lock holds"}
                          </button>
                          <button onClick={startAgain} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm font-extrabold transition hover:bg-white/20">
                            <RotateCcw size={15} /> Re-plan
                          </button>
                        </div>
                        {approveError ? (
                          <div data-testid="captain-approve-error" className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm font-bold text-rose-100">
                            <p>{approveError}</p>
                            <button type="button" data-testid="captain-approve-retry" disabled={approving} onClick={() => void placeHolds()} className="mt-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold">
                              Retry Approve
                            </button>
                          </div>
                        ) : null}
                        {approveOk ? (
                          <p data-testid="captain-approve-success" className="mt-3 rounded-xl bg-[var(--good)]/15 px-3 py-2 text-sm font-bold text-[var(--good)]">{approveOk}</p>
                        ) : null}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* quick replies */}
          {step !== "idle" && step !== "fleet" && step !== "result" && (
            <div className="border-t border-white/10 px-5 py-4 sm:px-7">
              {paused ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm font-extrabold text-[var(--warn)]">Journey paused at {STAGES[activeStage]} — saved. Leave and come back, or resume now.</p>
                  <button type="button" data-testid="captain-resume-footer" onClick={() => void resumeJourney()} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-5 py-2.5 text-sm font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)]">
                    <Play size={15} strokeWidth={3} /> Continue / Resume
                  </button>
                </div>
              ) : customMode ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="text-sm font-extrabold" htmlFor="custom-amt">
                    {customMode === "amount" ? "Deploying £" : "Target +£"}
                  </label>
                  <input
                    id="custom-amt"
                    type="number" min={1} inputMode="numeric" autoFocus
                    value={customValue}
                    onChange={(e) => setCustomValue(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && submitCustom()}
                    placeholder="e.g. 75"
                    className="w-28 rounded-full border border-[var(--line)] bg-[var(--navy)] px-4 py-2.5 text-base font-bold outline-none focus:border-[var(--gold)]"
                  />
                  <button onClick={submitCustom} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-5 py-2.5 text-sm font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)]">
                    <Send size={15} /> Send
                  </button>
                  <button onClick={() => setCustomMode("")} className="rounded-full bg-white/10 px-4 py-2.5 text-sm font-extrabold">Back</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {step === "market" && ["Crypto", "Forex", "Indices", "Let Eyes Boat scan"].map((m) => (
                    <Quick key={m} testId={m === "Crypto" ? "captain-wizard-market-crypto" : undefined} onClick={() => answerMarket(m)}>{m === "Let Eyes Boat scan" ? "👁 Let Eyes Boat scan" : m}</Quick>
                  ))}
                  {step === "scan" && (scanTick >= 3 ? (
                    <Quick primary testId="captain-scan-continue" onClick={() => continueAfterScan()}>Continue — set this week's amount</Quick>
                  ) : (
                    <Quick onClick={() => setScanTick(3)}>Show scan results now</Quick>
                  ))}
                  {step === "amount" && (<>
                    {[10, 20, 30, 50].map((n) => (
                      <Quick key={n} primary={n === 50} onClick={() => answerAmount(n)}>{gbp(n)}{n === 50 ? " · usual" : ""}</Quick>
                    ))}
                    <Quick onClick={() => setCustomMode("amount")}>Custom amount</Quick>
                  </>)}
                  {step === "target" && (<>
                    {[10, 20, 50].map((n) => (
                      <Quick key={n} primary={n === 20} onClick={() => answerTarget(n)}>+{gbp(n)} by Day 5</Quick>
                    ))}
                    <Quick onClick={() => setCustomMode("target")}>Custom target</Quick>
                  </>)}
                  {step === "guardian" && [8, 15, 25].map((n) => (
                    <Quick key={n} primary={n === 15} onClick={() => answerGuardian(n)}>
                      {n}%{n === 8 ? " · tight guard" : n === 15 ? " · balanced" : " · more room"}
                    </Quick>
                  ))}
                  {step === "permission" && (<>
                    <Quick primary onClick={() => {
                      if (!gate.pass) {
                        setNotice(gate.reason);
                        return;
                      }
                      void (async () => {
                        if (token && journeyId) {
                          await apiPost("/api/captain/advance", token, { action: "simulation", journey_id: journeyId });
                        }
                        setFleetDone(0);
                        setStep("fleet");
                        setCurrentStage("simulation");
                      })();
                    }}>Yes — wake Simulator Bot &amp; Eyes Boat</Quick>
                    <Quick onClick={() => setStep("declined")}>Not yet</Quick>
                  </>)}
                  {step === "declined" && (<>
                    <Quick primary onClick={() => {
                      void (async () => {
                        if (token && journeyId) {
                          await apiPost("/api/captain/advance", token, { action: "simulation", journey_id: journeyId });
                        }
                        setFleetDone(0);
                        setStep("fleet");
                        setCurrentStage("simulation");
                      })();
                    }}>Ready now — wake them</Quick>
                    <Quick onClick={startAgain}>Re-plot journey</Quick>
                  </>)}
                </div>
              )}
            </div>
          )}
          {step === "idle" && (
            <div className="border-t border-white/10 px-5 py-4 sm:px-7">
              <button type="button" onClick={() => void fire()} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-6 py-3 text-base font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)] active:scale-[0.98]">
                <Flame size={18} strokeWidth={2.6} /> FIRE — talk to the Captain
              </button>
              {notice ? (
                <p data-testid="captain-fire-notice-footer" className="mt-3 rounded-xl bg-[var(--gold)]/15 px-3 py-2 text-sm font-bold text-[var(--gold-2)] [overflow-wrap:anywhere]" role="status">
                  {notice}
                </p>
              ) : null}
            </div>
          )}
          {(step === "fleet" || step === "result") && paused && (
            <div className="border-t border-white/10 px-5 py-4 sm:px-7">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm font-extrabold text-[var(--warn)]">Journey paused at {STAGES[activeStage]} — saved exactly here.</p>
                <button type="button" data-testid="captain-resume-footer" onClick={() => void resumeJourney()} className="flex items-center gap-2 rounded-full bg-[var(--gold)] px-5 py-2.5 text-sm font-black text-[var(--navy)] transition hover:bg-[var(--gold-2)]">
                  <Play size={15} strokeWidth={3} /> Continue / Resume
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ledger */}
        <section className="mt-5 rounded-3xl border border-[var(--line)] bg-[var(--panel)] p-6 sm:p-7">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display flex items-center gap-2 text-lg font-black"><LineChart size={19} className="text-[var(--gold)]" /> TFC Ledger</h2>
            <span className="text-sm font-bold text-[var(--muted)]" data-testid="captain-ledger-wallet">{available} available · {heldTotal} held ({holdCopy}) · {walletTotal} total</span>
            <div className="ml-auto">
              {confirmReset ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold">Clear wallet, ledger &amp; journey?</span>
                  <button onClick={resetPrototype} className="rounded-full bg-[var(--bad)] px-4 py-2 text-sm font-black text-[var(--navy)]">Confirm reset</button>
                  <button onClick={() => setConfirmReset(false)} className="rounded-full bg-white/10 px-4 py-2 text-sm font-extrabold">Cancel</button>
                </span>
              ) : (
                <button onClick={() => setConfirmReset(true)} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-extrabold transition hover:bg-white/20">
                  <Trash2 size={15} /> Reset prototype data
                </button>
              )}
            </div>
          </div>
          {ledger.length === 0 ? (
            <p className="mt-4 text-sm font-semibold text-[var(--muted)]">No TFC movements yet — buy a pack or place holds and every movement lands here.</p>
          ) : (
            <ul className="mt-4 divide-y divide-white/10">
              {[...ledger].reverse().map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-black tracking-wide ${e.amount >= 0 ? "bg-[var(--good)]/15 text-[var(--good)]" : "bg-[var(--gold)]/15 text-[var(--gold-2)]"}`}>
                    {e.type.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-bold [overflow-wrap:anywhere]">{e.label}</span>
                  <span className="text-xs font-bold text-[var(--muted)]">{e.time}</span>
                  <span className={`font-display w-24 text-right text-base font-black ${e.amount >= 0 ? "text-[var(--good)]" : "text-[var(--gold-2)]"}`}>
                    {e.amount >= 0 ? "+" : "−"}{Math.abs(e.amount)} TFC
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-5 border-t border-white/10 pt-4 text-xs font-semibold leading-relaxed text-[var(--muted)]">
            Paper trading disclosure: PAPER / SIMULATOR only — not live exchange execution.
            TFC packs use Stripe test mode until billing goes live. No guaranteed returns.
            Trading capital stays in your own exchange account; TradeFlow never holds it.
          </p>
        </section>
      </main>
    </div>
  );
}

function Captain({ children }: { children: React.ReactNode }) {
  return (
    <div className="rise flex items-start gap-3">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--gold)] text-[var(--navy)]"><Bot size={19} strokeWidth={2.4} /></span>
      <p className="max-w-xl rounded-3xl rounded-tl-md bg-[var(--navy)] px-5 py-3.5 text-[15px] font-semibold leading-relaxed [overflow-wrap:anywhere]">{children}</p>
    </div>
  );
}

function User({ children }: { children: React.ReactNode }) {
  return (
    <div className="rise flex justify-end">
      <p className="max-w-[85%] rounded-3xl rounded-br-md bg-[var(--gold)] px-5 py-3 text-[15px] font-extrabold text-[var(--navy)] [overflow-wrap:anywhere]">{children}</p>
    </div>
  );
}

function Quick({
  children,
  onClick,
  primary,
  testId,
}: {
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`rounded-full px-5 py-3 text-sm font-extrabold transition active:scale-[0.97] ${
        primary
          ? "bg-[var(--gold)] text-[var(--navy)] hover:bg-[var(--gold-2)]"
          : "border border-[var(--line)] bg-[var(--navy)] hover:border-[var(--gold)] hover:text-[var(--gold-2)]"
      }`}
    >
      {children}
    </button>
  );
}

function BotGroup({ title, bots }: { title: string; bots: string[] }) {
  return (
    <div className="rounded-2xl bg-white/5 p-3.5">
      <p className="text-xs font-black tracking-wide text-[var(--gold)]">{title}</p>
      <ul className="mt-1.5 space-y-1">
        {bots.map((b) => <li key={b} className="text-sm font-bold">{b}</li>)}
      </ul>
    </div>
  );
}
