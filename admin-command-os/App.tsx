import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, AlertTriangle, ArrowRight, BadgeCheck, Ban, Bell, Bot, Check, ChevronRight, CircleDollarSign,
  ClipboardCopy, Clock, Coins, CreditCard, Eye, Filter, Flame, Gauge, Gift, History, LayoutDashboard,
  LifeBuoy, Lock, PauseCircle, PlayCircle, Receipt, Search, ShieldCheck, Sparkles, Ticket, TrendingUp,
  UserCheck, Users, Wallet, X, Zap, Database, RefreshCw, Siren, Scale
} from "lucide-react";
import { apiGet, apiPost } from "./api";
import { useAdminToken } from "./authBridge";

/* ---------- types (same field shapes as artifact UI) ---------- */
type User = {
  id: string; name: string; email: string; tier: "Starter" | "Pro" | "Elite";
  area: string; source: string; joined: string; lastActive: string;
  state: "Trading" | "Active" | "Inactive"; real: number; demo: number;
  journeys: number; completed: number; market: string; bot: string; guardian: string;
};
type TicketT = {
  id: string; subject: string; category: string; priority: "Critical" | "High" | "Normal";
  age: string; userId: string; status: string; cause: string; answer: string;
  stripe: string; webhook: string; stage: string; ledger: [string, string][]; events: string[];
};
type Journey = {
  user: string; id: string; market: string; capital: string; stage: number; stages: number;
  bot: string; risk: string; elapsed: string; status: string;
};
type Payment = {
  id: string; user: string; pack: string; tier: string; amount: string; status: string; when: string;
  refundable?: boolean; amount_gbp?: number;
};
type AlertT = {
  id: string; sev: string; title: string; detail: string; action: string; when: string; acked?: boolean;
};
type Payout = { label: string; amount: string; detail: string };
type Overview = {
  registrations_today: number; registrations_7d: number; registrations_30d: number;
  total_users: number; active_24h: number; active_7d: number; inactive_30d: number;
  trading_now: number; journeys_active: number; journeys_completed: number; journeys_stuck: number;
  open_tickets: number; critical_alerts: number;
  tfc_sold_30d: number; tfc_spent_30d: number; tfc_bonus_issued: number; tfc_demo_issued: number;
  stripe_sales_gbp_30d: number;
  reg_series: number[]; act_series: number[];
  funnel: { label: string; value: number; pct: number }[];
  tiers: { starter_pct: number; starter_n: number; pro_pct: number; pro_n: number; elite_pct: number; elite_n: number };
  markets: { name: string; pct: number }[];
  note?: string;
};
type MonitorHealth = { label: string; value: string; tone: string };

const TABS = [
  { id: "overview", label: "Overview Analytics", icon: LayoutDashboard },
  { id: "tickets", label: "Support Tickets", icon: LifeBuoy },
  { id: "users", label: "Users Oversight", icon: Users },
  { id: "live", label: "Live Trading Feed", icon: Activity },
  { id: "vouchers", label: "Coin Vouchers & Bonuses", icon: Gift },
  { id: "payments", label: "Payments & Refunds", icon: CreditCard },
  { id: "monitor", label: "Monitor Bot", icon: Bot },
  { id: "audit", label: "Audit Log", icon: History },
  { id: "access", label: "Admin Access", icon: ShieldCheck },
] as const;
type TabId = typeof TABS[number]["id"];

const EMPTY_OVERVIEW: Overview = {
  registrations_today: 0, registrations_7d: 0, registrations_30d: 0,
  total_users: 0, active_24h: 0, active_7d: 0, inactive_30d: 0,
  trading_now: 0, journeys_active: 0, journeys_completed: 0, journeys_stuck: 0,
  open_tickets: 0, critical_alerts: 0,
  tfc_sold_30d: 0, tfc_spent_30d: 0, tfc_bonus_issued: 0, tfc_demo_issued: 0,
  stripe_sales_gbp_30d: 0,
  reg_series: [], act_series: [],
  funnel: [
    { label: "Registered", value: 0, pct: 0 },
    { label: "Demo trial started", value: 0, pct: 0 },
    { label: "Topped up (real TFC)", value: 0, pct: 0 },
    { label: "First FIRE", value: 0, pct: 0 },
    { label: "Journey complete", value: 0, pct: 0 },
  ],
  tiers: { starter_pct: 0, starter_n: 0, pro_pct: 0, pro_n: 0, elite_pct: 0, elite_n: 0 },
  markets: [],
};

const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString("en-GB") : "0");
const gbp = (n: number) => `£${(Number(n) || 0).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

function asArr<T>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[];
  return [];
}
function str(v: unknown, fallback = "—"): string {
  if (v == null || v === "") return fallback;
  return String(v);
}
function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function tierOf(v: unknown): User["tier"] {
  const t = String(v || "Starter");
  if (t === "Elite" || t === "Pro") return t;
  return "Starter";
}
function stateOf(v: unknown): User["state"] {
  const s = String(v || "Inactive");
  if (s === "Trading" || s === "Active") return s;
  return "Inactive";
}
function priorityOf(v: unknown): TicketT["priority"] {
  const p = String(v || "Normal");
  if (p === "Critical" || p === "High") return p;
  return "Normal";
}

function mapUser(raw: any): User {
  return {
    id: str(raw.id ?? raw.user_id, "—"),
    name: str(raw.name ?? raw.full_name ?? raw.display_name, "Unknown"),
    email: str(raw.email, "—"),
    tier: tierOf(raw.tier),
    area: str(raw.area ?? raw.region ?? raw.city, "—"),
    source: str(raw.source ?? raw.acquisition_source, "—"),
    joined: str(raw.joined ?? raw.joined_at ?? raw.created_at, "—"),
    lastActive: str(raw.lastActive ?? raw.last_active ?? raw.last_seen_at, "—"),
    state: stateOf(raw.state ?? raw.status),
    real: num(raw.real ?? raw.real_tfc ?? raw.available_tfc),
    demo: num(raw.demo ?? raw.demo_tfc),
    journeys: num(raw.journeys ?? raw.journeys_total),
    completed: num(raw.completed ?? raw.journeys_completed),
    market: str(raw.market ?? raw.current_market, "—"),
    bot: str(raw.bot ?? raw.bot_status, "—"),
    guardian: str(raw.guardian ?? raw.guardian_status, "—"),
  };
}
function mapTicket(raw: any): TicketT {
  const ledgerRaw = asArr<any>(raw.ledger);
  const ledger: [string, string][] = ledgerRaw.map((row) => {
    if (Array.isArray(row) && row.length >= 2) return [str(row[0]), str(row[1])];
    return [str(row.when ?? row.date ?? row.created_at), str(row.detail ?? row.description ?? row.label)];
  });
  return {
    id: str(raw.id ?? raw.ticket_id),
    subject: str(raw.subject, "Untitled"),
    category: str(raw.category, "General"),
    priority: priorityOf(raw.priority),
    age: str(raw.age ?? raw.age_label, "—"),
    userId: str(raw.userId ?? raw.user_id),
    status: str(raw.status, "Open"),
    cause: str(raw.cause ?? raw.probable_cause, "Diagnostics pending."),
    answer: str(raw.answer ?? raw.suggested_answer, ""),
    stripe: str(raw.stripe ?? raw.last_stripe ?? raw.last_purchase, "—"),
    webhook: str(raw.webhook ?? raw.webhook_status, "—"),
    stage: str(raw.stage ?? raw.journey_stage, "—"),
    ledger,
    events: asArr<any>(raw.events).map((e) => (typeof e === "string" ? e : str(e.detail ?? e.message ?? e))),
  };
}
function mapJourney(raw: any): Journey {
  return {
    user: str(raw.user ?? raw.user_name ?? raw.name, "—"),
    id: str(raw.id ?? raw.journey_id),
    market: str(raw.market, "—"),
    capital: str(raw.capital ?? raw.capital_label, "—"),
    stage: num(raw.stage, 1),
    stages: num(raw.stages, 5),
    bot: str(raw.bot ?? raw.bot_name, "—"),
    risk: str(raw.risk ?? raw.guardian, "—"),
    elapsed: str(raw.elapsed ?? raw.elapsed_label, "—"),
    status: str(raw.status, "Healthy"),
  };
}
function mapPayment(raw: any): Payment {
  return {
    id: str(raw.id ?? raw.payment_id ?? raw.stripe_payment_intent_id),
    user: str(raw.user ?? raw.user_name, "—"),
    pack: str(raw.pack ?? raw.pack_label, "—"),
    tier: str(raw.tier, "Starter"),
    amount: str(raw.amount ?? (raw.amount_gbp != null ? gbp(raw.amount_gbp) : null), "—"),
    status: str(raw.status, "—"),
    when: str(raw.when ?? raw.created_at, "—"),
    refundable: Boolean(raw.refundable ?? raw.unused_refundable),
    amount_gbp: raw.amount_gbp != null ? num(raw.amount_gbp) : undefined,
  };
}
function mapAlert(raw: any): AlertT {
  return {
    id: str(raw.id ?? raw.alert_id),
    sev: str(raw.sev ?? raw.severity, "Info"),
    title: str(raw.title, "Alert"),
    detail: str(raw.detail ?? raw.message, ""),
    action: str(raw.action ?? raw.suggested_action, "—"),
    when: str(raw.when ?? raw.created_at, "—"),
    acked: Boolean(raw.acked ?? raw.acknowledged),
  };
}
function mapOverview(raw: any): Overview {
  if (!raw || typeof raw !== "object") return EMPTY_OVERVIEW;
  const o = { ...EMPTY_OVERVIEW, ...raw };
  o.reg_series = asArr<number>(raw.reg_series ?? raw.registrations_14d).map((n) => num(n));
  o.act_series = asArr<number>(raw.act_series ?? raw.active_14d).map((n) => num(n));
  if (Array.isArray(raw.funnel) && raw.funnel.length) {
    o.funnel = raw.funnel.map((f: any) => ({
      label: str(f.label ?? f.name),
      value: num(f.value ?? f.count),
      pct: num(f.pct ?? f.percent),
    }));
  }
  if (raw.tiers && typeof raw.tiers === "object") {
    o.tiers = {
      starter_pct: num(raw.tiers.starter_pct ?? raw.tiers.Starter?.pct),
      starter_n: num(raw.tiers.starter_n ?? raw.tiers.Starter?.n),
      pro_pct: num(raw.tiers.pro_pct ?? raw.tiers.Pro?.pct),
      pro_n: num(raw.tiers.pro_n ?? raw.tiers.Pro?.n),
      elite_pct: num(raw.tiers.elite_pct ?? raw.tiers.Elite?.pct),
      elite_n: num(raw.tiers.elite_n ?? raw.tiers.Elite?.n),
    };
  }
  o.markets = asArr<any>(raw.markets).map((m) => ({
    name: str(m.name ?? m.market),
    pct: num(m.pct ?? m.percent),
  }));
  return o;
}

function Badge({ children, tone = "gold" }: { children: React.ReactNode; tone?: string }) {
  const c: Record<string, string> = {
    gold: "text-[var(--gold2)] border-[var(--line)] bg-[rgba(212,175,55,.1)]",
    green: "text-emerald-300 border-emerald-400/30 bg-emerald-400/10",
    red: "text-rose-300 border-rose-400/30 bg-rose-400/10",
    amber: "text-amber-300 border-amber-400/30 bg-amber-400/10",
    cyan: "text-sky-300 border-sky-400/30 bg-sky-400/10",
    muted: "text-[var(--muted)] border-[var(--line2)] bg-white/5",
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${c[tone] || c.gold}`}>{children}</span>;
}
function Panel({ title, icon: Icon, right, children, className = "" }: any) {
  return (
    <section className={`rounded-2xl border border-[var(--line2)] bg-[var(--panel)] p-4 sm:p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-widest text-white">{Icon && <Icon size={17} className="text-[var(--gold)]" />}{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}
const inputCls = "w-full rounded-xl border border-[var(--line2)] bg-[#081426] px-3 py-2.5 text-sm font-semibold text-white placeholder:text-slate-500";
const labelCls = "mb-1.5 block text-[11px] font-black uppercase tracking-widest text-[var(--muted)]";
const goldBtn = "inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--gold)] px-4 py-2.5 text-sm font-black text-[#0A1931] hover:bg-[var(--gold2)] disabled:opacity-50";
const ghostBtn = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-white/5 px-4 py-2.5 text-sm font-black text-white hover:bg-white/10";

export default function App() {
  const token = useAdminToken();
  const [tab, setTab] = useState<TabId>("overview");
  const [clock, setClock] = useState(new Date());
  const [paused, setPaused] = useState(false);
  const [confirmPause, setConfirmPause] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [tickets, setTickets] = useState<TicketT[]>([]);
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [alerts, setAlerts] = useState<AlertT[]>([]);
  const [overview, setOverview] = useState<Overview>(EMPTY_OVERVIEW);
  const [monitorHealth, setMonitorHealth] = useState<MonitorHealth[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [ticketId, setTicketId] = useState<string>("");
  const [ticketStatus, setTicketStatus] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState("");
  const [uFilter, setUFilter] = useState("All");
  const [drawer, setDrawer] = useState<User | null>(null);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [issuance, setIssuance] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [acked, setAcked] = useState<Record<string, boolean>>({});
  const [refunds, setRefunds] = useState<Record<string, string>>({});
  const [refundReason, setRefundReason] = useState("");
  const [persistMsg, setPersistMsg] = useState("Waiting for admin session…");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [vForm, setVForm] = useState({ code: "", amount: "500", expiry: "", maxUses: "100", campaign: "", reason: "" });
  const [bForm, setBForm] = useState({ email: "", amount: "", reason: "" });
  const [bonusReview, setBonusReview] = useState<{ email: string; amount: number } | null>(null);
  const [formErr, setFormErr] = useState("");
  const [adminEmails, setAdminEmails] = useState<{ email: string; locked?: boolean }[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = useCallback(async (tok: string) => {
    setPersistMsg("Loading live admin data…");
    setLoadErr("");
    try {
      const [ov, tk, us, lv, vc, py, mon, au, ac] = await Promise.all([
        apiGet<any>("/api/admin/overview", tok),
        apiGet<any>("/api/admin/tickets", tok),
        apiGet<any>("/api/admin/users", tok),
        apiGet<any>("/api/admin/live", tok),
        apiGet<any>("/api/admin/vouchers", tok),
        apiGet<any>("/api/admin/payments", tok),
        apiGet<any>("/api/admin/monitor", tok),
        apiGet<any>("/api/admin/audit", tok),
        apiGet<any>("/api/admin/access", tok),
      ]);

      const mappedUsers = asArr<any>(us.users ?? us.items ?? us).map(mapUser);
      setUsers(mappedUsers);

      const mappedTickets = asArr<any>(tk.tickets ?? tk.items ?? tk).map(mapTicket);
      setTickets(mappedTickets);
      const ts: Record<string, string> = {};
      mappedTickets.forEach((t) => { ts[t.id] = t.status; });
      setTicketStatus(ts);
      setTicketId((prev) => {
        const next = prev && mappedTickets.some((t) => t.id === prev) ? prev : (mappedTickets[0]?.id || "");
        const selected = mappedTickets.find((t) => t.id === next) || mappedTickets[0];
        setAnswer(selected?.answer || "");
        return next;
      });

      setJourneys(asArr<any>(lv.journeys ?? lv.items ?? lv.live ?? lv).map(mapJourney));
      if (typeof lv.pause_new_fire === "boolean") setPaused(lv.pause_new_fire);
      else if (typeof lv.paused === "boolean") setPaused(lv.paused);
      else if (typeof ov.pause_new_fire === "boolean") setPaused(ov.pause_new_fire);

      setOverview(mapOverview(ov.overview ?? ov));

      const mappedVouchers = asArr<any>(vc.vouchers ?? vc.items ?? vc).map((v) => ({
        code: str(v.code),
        amount: num(v.amount ?? v.amount_tfc),
        expiry: str(v.expiry ?? v.expires_at),
        maxUses: num(v.maxUses ?? v.max_uses, 0),
        used: num(v.used ?? v.redemptions, 0),
        campaign: str(v.campaign),
        reason: str(v.reason),
        when: str(v.when ?? v.created_at),
      }));
      setVouchers(mappedVouchers);
      setIssuance(
        asArr<any>(vc.bonuses ?? vc.issuance ?? []).map((b) => ({
          who: str(b.who ?? b.target ?? `${b.user_id || ""} — ${b.user_name || ""}`.trim()),
          amount: num(b.amount ?? b.amount_tfc),
          reason: str(b.reason),
          when: str(b.when ?? b.created_at),
          kind: str(b.kind, "Bonus"),
        })),
      );

      const mappedPayments = asArr<any>(py.payments ?? py.items ?? py).map(mapPayment);
      setPayments(mappedPayments);
      const rf: Record<string, string> = {};
      asArr<any>(py.refund_decisions ?? []).forEach((r) => {
        rf[str(r.paymentId ?? r.payment_id ?? r.id)] = str(r.decision);
      });
      mappedPayments.forEach((p) => {
        if ((p as any).refund_decision) rf[p.id] = String((p as any).refund_decision);
      });
      setRefunds(rf);
      setPayouts(
        asArr<any>(py.payouts ?? py.payout_queue ?? []).map((p) => ({
          label: str(p.label ?? p.title ?? p.who),
          amount: str(p.amount ?? (p.amount_gbp != null ? gbp(p.amount_gbp) : null)),
          detail: str(p.detail ?? p.note ?? p.description),
        })),
      );

      const mappedAlerts = asArr<any>(mon.alerts ?? mon.items ?? mon).map(mapAlert);
      setAlerts(mappedAlerts);
      const ak: Record<string, boolean> = {};
      mappedAlerts.forEach((a) => { if (a.acked) ak[a.id] = true; });
      setAcked(ak);
      setMonitorHealth(
        asArr<any>(mon.health ?? mon.metrics ?? []).map((h) => ({
          label: str(h.label ?? h.name),
          value: str(h.value),
          tone: str(h.tone ?? h.status, "green"),
        })),
      );
      if (typeof mon.pause_new_fire === "boolean") setPaused(mon.pause_new_fire);

      setAudit(
        asArr<any>(au.entries ?? au.audit ?? au.items ?? au).map((a) => ({
          action: str(a.action),
          detail: str(a.detail ?? a.target),
          reason: str(a.reason, "—"),
          when: str(a.when ?? a.created_at ?? a.timestamp),
        })),
      );
      setAdminEmails(
        asArr<any>(ac.emails ?? []).map((row) => ({
          email: str(row.email ?? row, ""),
          locked: Boolean(row.locked),
        })),
      );

      setBForm((p) => {
        if (p.target || !mappedUsers.length) return p;
        return { ...p, target: `${mappedUsers[0].id} — ${mappedUsers[0].name}` };
      });

      setForbidden(false);
      setPersistMsg("Live data loaded — vouchers, audit, tickets, alerts, payments sync from admin APIs.");
    } catch (e: any) {
      if (e?.status === 403) {
        setForbidden(true);
        setPersistMsg("Admin role required.");
        try {
          const sess = await apiGet<{ email?: string }>("/api/member/session", token);
          if (sess.email) setSignedInEmail(sess.email);
        } catch {
          /* session email is optional on the 403 screen */
        }
        return;
      }
      setLoadErr(e?.message || "Failed to load admin data");
      setPersistMsg("Could not load all admin endpoints — showing empty states.");
    }
  }, []);

  useEffect(() => {
    if (!token) {
      setForbidden(false);
      setPersistMsg("Admin sign-in required.");
      return;
    }
    void loadAll(token);
  }, [token, loadAll]);

  useEffect(() => {
    if (!token || tab !== "live") return;
    const id = window.setInterval(() => {
      apiGet<any>("/api/admin/live", token)
        .then((lv) => {
          setJourneys(asArr<any>(lv.journeys ?? lv.items ?? lv.live ?? lv).map(mapJourney));
          if (typeof lv.pause_new_fire === "boolean") setPaused(lv.pause_new_fire);
          else if (typeof lv.paused === "boolean") setPaused(lv.paused);
        })
        .catch(() => { /* keep last good data */ });
    }, 20_000);
    return () => window.clearInterval(id);
  }, [token, tab]);

  async function refresh() {
    if (!token) return;
    await loadAll(token);
  }

  const ticket = tickets.find((t) => t.id === ticketId) || tickets[0] || null;
  const tUser = ticket ? users.find((u) => u.id === ticket.userId) : null;
  const tStatus = ticket ? ticketStatus[ticket.id] || ticket.status : "";

  function selectTicket(t: TicketT) {
    setTicketId(t.id);
    setAnswer(t.answer);
    setNote("");
    setCopied(false);
  }

  async function setTicket(newStatus: string) {
    if (!token || !ticket) return;
    setBusy(true);
    try {
      await apiPost(`/api/admin/tickets/${encodeURIComponent(ticket.id)}/update`, token, {
        status: newStatus,
        internal_note: note,
        suggested_answer: answer,
      });
      setTicketStatus((p) => ({ ...p, [ticket.id]: newStatus }));
      setTickets((p) => p.map((t) => (t.id === ticket.id ? { ...t, status: newStatus, answer } : t)));
      setToast(`${ticket.id} marked ${newStatus}. Recorded in audit log.`);
      await refresh();
    } catch (e: any) {
      setToast(e?.message || "Ticket update failed");
    } finally {
      setBusy(false);
    }
  }

  function copyAnswer() {
    const el = answerRef.current;
    if (el) {
      el.focus();
      el.select();
      try { document.execCommand("copy"); } catch { /* ignore */ }
    }
    setCopied(true);
    setToast("Suggested answer copied — paste it into the user reply.");
  }

  async function togglePause() {
    if (!token) return;
    const next = !paused;
    setConfirmPause(false);
    setBusy(true);
    try {
      await apiPost("/api/admin/system/pause-fire", token, {
        paused: next,
        reason: next ? "Admin kill switch" : "Admin resume",
      });
      setPaused(next);
      setToast(next ? "New FIRE paused. Existing journeys are unaffected." : "New FIRE resumed.");
      await refresh();
    } catch (e: any) {
      setToast(e?.message || "Pause toggle failed");
    } finally {
      setBusy(false);
    }
  }

  async function createVoucher(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    const code = vForm.code.trim().toUpperCase();
    const amt = Number(vForm.amount);
    const max = Number(vForm.maxUses);
    if (!/^[A-Z0-9-]{4,24}$/.test(code)) return setFormErr("Voucher code: 4–24 letters, numbers or hyphens.");
    if (vouchers.some((v) => v.code === code)) return setFormErr("That code already exists.");
    if (!amt || amt < 50 || amt > 50000) return setFormErr("Amount must be 50–50,000 TFC.");
    if (!vForm.expiry) return setFormErr("Set an expiry date.");
    if (!max || max < 1 || max > 10000) return setFormErr("Max uses must be 1–10,000.");
    if (!vForm.campaign.trim() || !vForm.reason.trim()) return setFormErr("Campaign and reason are required for audit.");
    setFormErr("");
    setBusy(true);
    try {
      await apiPost("/api/admin/vouchers", token, {
        code,
        amount_tfc: amt,
        expiry: vForm.expiry,
        max_uses: max,
        campaign: vForm.campaign.trim(),
        reason: vForm.reason.trim(),
      });
      setVForm({ code: "", amount: "500", expiry: "", maxUses: "100", campaign: "", reason: "" });
      setToast(`Voucher ${code} created for ${fmt(amt)} TFC (non-withdrawable service credit).`);
      await refresh();
    } catch (err: any) {
      setFormErr(err?.message || "Voucher create failed");
    } finally {
      setBusy(false);
    }
  }

  function parseBonusAmount(raw: string): number {
    const s = raw.trim().toLowerCase().replace(/[£,\s]/g, "");
    const thousands = s.match(/^(\d+(?:\.\d+)?)k$/);
    const n = thousands ? Number(thousands[1]) * 1000 : Number(s);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return Math.round(n);
  }

  async function issueBonus(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    const email = bForm.email.trim().toLowerCase();
    const amt = parseBonusAmount(bForm.amount);
    if (!email.includes("@")) return setFormErr("Enter the member email, for example inclusivecleaning00@gmail.com.");
    if (!Number.isFinite(amt) || amt < 10 || amt > 500000) {
      return setFormErr("Amount can be 5000, 10000, 20000, or shorthand 5k, 10k, 20k. Up to 500,000 TFC.");
    }
    if (!bForm.reason.trim()) return setFormErr("A reason is required — it goes in the audit log.");
    if (!bonusReview || bonusReview.email !== email || bonusReview.amount !== amt) {
      setBonusReview({ email, amount: amt });
      setFormErr("");
      return;
    }
    setFormErr("");
    setBonusReview(null);
    setBusy(true);
    try {
      await apiPost("/api/admin/bonuses", token, {
        email,
        amount_tfc: amt,
        reason: bForm.reason.trim(),
        idempotency_key: `bonus:${email}:${amt}:${Date.now()}`,
      });
      setBForm({ email, amount: "", reason: "" });
      setToast(`${fmt(amt)} bonus TFC issued to ${email}. It shows on that member's UPRM balance.`);
      await refresh();
    } catch (err: any) {
      const code = String(err?.message || "");
      setFormErr(code === "user_not_found"
        ? `No TradeFlow account for ${email}.`
        : code === "invalid_amount"
          ? "That amount was not accepted. Use 5000, 10000, 20000, 10k, or 20k."
          : code || "Bonus issue failed");
    } finally {
      setBusy(false);
    }
  }

  async function ackAlert(a: AlertT) {
    if (!token) return;
    try {
      await apiPost(`/api/admin/monitor/alerts/${encodeURIComponent(a.id)}/ack`, token);
      setAcked((p) => ({ ...p, [a.id]: true }));
      setToast(`${a.id} acknowledged and recorded.`);
      await refresh();
    } catch (e: any) {
      setToast(e?.message || "Acknowledge failed");
    }
  }

  async function runMonitor() {
    if (!token) return;
    setBusy(true);
    try {
      await apiPost("/api/admin/monitor/run", token);
      setToast("Monitor Bot run requested.");
      await refresh();
    } catch (e: any) {
      setToast(e?.message || "Monitor run failed");
    } finally {
      setBusy(false);
    }
  }

  async function refundDecision(p: Payment, decision: string) {
    if (!token) return;
    if (!refundReason.trim()) {
      setToast("Add a refund decision reason first — it is audited.");
      return;
    }
    const apiDecision = decision.toLowerCase() === "approved" || decision === "approve" ? "approve" : "reject";
    try {
      await apiPost(`/api/admin/payments/${encodeURIComponent(p.id)}/refund-decision`, token, {
        decision: apiDecision,
        reason: refundReason.trim(),
      });
      setRefunds((prev) => ({ ...prev, [p.id]: decision }));
      setToast(`Refund ${decision.toLowerCase()} for ${p.user} (${p.amount}).`);
      await refresh();
    } catch (e: any) {
      setToast(e?.message || "Refund decision failed");
    }
  }

  const filteredUsers = useMemo(
    () =>
      users.filter((u) => {
        const q = query.toLowerCase();
        const hit = !q || `${u.name} ${u.email} ${u.id} ${u.area}`.toLowerCase().includes(q);
        const f = uFilter === "All" || u.state === uFilter || u.tier === uFilter;
        return hit && f;
      }),
    [users, query, uFilter],
  );

  const openTickets = tickets.filter((t) => (ticketStatus[t.id] || t.status) !== "Resolved").length;
  const critAlerts = alerts.filter((a) => a.sev === "Critical" && !acked[a.id]).length;
  const REG = overview.reg_series;
  const ACT = overview.act_series;
  const maxReg = REG.length ? Math.max(...REG, 1) : 1;
  const maxAct = ACT.length ? Math.max(...ACT, 1) : 1;
  const line = (data: number[], max: number) =>
    data.length
      ? data.map((v, i) => `${data.length === 1 ? 0 : (i / (data.length - 1)) * 100},${100 - (v / max) * 88}`).join(" ")
      : "";
  const refundCandidates = payments.filter((p) => p.refundable || /refund/i.test(p.status));
  const refundFocus = refundCandidates[0] || null;
  const tier = overview.tiers;
  const healthRows =
    monitorHealth.length > 0
      ? monitorHealth
      : [
          { label: "Platform health", value: "—", tone: "muted" },
          { label: "API", value: "—", tone: "muted" },
          { label: "Webhook failures", value: "—", tone: "muted" },
          { label: "Stuck journeys", value: String(overview.journeys_stuck || 0), tone: overview.journeys_stuck ? "amber" : "green" },
          { label: "Failed debits", value: "—", tone: "muted" },
          { label: "Double-credit attempts", value: "—", tone: "muted" },
          { label: "Unusual issuance", value: "—", tone: "muted" },
        ];

  if (!token) {
    return (
      <div className="grid min-h-screen w-full place-items-center bg-[var(--surface)] px-4">
        <div className="w-full max-w-md rounded-3xl border border-[var(--line)] bg-[var(--panel)] p-8 text-center">
          <Lock size={36} className="mx-auto text-[var(--gold)]" />
          <h1 className="mt-4 text-2xl font-black text-white">Admin sign-in required</h1>
          <p className="mt-2 text-sm font-semibold text-slate-300">Open Admin Command OS from an authenticated admin session at /app/login, then /app/admin.</p>
        </div>
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="grid min-h-screen w-full place-items-center bg-[var(--surface)] px-4">
        <div className="w-full max-w-md rounded-3xl border border-rose-400/40 bg-[var(--panel)] p-8 text-center">
          <Ban size={36} className="mx-auto text-rose-300" />
          <h1 className="mt-4 text-2xl font-black text-white">Admin role required</h1>
          <p className="mt-2 text-sm font-semibold text-slate-300">
            {signedInEmail
              ? `Signed in as ${signedInEmail}. This account is authenticated but does not have admin access.`
              : "This account is authenticated but does not have admin access (403)."}
          </p>
          <p className="mt-3 text-sm font-semibold text-slate-300">Sign out, then sign in with the allowlisted admin email at /app/login.</p>
        </div>
      </div>
    );
  }

  return (
    <div data-safe-area-inset-root style={{ boxSizing: "border-box", paddingTop: "var(--safe-area-inset-top)" }} className="min-h-screen w-full overflow-x-clip bg-[var(--surface)]">
      {/* HEADER */}
      <header data-safe-area-sticky-top style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-40 border-b border-[var(--line)] bg-[#0A1931]/97 backdrop-blur">
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--gold)] text-[#0A1931]"><ShieldCheck size={24} /></div>
            <div>
              <p className="text-[15px] font-black tracking-wide text-white sm:text-lg">TRADEFLOW <span className="text-[var(--gold)]">ADMIN COMMAND OS</span></p>
              <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--muted)]">Oversight &amp; support answers — never control of user trading or funds</p>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Badge tone={paused ? "red" : "amber"}>{paused ? "● NEW FIRE PAUSED" : "● SYSTEM: STAGED BETA"}</Badge>
            <Badge tone="green"><Lock size={11} /> Security PASS</Badge>
            <Badge tone="green"><Database size={11} /> Backup PASS</Badge>
            <Badge tone="amber">OAuth pending</Badge>
            <Badge tone="cyan"><span className="mono">{clock.toLocaleTimeString("en-GB")}</span> {clock.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</Badge>
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--gold)] px-3 py-1 text-[11px] font-black text-[#0A1931]"><UserCheck size={13} /> ADMIN · Captain</span>
          </div>
        </div>
        <div className="flex gap-1 overflow-x-auto px-3 pb-2 sm:px-5 lg:hidden">
          {TABS.map((t) => {
            const I = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id)} className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-black ${tab === t.id ? "bg-[var(--gold)] text-[#0A1931]" : "bg-white/5 text-slate-200"}`}>
                <I size={14} />{t.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="flex w-full items-start">
        {/* SIDEBAR */}
        <aside className="sticky hidden w-64 shrink-0 self-start p-4 lg:block" style={{ top: "calc(var(--safe-area-inset-top) + 76px)" }}>
          <nav className="space-y-1.5">
            {TABS.map((t) => {
              const I = t.icon;
              const badge = t.id === "tickets" ? openTickets : t.id === "monitor" ? critAlerts : 0;
              return (
                <button key={t.id} onClick={() => setTab(t.id)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-black transition ${tab === t.id ? "bg-[var(--gold)] text-[#0A1931] shadow-[0_8px_30px_rgba(212,175,55,.25)]" : "bg-[var(--panel)] text-slate-200 hover:bg-[var(--panel2)]"}`}>
                  <I size={18} /><span className="flex-1">{t.label}</span>
                  {badge > 0 && <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${tab === t.id ? "bg-[#0A1931] text-[var(--gold2)]" : "bg-rose-500 text-white"}`}>{badge}</span>}
                  {tab === t.id && <ChevronRight size={16} />}
                </button>
              );
            })}
          </nav>
          <div className="mt-4 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4">
            <p className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-[var(--gold)]"><Scale size={15} /> The boundary</p>
            <p className="mt-2 text-[13px] font-semibold leading-relaxed text-slate-300">Admin oversees the platform and answers tickets clearly. No login-as-user. No trading on behalf. User money stays in the user&apos;s own exchange / broker account.</p>
          </div>
          <div className="mt-3 rounded-2xl border border-[var(--line2)] bg-[var(--panel)] p-4 text-[12px] font-semibold leading-relaxed text-[var(--muted)]">
            <p className="font-black uppercase tracking-widest text-slate-200">Confirmed model</p>
            <p className="mt-1">£1 = 100 TFC · Packs £10/20/49/99/299<br />Starter 10% · Pro 7.5% · Elite 5%<br />Min fee 500 TFC · FIRE buffer +500<br />Demo trial 1,000 Demo TFC<br />£50 smile-out · £5 simulator · £35 journey £7/day Mon–Fri · £10 safety · Guardian 8/15/25</p>
          </div>
        </aside>

        {/* MAIN */}
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h1 className="text-[clamp(24px,4vw,38px)] font-black leading-none text-white">{TABS.find((t) => t.id === tab)?.label}</h1>
            <button onClick={() => void refresh()} className={ghostBtn}><RefreshCw size={14} /> Refresh</button>
          </div>
          <p className="mb-4 flex items-center gap-2 text-xs font-bold text-[var(--muted)]"><RefreshCw size={13} className="text-[var(--gold)]" />{persistMsg}{loadErr ? ` · ${loadErr}` : ""}</p>
          {toast && <div className="rise mb-4 flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm font-black text-emerald-200"><Check size={17} />{toast}</div>}

          {/* 1 OVERVIEW */}
          {tab === "overview" && (
            <div className="rise space-y-4">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                {[
                  ["Registrations today", fmt(overview.registrations_today), "Live count", Users],
                  ["Registrations 7d", fmt(overview.registrations_7d), "Rolling week", Users],
                  ["Registrations 30d", fmt(overview.registrations_30d), "Rolling month", TrendingUp],
                  ["Total users", fmt(overview.total_users), "All tiers", Users],
                  ["Active 24h", fmt(overview.active_24h), "Recent activity", Activity],
                  ["Active 7d", fmt(overview.active_7d), "Weekly active", Activity],
                  ["Inactive 30d", fmt(overview.inactive_30d), "Win-back segment", Clock],
                  ["Trading now", fmt(overview.trading_now), "Journeys running", Flame],
                  ["Journeys active", fmt(overview.journeys_active), "Across markets", Zap],
                  ["Journeys completed", fmt(overview.journeys_completed), "Lifetime", BadgeCheck],
                  ["Journeys stuck", fmt(overview.journeys_stuck), "See Monitor", AlertTriangle],
                  ["Open tickets", String(openTickets || overview.open_tickets), `${critAlerts || overview.critical_alerts} critical alert`, LifeBuoy],
                ].map(([l, v, s, I]: any) => (
                  <div key={l} className="rounded-2xl border border-[var(--line2)] bg-[var(--panel)] p-4">
                    <p className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-[var(--muted)]">{l}<I size={15} className="text-[var(--gold)]" /></p>
                    <p className="mt-2 text-[clamp(24px,3vw,34px)] font-black leading-none text-white">{v}</p>
                    <p className="mt-1.5 text-xs font-bold text-slate-400">{s}</p>
                  </div>
                ))}
              </div>
              <div className="grid gap-4 xl:grid-cols-3">
                <Panel title="TFC economy" icon={Coins} className="xl:col-span-1">
                  {[
                    ["TFC sold (30d)", fmt(overview.tfc_sold_30d), `${gbp(overview.stripe_sales_gbp_30d)} in packs`, overview.tfc_sold_30d ? 88 : 0],
                    ["TFC spent on fees (30d)", fmt(overview.tfc_spent_30d), "Journeys + safety", overview.tfc_spent_30d ? 64 : 0],
                    ["Bonus / voucher TFC issued", fmt(overview.tfc_bonus_issued), "Non-withdrawable", overview.tfc_bonus_issued ? 22 : 0],
                    ["Demo TFC issued", fmt(overview.tfc_demo_issued), "1,000 per trial", overview.tfc_demo_issued ? 56 : 0],
                  ].map(([l, v, s, p]: any) => (
                    <div key={l} className="mb-4">
                      <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-bold text-slate-300">{l}</span><span className="mono font-bold text-[var(--gold2)]">{v}</span></div>
                      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-[#9A7B1E] to-[var(--gold)]" style={{ width: p + "%" }} /></div>
                      <p className="mt-1 text-xs font-semibold text-slate-500">{s}</p>
                    </div>
                  ))}
                  <p className="rounded-xl bg-white/5 p-3 text-xs font-bold leading-relaxed text-slate-300">TFC is service credit only — no cash-out. Trading winnings stay in the user&apos;s own exchange / broker account.</p>
                </Panel>
                <Panel title="Registrations & activity — 14 days" icon={TrendingUp} className="xl:col-span-2" right={<div className="flex gap-2"><Badge>Registrations</Badge><Badge tone="cyan">Active users</Badge></div>}>
                  {REG.length === 0 ? (
                    <p className="py-10 text-center text-sm font-bold text-slate-400">No registration series yet.</p>
                  ) : (
                    <>
                      <div className="flex h-44 items-end gap-1.5 sm:gap-2">
                        {REG.map((v, i) => (
                          <div key={i} className="group flex flex-1 flex-col items-center gap-1">
                            <span className="mono text-[10px] font-bold text-[var(--gold2)] opacity-0 group-hover:opacity-100">{v}</span>
                            <div className="w-full rounded-t-md bg-gradient-to-t from-[#7A5E12] to-[var(--gold)]" style={{ height: `${(v / maxReg) * 100}%`, minHeight: 8 }} />
                          </div>
                        ))}
                      </div>
                      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="mt-2 h-20 w-full rounded-xl bg-[#081426] p-1">
                        {ACT.length > 0 && <polyline points={line(ACT, maxAct)} fill="none" stroke="#38BDF8" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />}
                        {REG.length > 0 && <polyline points={line(REG, maxReg)} fill="none" stroke="#D4AF37" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />}
                      </svg>
                      <p className="mt-2 text-xs font-bold text-slate-400">Today: <span className="text-[var(--gold2)]">{fmt(overview.registrations_today)} registrations</span> · <span className="text-sky-300">{fmt(overview.active_24h)} active (24h)</span></p>
                    </>
                  )}
                </Panel>
              </div>
              <div className="grid gap-4 xl:grid-cols-3">
                <Panel title="Conversion funnel" icon={Filter}>
                  {overview.funnel.map((f, i) => (
                    <div key={f.label} className="mb-2.5 flex items-center gap-3">
                      <div className="h-11 rounded-xl bg-gradient-to-r from-[var(--gold)] to-[#8A6D1B] px-3 flex items-center" style={{ width: `${Math.max(34, f.pct)}%` }}><span className="truncate text-xs font-black text-[#0A1931]">{f.label}</span></div>
                      <span className="mono text-sm font-bold text-white">{fmt(f.value)}</span><span className="text-xs font-bold text-slate-500">{f.pct}%</span>
                      {i < overview.funnel.length - 1 && <ArrowRight size={14} className="text-slate-600" />}
                    </div>
                  ))}
                  <p className="mt-2 text-xs font-bold text-slate-400">Biggest drop: demo → top-up. That is where clear answers win customers.</p>
                </Panel>
                <Panel title="Tier split" icon={Gauge}>
                  <div className="flex items-center gap-5">
                    <svg viewBox="0 0 100 100" className="h-36 w-36 shrink-0 -rotate-90">
                      <circle cx="50" cy="50" r="40" fill="none" stroke="#1E3A66" strokeWidth="15" />
                      <circle cx="50" cy="50" r="40" fill="none" stroke="#D4AF37" strokeWidth="15" strokeDasharray="251" strokeDashoffset={251 * (1 - (tier.starter_pct || 0) / 100)} />
                      <circle cx="50" cy="50" r="40" fill="none" stroke="#38BDF8" strokeWidth="15" strokeDasharray="251" strokeDashoffset={251 * (1 - (tier.pro_pct || 0) / 100)} transform={`rotate(${(tier.starter_pct || 0) * 3.6} 50 50)`} />
                      <circle cx="50" cy="50" r="40" fill="none" stroke="#2ED573" strokeWidth="15" strokeDasharray="251" strokeDashoffset={251 * (1 - (tier.elite_pct || 0) / 100)} transform={`rotate(${((tier.starter_pct || 0) + (tier.pro_pct || 0)) * 3.6} 50 50)`} />
                    </svg>
                    <div className="space-y-3 text-sm font-bold">
                      <p><span className="mr-2 inline-block h-3 w-3 rounded bg-[var(--gold)]" />Starter {tier.starter_pct}% · {fmt(tier.starter_n)} · fee 10%</p>
                      <p><span className="mr-2 inline-block h-3 w-3 rounded bg-sky-400" />Pro {tier.pro_pct}% · {fmt(tier.pro_n)} · fee 7.5%</p>
                      <p><span className="mr-2 inline-block h-3 w-3 rounded bg-emerald-400" />Elite {tier.elite_pct}% · {fmt(tier.elite_n)} · fee 5%</p>
                      <p className="text-xs text-slate-500">Minimum fee 500 TFC on every tier.</p>
                    </div>
                  </div>
                </Panel>
                <Panel title="Markets breakdown" icon={Activity}>
                  {overview.markets.length === 0 ? (
                    <p className="py-6 text-center text-sm font-bold text-slate-400">No market data yet.</p>
                  ) : (
                    overview.markets.map((m) => (
                      <div key={m.name} className="mb-3">
                        <div className="flex justify-between text-sm font-bold"><span className="text-slate-200">{m.name}</span><span className="mono text-[var(--gold2)]">{m.pct}%</span></div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-sky-400" style={{ width: m.pct + "%" }} /></div>
                      </div>
                    ))
                  )}
                  <p className="text-xs font-bold text-slate-400">{fmt(overview.trading_now)} trading now · Guardian shields 8 / 15 / 25 armed across live journeys.</p>
                </Panel>
              </div>
            </div>
          )}

          {/* 2 TICKETS */}
          {tab === "tickets" && (
            <div className="rise grid gap-4 xl:grid-cols-5">
              <Panel title={`Ticket queue — ${openTickets} open`} icon={Ticket} className="xl:col-span-2">
                {tickets.length === 0 ? (
                  <p className="py-10 text-center text-sm font-bold text-slate-400">No tickets yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {tickets.map((t) => {
                      const u = users.find((x) => x.id === t.userId);
                      const st = ticketStatus[t.id] || t.status;
                      return (
                        <button key={t.id} onClick={() => selectTicket(t)} className={`w-full rounded-2xl border p-3.5 text-left transition ${ticketId === t.id ? "border-[var(--gold)] bg-[rgba(212,175,55,.1)]" : "border-[var(--line2)] bg-[#081426] hover:border-[var(--line)]"}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="mono text-xs font-bold text-[var(--gold2)]">{t.id}</span>
                            <Badge tone={t.priority === "Critical" ? "red" : t.priority === "High" ? "amber" : "muted"}>{t.priority}</Badge>
                            <Badge tone="cyan">{t.category}</Badge>
                            <span className="ml-auto text-xs font-bold text-slate-400">{t.age} ago</span>
                          </div>
                          <p className="mt-2 font-black text-white [overflow-wrap:anywhere]">{t.subject}</p>
                          <p className="mt-1 text-xs font-bold text-slate-400">{u ? `${u.name} · ${u.tier} · ${u.id}` : t.userId}</p>
                          <p className="mt-2"><Badge tone={st === "Resolved" ? "green" : st === "Escalated" ? "red" : "gold"}>{st}</Badge></p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Panel>
              <div className="space-y-4 xl:col-span-3">
                {!ticket ? (
                  <Panel title="Diagnostic" icon={Eye}>
                    <p className="py-10 text-center text-sm font-bold text-slate-400">Select a ticket to inspect diagnostics.</p>
                  </Panel>
                ) : (
                  <>
                    <Panel title={`Diagnostic — ${ticket.id}`} icon={Eye} right={<Badge tone={tStatus === "Resolved" ? "green" : "gold"}>{tStatus}</Badge>}>
                      <h2 className="text-xl font-black text-white [overflow-wrap:anywhere]">{ticket.subject}</h2>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {[
                          ["User", tUser ? `${tUser.name} (${tUser.id})` : ticket.userId],
                          ["Tier", tUser ? `${tUser.tier} · fee ${tUser.tier === "Elite" ? "5%" : tUser.tier === "Pro" ? "7.5%" : "10%"}` : "—"],
                          ["Real TFC balance", tUser ? fmt(tUser.real) + " TFC" : "—"],
                          ["Demo TFC", tUser ? fmt(tUser.demo) + " Demo TFC" : "—"],
                          ["Last top-up (Stripe)", ticket.stripe],
                          ["Webhook status", ticket.webhook],
                          ["Bot status", tUser?.bot || "—"],
                          ["Guardian", tUser?.guardian || "—"],
                        ].map(([l, v]) => (
                          <div key={l} className="rounded-xl bg-[#081426] p-3">
                            <p className="text-[10px] font-black uppercase tracking-widest text-[var(--muted)]">{l}</p>
                            <p className="mt-1 text-sm font-black text-white [overflow-wrap:anywhere]">{v}</p>
                          </div>
                        ))}
                      </div>
                      <p className="mt-4 text-[11px] font-black uppercase tracking-widest text-[var(--muted)]">Current journey stage timeline</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {["FIRE", "Stage 1", "Stage 2", "Stage 3", "Stage 4", "Stage 5", "Complete"].map((s, i) => (
                          <span key={s} className="flex items-center gap-1.5">
                            <span className={`rounded-lg px-2.5 py-1.5 text-xs font-black ${i === 3 ? "bg-[var(--gold)] text-[#0A1931]" : "bg-white/5 text-slate-400"}`}>
                              {i === 3 && <span className="blink mr-1 inline-block h-2 w-2 rounded-full bg-[#0A1931]" />}{s}
                            </span>
                            {i < 6 && <ChevronRight size={13} className="text-slate-600" />}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-sm font-bold text-slate-300">{ticket.stage}</p>
                      <div className="mt-4 grid gap-4 md:grid-cols-2">
                        <div>
                          <p className="mb-2 text-[11px] font-black uppercase tracking-widest text-[var(--muted)]">Recent ledger</p>
                          {ticket.ledger.length === 0 ? <p className="text-sm font-bold text-slate-400">No ledger rows.</p> : ticket.ledger.map(([d, v]) => (
                            <div key={d + v} className="mb-1.5 flex justify-between gap-3 rounded-lg bg-white/5 px-3 py-2 text-[13px] font-bold"><span className="text-slate-400">{d}</span><span className="text-right text-slate-100">{v}</span></div>
                          ))}
                        </div>
                        <div>
                          <p className="mb-2 text-[11px] font-black uppercase tracking-widest text-[var(--muted)]">Recent system events</p>
                          {ticket.events.length === 0 ? <p className="text-sm font-bold text-slate-400">No events.</p> : ticket.events.map((e) => (
                            <p key={e} className="mb-1.5 rounded-lg bg-white/5 px-3 py-2 text-[13px] font-bold text-slate-200">{e}</p>
                          ))}
                        </div>
                      </div>
                      <div className="mt-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4">
                        <p className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-amber-300"><Siren size={15} /> Probable cause</p>
                        <p className="mt-1.5 text-sm font-semibold leading-relaxed text-amber-50">{ticket.cause}</p>
                      </div>
                    </Panel>
                    <Panel title="Suggested clear answer to user" icon={ClipboardCopy} right={<button onClick={copyAnswer} className={goldBtn}><ClipboardCopy size={15} />{copied ? "Copied" : "Copy answer"}</button>}>
                      <textarea ref={answerRef} value={answer} onChange={(e) => { setAnswer(e.target.value); setCopied(false); }} rows={7} className={inputCls + " leading-relaxed"} aria-label="Suggested answer, editable" />
                      <label className={`${labelCls} mt-4`}>Internal note (audited, never sent to user)</label>
                      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Credited 2,000 TFC manually, webhook replay requested" className={inputCls} />
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button disabled={busy} onClick={() => setTicket("Resolved")} className={goldBtn}><Check size={16} /> Resolve ticket</button>
                        <button disabled={busy} onClick={() => setTicket("Escalated")} className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-black text-white hover:bg-rose-400"><AlertTriangle size={16} /> Escalate</button>
                        <button disabled={busy} onClick={() => setTicket("In progress")} className={ghostBtn}>Mark in progress</button>
                      </div>
                    </Panel>
                  </>
                )}
              </div>
            </div>
          )}

          {/* 3 USERS */}
          {tab === "users" && (
            <div className="rise">
              <Panel title="Searchable user oversight" icon={Users} right={<Badge tone="red"><Eye size={11} /> ADMIN READ-ONLY VIEW</Badge>}>
                <div className="mb-4 flex flex-wrap gap-2">
                  <div className="relative min-w-[220px] flex-1"><Search size={17} className="absolute left-3 top-3 text-slate-500" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, ID or area…" className={inputCls + " pl-10"} /></div>
                  {["All", "Trading", "Active", "Inactive", "Starter", "Pro", "Elite"].map((f) => (
                    <button key={f} onClick={() => setUFilter(f)} className={`rounded-xl px-3.5 py-2.5 text-xs font-black ${uFilter === f ? "bg-[var(--gold)] text-[#0A1931]" : "bg-white/5 text-slate-200"}`}>{f}</button>
                  ))}
                </div>
                <p className="mb-3 rounded-xl bg-white/5 px-3 py-2 text-xs font-bold text-slate-300">Read-only oversight for support answers. There is deliberately no login-as-user and no trade-on-behalf control anywhere in this system.</p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead><tr className="border-b border-[var(--line2)] text-[11px] uppercase tracking-widest text-[var(--muted)]">{["User", "Tier", "State", "Real / Demo TFC", "Journeys", "Market", "Last active", ""].map((h) => <th key={h} className="px-3 py-2.5 font-black">{h}</th>)}</tr></thead>
                    <tbody>
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="border-b border-white/5 hover:bg-white/5">
                          <td className="px-3 py-3"><p className="font-black text-white">{u.name}</p><p className="text-xs font-semibold text-slate-400">{u.id} · {u.email}</p></td>
                          <td className="px-3 py-3"><Badge tone={u.tier === "Elite" ? "green" : u.tier === "Pro" ? "cyan" : "gold"}>{u.tier}</Badge></td>
                          <td className="px-3 py-3"><Badge tone={u.state === "Trading" ? "green" : u.state === "Active" ? "cyan" : "muted"}>{u.state}</Badge></td>
                          <td className="mono px-3 py-3 font-bold text-slate-100">{fmt(u.real)} / {fmt(u.demo)}</td>
                          <td className="px-3 py-3 font-bold text-slate-200">{u.completed} done · {u.journeys} total</td>
                          <td className="px-3 py-3 font-bold text-slate-200">{u.market}</td>
                          <td className="px-3 py-3 font-bold text-slate-300">{u.lastActive}</td>
                          <td className="px-3 py-3"><button onClick={() => setDrawer(u)} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--gold)] px-3 py-2 text-xs font-black text-[#0A1931]"><Eye size={14} /> View</button></td>
                        </tr>
                      ))}
                      {filteredUsers.length === 0 && <tr><td colSpan={8} className="px-3 py-8 text-center font-bold text-slate-400">{users.length ? "No users match that search." : "No users yet."}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          )}

          {/* 4 LIVE */}
          {tab === "live" && (
            <div className="rise space-y-4">
              <div className={`flex flex-wrap items-center gap-4 rounded-2xl border p-5 ${paused ? "border-rose-400/50 bg-rose-500/10" : "border-[var(--line)] bg-[var(--panel)]"}`}>
                <PauseCircle size={34} className={paused ? "text-rose-300" : "text-[var(--gold)]"} />
                <div className="min-w-[220px] flex-1">
                  <p className="text-lg font-black text-white">{paused ? "New FIRE is PAUSED" : "System pause — new FIRE kill switch"}</p>
                  <p className="text-sm font-semibold text-slate-300">Pausing blocks new FIRE only. Existing journeys are unaffected and keep running under Guardian protection.</p>
                </div>
                {!confirmPause
                  ? <button disabled={busy} onClick={() => setConfirmPause(true)} className={paused ? goldBtn : "inline-flex items-center gap-2 rounded-xl bg-rose-500 px-5 py-3 text-sm font-black text-white"}>{paused ? <><PlayCircle size={17} /> Resume new FIRE</> : <><Ban size={17} /> Pause new FIRE</>}</button>
                  : <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-white">Confirm {paused ? "resume" : "pause"}?</span>
                      <button disabled={busy} onClick={() => void togglePause()} className="rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-black text-white">Yes, {paused ? "resume" : "pause"} now</button>
                      <button onClick={() => setConfirmPause(false)} className={ghostBtn}>Cancel</button>
                    </div>}
              </div>
              <Panel title="Ongoing journeys — live feed" icon={Activity} right={<Badge tone="green"><span className="blink h-2 w-2 rounded-full bg-emerald-300" /> {fmt(overview.trading_now || journeys.length)} trading now · polls 20s</Badge>}>
                {journeys.length === 0 ? (
                  <p className="py-10 text-center text-sm font-bold text-slate-400">No journeys.</p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {journeys.map((j) => (
                      <div key={j.id} className="rounded-2xl border border-[var(--line2)] bg-[#081426] p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-black text-white">{j.user}</p>
                          <span className="mono text-xs font-bold text-[var(--gold2)]">{j.id}</span>
                          <span className="ml-auto"><Badge tone={j.status === "Healthy" ? "green" : j.status === "Stuck" ? "red" : "amber"}>{j.status}</Badge></span>
                        </div>
                        <p className="mt-1 text-xs font-bold text-slate-400">{j.market} · {j.capital}</p>
                        <div className="mt-3 flex items-center gap-1.5">
                          {Array.from({ length: j.stages }).map((_, i) => (
                            <span key={i} className={`flex h-9 flex-1 items-center justify-center rounded-lg text-[11px] font-black ${i + 1 < j.stage ? "bg-emerald-400/20 text-emerald-300" : i + 1 === j.stage ? "bg-[var(--gold)] text-[#0A1931]" : "bg-white/5 text-slate-500"}`}>
                              {i + 1 === j.stage && <span className="blink mr-1 h-2 w-2 rounded-full bg-[#0A1931]" />}S{i + 1}
                            </span>
                          ))}
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px] font-black">
                          <span className="rounded-lg bg-white/5 px-1 py-2 text-slate-200">{j.bot}</span>
                          <span className="rounded-lg bg-white/5 px-1 py-2 text-sky-200">{j.risk}</span>
                          <span className="rounded-lg bg-white/5 px-1 py-2 text-slate-200">{j.elapsed} elapsed</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </div>
          )}

          {/* 5 VOUCHERS */}
          {tab === "vouchers" && (
            <div className="rise space-y-4">
              {formErr && <p className="rounded-xl border border-rose-400/40 bg-rose-400/10 px-4 py-3 text-sm font-black text-rose-200">{formErr}</p>}
              <div className="grid gap-4 xl:grid-cols-2">
                <Panel title="Create voucher code" icon={Gift} right={<Badge>Bonus TFC · non-withdrawable</Badge>}>
                  <form onSubmit={createVoucher} className="grid gap-3 sm:grid-cols-2">
                    <div><label className={labelCls}>Code</label><input value={vForm.code} onChange={(e) => setVForm({ ...vForm, code: e.target.value.toUpperCase() })} placeholder="e.g. SUMMER750" className={inputCls} /></div>
                    <div><label className={labelCls}>Amount (TFC)</label><input type="number" value={vForm.amount} onChange={(e) => setVForm({ ...vForm, amount: e.target.value })} className={inputCls} /></div>
                    <div><label className={labelCls}>Expiry</label><input type="date" value={vForm.expiry} onChange={(e) => setVForm({ ...vForm, expiry: e.target.value })} className={inputCls} /></div>
                    <div><label className={labelCls}>Max uses</label><input type="number" value={vForm.maxUses} onChange={(e) => setVForm({ ...vForm, maxUses: e.target.value })} className={inputCls} /></div>
                    <div><label className={labelCls}>Campaign</label><input value={vForm.campaign} onChange={(e) => setVForm({ ...vForm, campaign: e.target.value })} placeholder="e.g. July re-engagement" className={inputCls} /></div>
                    <div><label className={labelCls}>Reason (audited)</label><input value={vForm.reason} onChange={(e) => setVForm({ ...vForm, reason: e.target.value })} placeholder="Why is this being issued?" className={inputCls} /></div>
                    <button disabled={busy} className={goldBtn + " sm:col-span-2"}><Gift size={16} /> Create voucher &amp; save record</button>
                  </form>
                </Panel>
                <Panel title="Issue bonus TFC" icon={Coins} right={<Badge>Non-withdrawable service credit</Badge>}>
                  <form onSubmit={issueBonus} className="grid gap-3">
                    <div>
                      <label className={labelCls}>Member email</label>
                      <input
                        value={bForm.email}
                        onChange={(e) => {
                          setBonusReview(null);
                          setBForm({ ...bForm, email: e.target.value });
                        }}
                        placeholder="inclusivecleaning00@gmail.com"
                        className={inputCls}
                        autoCapitalize="none"
                      />
                      <select
                        value={bForm.email}
                        onChange={(e) => {
                          setBonusReview(null);
                          setBForm({ ...bForm, email: e.target.value });
                        }}
                        className={inputCls + " mt-2"}
                      >
                        <option value="">Pick a real account…</option>
                        {users
                          .filter((u) => u.email && !u.email.endsWith("@tradflow.test"))
                          .map((u) => (
                            <option key={u.id} value={u.email}>
                              {u.email} · {u.name} · {fmt(u.real)} TFC
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Amount (TFC)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={bForm.amount}
                          onChange={(e) => {
                            setBonusReview(null);
                            setBForm({ ...bForm, amount: e.target.value });
                          }}
                          placeholder="5000, 10000, 20000, 10k, 20k"
                          className={inputCls}
                        />
                      </div>
                      <div><label className={labelCls}>Worth in service credit</label><p className="rounded-xl bg-white/5 px-3 py-2.5 text-sm font-black text-[var(--gold2)]">£{(parseBonusAmount(bForm.amount || "0") / 100 || 0).toFixed(2)} · £1 = 100 TFC</p></div>
                    </div>
                    <div><label className={labelCls}>Reason (audited)</label><input value={bForm.reason} onChange={(e) => setBForm({ ...bForm, reason: e.target.value })} placeholder="e.g. Goodwill — missing webhook delay" className={inputCls} /></div>
                    <p data-testid="bonus-parsed" className="text-sm font-black text-[var(--gold2)]">
                      {Number.isFinite(parseBonusAmount(bForm.amount))
                        ? `Parsed ${parseBonusAmount(bForm.amount).toLocaleString()} TFC for ${bForm.email.trim() || "—"}.`
                        : "Amount not parsed yet. Use 500, 5000, 10000, 20000, 1k, 10k, or 20k."}
                    </p>
                    {bonusReview ? (
                      <div data-testid="bonus-confirm" className="rounded-xl border border-[var(--gold)] bg-[rgba(212,175,55,.12)] px-3 py-3 text-sm font-black text-white">
                        Confirm credit of {bonusReview.amount.toLocaleString()} TFC to {bonusReview.email}. Submit again to issue. Nothing is sent until you confirm.
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button disabled={busy} className={goldBtn} type="submit">Confirm credit</button>
                          <button type="button" className="rounded-full bg-white/10 px-4 py-2" onClick={() => setBonusReview(null)}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <button disabled={busy} className={goldBtn} type="submit"><Sparkles size={16} /> Review credit</button>
                    )}
                  </form>
                </Panel>
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                <Panel title="Voucher ledger" icon={Receipt}>
                  {vouchers.length === 0 ? (
                    <p className="py-8 text-center text-sm font-bold text-slate-400">No vouchers yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {vouchers.map((v, i) => (
                        <div key={v.code + i} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#081426] p-3.5">
                          <span className="mono rounded-lg bg-[rgba(212,175,55,.15)] px-2.5 py-1.5 text-sm font-bold text-[var(--gold2)]">{v.code}</span>
                          <div className="min-w-[160px] flex-1">
                            <p className="text-sm font-black text-white">{fmt(Number(v.amount))} TFC · {v.campaign}</p>
                            <p className="text-xs font-semibold text-slate-400">{v.reason} · expires {v.expiry} · {v.when}</p>
                          </div>
                          <div className="text-right">
                            <p className="mono text-sm font-bold text-white">{v.used || 0}/{v.maxUses} used</p>
                            <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[var(--gold)]" style={{ width: Math.min(100, ((v.used || 0) / Math.max(1, v.maxUses)) * 100) + "%" }} /></div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
                <Panel title="Bonus issuance history" icon={History}>
                  {issuance.length === 0 ? (
                    <p className="py-8 text-center text-sm font-bold text-slate-400">No bonus issuance yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {issuance.map((b, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#081426] p-3.5">
                          <Coins size={20} className="text-[var(--gold)]" />
                          <div className="min-w-[160px] flex-1">
                            <p className="text-sm font-black text-white [overflow-wrap:anywhere]">{b.who}</p>
                            <p className="text-xs font-semibold text-slate-400">{b.reason} · {b.when} · non-withdrawable</p>
                          </div>
                          <span className="mono font-bold text-emerald-300">+{fmt(Number(b.amount))} TFC</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>
            </div>
          )}

          {/* 6 PAYMENTS */}
          {tab === "payments" && (
            <div className="rise space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                {[
                  ["Stripe sales (30d)", gbp(overview.stripe_sales_gbp_30d), `${fmt(overview.tfc_sold_30d)} TFC sold`, CircleDollarSign],
                  ["Refund queue", `${refundCandidates.length} waiting`, "Unused packs only", Receipt],
                  ["Payout queue (cash owed)", payouts.length ? `${payouts.length} queued` : "£0", "Referral / bonus cash only", Wallet],
                ].map(([l, v, s, I]: any) => (
                  <div key={l} className="rounded-2xl border border-[var(--line2)] bg-[var(--panel)] p-5">
                    <p className="flex justify-between text-[11px] font-black uppercase tracking-widest text-[var(--muted)]">{l}<I size={16} className="text-[var(--gold)]" /></p>
                    <p className="mt-2 text-3xl font-black text-white">{v}</p>
                    <p className="mt-1 text-xs font-bold text-slate-400">{s}</p>
                  </div>
                ))}
              </div>
              <Panel title="Stripe purchases" icon={CreditCard}>
                {payments.length === 0 ? (
                  <p className="py-8 text-center text-sm font-bold text-slate-400">No payments yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead><tr className="border-b border-[var(--line2)] text-[11px] uppercase tracking-widest text-[var(--muted)]">{["Payment", "User", "Pack", "Tier", "Amount", "Status", "When"].map((h) => <th key={h} className="px-3 py-2.5 font-black">{h}</th>)}</tr></thead>
                      <tbody>
                        {payments.map((p) => (
                          <tr key={p.id} className="border-b border-white/5">
                            <td className="mono px-3 py-3 text-xs font-bold text-[var(--gold2)]">{p.id}</td>
                            <td className="px-3 py-3 font-black text-white">{p.user}</td>
                            <td className="px-3 py-3 font-bold text-slate-200">{p.pack}</td>
                            <td className="px-3 py-3"><Badge>{p.tier}</Badge></td>
                            <td className="mono px-3 py-3 font-bold text-white">{p.amount}</td>
                            <td className="px-3 py-3"><Badge tone={p.status.includes("missing") ? "red" : p.status.includes("Refund") || p.status.includes("refund") ? "amber" : p.status.includes("Failed") || p.status.includes("failed") ? "muted" : "green"}>{p.status}</Badge></td>
                            <td className="px-3 py-3 font-bold text-slate-300">{p.when}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
              <div className="grid gap-4 xl:grid-cols-2">
                <Panel title="Refund workflow — unused packs" icon={Receipt}>
                  {!refundFocus ? (
                    <p className="text-sm font-semibold leading-relaxed text-slate-300">No unused-pack refund candidates in queue.</p>
                  ) : (
                    <>
                      <p className="text-sm font-semibold leading-relaxed text-slate-300">{refundFocus.user} — {refundFocus.pack}. Refunds apply to unused TFC packs only, back to the original card via Stripe.</p>
                      <label className={`${labelCls} mt-4`}>Decision reason (required, audited)</label>
                      <input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="e.g. Pack fully unused, verified in ledger" className={inputCls} />
                      {refunds[refundFocus.id]
                        ? <p className="mt-4"><Badge tone={/approv/i.test(refunds[refundFocus.id]) ? "green" : "red"}>Decision recorded: {refunds[refundFocus.id]}</Badge></p>
                        : (
                          <div className="mt-4 flex flex-wrap gap-2">
                            <button onClick={() => void refundDecision(refundFocus, "Approved")} className={goldBtn}><Check size={16} /> Approve refund {refundFocus.amount}</button>
                            <button onClick={() => void refundDecision(refundFocus, "Rejected")} className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-black text-white"><X size={16} /> Reject</button>
                          </div>
                        )}
                    </>
                  )}
                </Panel>
                <Panel title="Payout queue — cash owed by TradeFlow" icon={Wallet}>
                  {payouts.length === 0 ? (
                    <p className="py-6 text-center text-sm font-bold text-slate-400">No payout queue items.</p>
                  ) : (
                    payouts.map((row) => (
                      <div key={row.label + row.amount} className="mb-2.5 flex flex-wrap items-center gap-3 rounded-xl bg-[#081426] p-3.5">
                        <div className="min-w-[180px] flex-1"><p className="text-sm font-black text-white">{row.label}</p><p className="text-xs font-semibold text-slate-400">{row.detail}</p></div>
                        <span className="mono font-bold text-[var(--gold2)]">{row.amount}</span><Badge tone="amber">Queued</Badge>
                      </div>
                    ))
                  )}
                  <p className="mt-3 rounded-xl border border-[var(--line)] bg-[rgba(212,175,55,.08)] p-3.5 text-[13px] font-bold leading-relaxed text-slate-200">
                    Clear rule: TFC is service credit with no cash-out. This queue is only for cash TradeFlow itself owes (referral / bonus). Trading winnings always stay in the user&apos;s own exchange / broker account — TradeFlow never holds them.
                  </p>
                </Panel>
              </div>
            </div>
          )}

          {/* 7 MONITOR */}
          {tab === "monitor" && (
            <div className="rise space-y-4">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button disabled={busy} onClick={() => void runMonitor()} className={goldBtn}><Bot size={16} /> Run Monitor Bot</button>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
                {healthRows.map((h) => (
                  <div key={h.label} className="rounded-2xl border border-[var(--line2)] bg-[var(--panel)] p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--muted)]">{h.label}</p>
                    <p className="mt-2 text-xl font-black text-white">{h.value}</p>
                    <p className="mt-2"><Badge tone={h.tone}>{h.tone === "green" ? "Healthy" : h.tone === "red" ? "Act now" : h.tone === "amber" ? "Watch" : h.tone === "cyan" ? "Guard held" : "—"}</Badge></p>
                  </div>
                ))}
              </div>
              <Panel title="Monitor Bot alerts feed" icon={Bot} right={<Badge tone={critAlerts ? "red" : "green"}>{critAlerts ? `${critAlerts} critical unacknowledged` : "No critical alerts open"}</Badge>}>
                {alerts.length === 0 ? (
                  <p className="py-8 text-center text-sm font-bold text-slate-400">No alerts.</p>
                ) : (
                  <div className="space-y-3">
                    {alerts.map((a) => {
                      const done = acked[a.id];
                      return (
                        <div key={a.id} className={`rounded-2xl border p-4 ${done ? "border-white/5 bg-white/[.03] opacity-70" : a.sev === "Critical" ? "border-rose-400/50 bg-rose-500/10" : a.sev === "Warning" ? "border-amber-400/40 bg-amber-400/[.07]" : "border-[var(--line2)] bg-[#081426]"}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <Bell size={17} className={a.sev === "Critical" ? "text-rose-300" : a.sev === "Warning" ? "text-amber-300" : "text-sky-300"} />
                            <p className="font-black text-white">{a.title}</p>
                            <Badge tone={a.sev === "Critical" ? "red" : a.sev === "Warning" ? "amber" : "cyan"}>{a.sev}</Badge>
                            <span className="mono text-xs font-bold text-slate-400">{a.id} · {a.when}</span>
                            <span className="ml-auto">{done ? <Badge tone="green"><Check size={11} /> Acknowledged</Badge> : <button onClick={() => void ackAlert(a)} className={goldBtn}><Check size={15} /> Acknowledge</button>}</span>
                          </div>
                          <p className="mt-2 text-sm font-semibold text-slate-300">{a.detail}</p>
                          <p className="mt-2 rounded-xl bg-black/25 px-3 py-2.5 text-[13px] font-bold text-[var(--gold2)]">Bot suggested action: {a.action}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Panel>
            </div>
          )}

          {/* 8 AUDIT */}
          {tab === "audit" && (
            <div className="rise">
              <Panel title="Audit log — every admin action" icon={History} right={<Badge>{audit.length} entries</Badge>}>
                {audit.length === 0 ? (
                  <p className="py-8 text-center text-sm font-bold text-slate-400">No audit entries yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {audit.map((a, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#081426] p-3.5">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[rgba(212,175,55,.14)] text-[var(--gold)]"><History size={18} /></span>
                        <div className="min-w-[200px] flex-1">
                          <p className="text-sm font-black text-white">{a.action} <span className="font-bold text-slate-400">— {a.detail}</span></p>
                          <p className="text-xs font-semibold text-slate-400 [overflow-wrap:anywhere]">Reason: {a.reason}</p>
                        </div>
                        <span className="mono text-xs font-bold text-slate-400">{a.when}</span>
                        <Badge>Admin · Captain</Badge>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-4 text-xs font-bold text-slate-400">Voucher issued, bonus issued, ticket resolved / escalated, alert acknowledged, system pause toggled and refund decisions are written here and saved as records.</p>
              </Panel>
            </div>
          )}

          {tab === "access" && (
            <div className="rise">
              <Panel title="Admin access" icon={ShieldCheck} right={<Badge>{adminEmails.length} admins</Badge>}>
                <p className="mb-4 text-sm font-semibold text-slate-300">Grant Admin Command OS to another email. Owner emails from server config stay locked. The person must register and sign in with that email.</p>
                <div className="space-y-2">
                  {adminEmails.map((row) => (
                    <div key={row.email} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#081426] p-3.5">
                      <p className="flex-1 text-sm font-black text-white">{row.email}</p>
                      {row.locked ? <Badge>Owner</Badge> : (
                        <button
                          className={ghostBtn}
                          onClick={() => {
                            if (!token) return;
                            void apiPost("/api/admin/access/revoke", token, { email: row.email })
                              .then(() => refresh())
                              .then(() => setToast(`Removed ${row.email}`))
                              .catch((e: any) => setToast(e?.message || "Remove failed"));
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <form
                  className="mt-4 flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!token || !newAdminEmail.trim()) return;
                    void apiPost("/api/admin/access", token, { email: newAdminEmail.trim() })
                      .then(() => {
                        setNewAdminEmail("");
                        return refresh();
                      })
                      .then(() => setToast("Admin access granted."))
                      .catch((err: any) => setToast(err?.message || "Grant failed"));
                  }}
                >
                  <input className={inputCls + " min-w-[240px] flex-1"} value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)} placeholder="new.admin@email.com" />
                  <button className={goldBtn} type="submit">Grant admin access</button>
                </form>
              </Panel>
            </div>
          )}

          <p className="py-6 text-center text-[11px] font-bold uppercase tracking-widest text-slate-600">TradeFlow Admin Command OS · Staged beta · Live sync — no secret keys shown, ever</p>
        </main>
      </div>

      {/* USER DRAWER */}
      {drawer && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 pt-[max(1rem,var(--safe-area-inset-top))] pb-6" role="dialog" aria-label={`Read-only view of ${drawer.name}`}>
          <div className="flex min-h-full items-start justify-center px-3 sm:items-center">
            <div className="rise w-full max-w-2xl rounded-3xl border border-[var(--line)] bg-[#0D2142] p-5 sm:p-6">
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex-1">
                  <Badge tone="red"><Eye size={11} /> ADMIN READ-ONLY VIEW</Badge>
                  <h2 className="mt-2 text-2xl font-black text-white">{drawer.name}</h2>
                  <p className="text-sm font-bold text-slate-400">{drawer.id} · {drawer.email} · {drawer.area} · via {drawer.source}</p>
                </div>
                <button onClick={() => setDrawer(null)} aria-label="Close user view" className="rounded-xl bg-white/10 p-2.5 text-white"><X size={19} /></button>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  ["Tier", drawer.tier], ["State", drawer.state], ["Joined", drawer.joined], ["Last active", drawer.lastActive],
                  ["Real TFC", fmt(drawer.real)], ["Demo TFC", fmt(drawer.demo)],
                  ["Journeys", `${drawer.completed} done / ${drawer.journeys} total`], ["Market", drawer.market],
                  ["Bot", drawer.bot], ["Guardian", drawer.guardian], ["Registration area", drawer.area], ["Source", drawer.source],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-[#081426] p-3">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[var(--muted)]">{l}</p>
                    <p className="mt-1 text-sm font-black text-white [overflow-wrap:anywhere]">{v}</p>
                  </div>
                ))}
              </div>
              <p className="mb-2 mt-5 text-[11px] font-black uppercase tracking-widest text-[var(--muted)]">Wallet &amp; recent ledger (their dashboard data)</p>
              {[
                ["Demo trial", drawer.demo > 0 ? `${fmt(drawer.demo)} Demo TFC` : "Demo balance 0"],
                ["Top-up", drawer.real > 0 ? `Balance ${fmt(drawer.real)} TFC` : "No real balance"],
                ["Journey fees", "Min 500 TFC per FIRE · buffer +500"],
              ].map(([l, v]) => (
                <div key={l} className="mb-1.5 flex justify-between gap-3 rounded-lg bg-white/5 px-3 py-2.5 text-sm font-bold"><span className="text-slate-400">{l}</span><span className="text-right text-white">{v}</span></div>
              ))}
              <p className="mt-4 rounded-xl bg-white/5 p-3.5 text-[13px] font-bold leading-relaxed text-slate-300">This view exists so support can answer clearly. It cannot log in as {drawer.name.split(" ")[0]}, place trades, or move funds — by design.</p>
              <button onClick={() => setDrawer(null)} className={goldBtn + " mt-4 w-full"}>Close read-only view</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
