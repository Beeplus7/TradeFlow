/**
 * TradeFlow Admin Command OS — live Supabase queries + mutations.
 * All writes audit-logged. No secrets in responses.
 */
import crypto from 'node:crypto';
import { getServiceSupabase } from './supabaseAdmin.mjs';
import { MIN_FEE_TFC, FIRE_BUFFER_TFC, quoteJourneyFee } from './tfcModel.mjs';
import {
  envAdminEmails,
  listAdminEmails,
  loadDbAdminEmails,
  saveDbAdminEmails,
} from './adminAuth.mjs';

function sbOrFail() {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured', status: 503 };
  return { ok: true, sb };
}

function ageLabel(iso) {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} hr`;
  return `${Math.floor(h / 24)} d`;
}

function fmtWhen(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso);
  }
}

function titleCaseTier(t) {
  const x = String(t || '').toLowerCase();
  if (x === 'elite') return 'Elite';
  if (x === 'pro') return 'Pro';
  return 'Starter';
}

function stageIndex(stage) {
  const order = [
    'ignition',
    'market_scan',
    'simulation',
    'assessment',
    'tfc_holds',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'legacy_uprm',
  ];
  const i = order.indexOf(String(stage || ''));
  return i < 0 ? 1 : Math.min(5, Math.max(1, Math.ceil(((i + 1) / order.length) * 5)));
}

export async function writeAdminAudit({
  adminEmail,
  adminMode,
  action,
  targetType = null,
  targetId = null,
  before = {},
  after = {},
  reason = null,
}) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { error } = await gate.sb.from('admin_audit_log').insert({
    admin_email: adminEmail,
    admin_mode: adminMode,
    action,
    target_type: targetType,
    target_id: targetId == null ? null : String(targetId),
    before,
    after,
    reason,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function adminListAccess() {
  const emails = await listAdminEmails();
  const locked = envAdminEmails();
  return {
    ok: true,
    emails: emails.map((email) => ({
      email,
      locked: locked.includes(email),
      source: locked.includes(email) ? 'env' : 'settings',
    })),
  };
}

export async function adminGrantAccess(admin, body) {
  const email = String(body.email || '')
    .trim()
    .toLowerCase();
  if (!email.includes('@')) return { ok: false, error: 'invalid_email' };
  const before = await listAdminEmails();
  if (before.includes(email)) return { ok: true, emails: before, already: true };
  const db = await loadDbAdminEmails();
  const saved = await saveDbAdminEmails([...db, email], admin.email);
  if (!saved.ok) return saved;
  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'admin_grant',
    targetType: 'admin_emails',
    targetId: email,
    before: { emails: before },
    after: { emails: await listAdminEmails() },
    reason: body.reason || 'grant_admin_access',
  });
  return adminListAccess();
}

export async function adminRevokeAccess(admin, body) {
  const email = String(body.email || '')
    .trim()
    .toLowerCase();
  if (!email.includes('@')) return { ok: false, error: 'invalid_email' };
  if (envAdminEmails().includes(email)) {
    return { ok: false, error: 'owner_email_locked' };
  }
  const before = await listAdminEmails();
  const db = (await loadDbAdminEmails()).filter((e) => e !== email);
  const saved = await saveDbAdminEmails(db, admin.email);
  if (!saved.ok) return saved;
  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'admin_revoke',
    targetType: 'admin_emails',
    targetId: email,
    before: { emails: before },
    after: { emails: await listAdminEmails() },
    reason: body.reason || 'revoke_admin_access',
  });
  return adminListAccess();
}

export async function getPauseNewFire() {
  const gate = sbOrFail();
  if (!gate.ok) return { ok: true, paused: false };
  const { data } = await gate.sb
    .from('system_settings')
    .select('value')
    .eq('key', 'pause_new_fire')
    .maybeSingle();
  return { ok: true, paused: Boolean(data?.value?.paused) };
}

export async function setPauseNewFire(admin, paused, reason) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const before = await getPauseNewFire();
  const value = { paused: Boolean(paused) };
  const { error } = await gate.sb.from('system_settings').upsert({
    key: 'pause_new_fire',
    value,
    updated_by: admin.email,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: error.message };
  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: paused ? 'pause_new_fire' : 'resume_new_fire',
    targetType: 'system_settings',
    targetId: 'pause_new_fire',
    before: { paused: before.paused },
    after: value,
    reason: reason || null,
  });
  return { ok: true, paused: value.paused };
}

async function listAllAuthUsers(sb) {
  const users = [];
  for (let page = 1; page <= 20; page += 1) {
    try {
      const { data } = await sb.auth.admin.listUsers({ page, perPage: 200 });
      const batch = data?.users || [];
      users.push(...batch);
      if (batch.length < 200) break;
    } catch {
      break;
    }
  }
  return users;
}

async function authUserMap(sb, userIds) {
  const map = new Map();
  const ids = [...new Set(userIds.filter(Boolean))];
  for (const id of ids.slice(0, 80)) {
    try {
      const { data } = await sb.auth.admin.getUserById(id);
      if (data?.user) {
        map.set(id, {
          email: data.user.email || '',
          name:
            data.user.user_metadata?.display_name ||
            data.user.user_metadata?.full_name ||
            (data.user.email || '').split('@')[0] ||
            'Member',
          created_at: data.user.created_at,
          last_sign_in_at: data.user.last_sign_in_at,
        });
      }
    } catch {
      /* skip */
    }
  }
  return map;
}

export async function adminOverview() {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const now = Date.now();
  const d1 = new Date(now - 86400000).toISOString();
  const d7 = new Date(now - 7 * 86400000).toISOString();
  const d30 = new Date(now - 30 * 86400000).toISOString();

  const { data: wallets } = await sb
    .from('tfc_wallets')
    .select('user_id, available_tfc, demo_available_tfc, tier, updated_at');
  const walletRows = wallets || [];

  const authUsers = await listAllAuthUsers(sb);
  let totalUsers = Math.max(walletRows.length, authUsers.length);

  const { data: journeys } = await sb
    .from('captain_journeys')
    .select('id, user_id, status, current_stage, market, updated_at, created_at');
  const jrows = journeys || [];
  const activeJ = jrows.filter((j) => j.status === 'active' || j.status === 'paused');
  const completedJ = jrows.filter((j) => j.status === 'completed');
  const stuckJ = activeJ.filter((j) => {
    const ageH = (now - new Date(j.updated_at || j.created_at).getTime()) / 3600000;
    return ageH >= 3 && j.status === 'active';
  });

  const { count: openTickets } = await sb
    .from('support_tickets')
    .select('id', { count: 'exact', head: true })
    .in('status', ['open', 'in_progress', 'escalated']);

  const { count: critAlerts } = await sb
    .from('admin_alerts')
    .select('id', { count: 'exact', head: true })
    .eq('severity', 'critical')
    .is('acknowledged_at', null);

  const { data: purchases30 } = await sb
    .from('tfc_purchases')
    .select('user_id, pack_gbp, tfc_amount, status, paid_at')
    .eq('status', 'paid')
    .gte('paid_at', d30);

  const { data: purchasesAllPaid } = await sb
    .from('tfc_purchases')
    .select('user_id')
    .eq('status', 'paid');

  const { data: ledger30 } = await sb
    .from('tfc_ledger')
    .select('type, amount_tfc, created_at')
    .gte('created_at', d30);

  const sold = (purchases30 || []).reduce((s, p) => s + Number(p.tfc_amount || 0), 0);
  const salesGbp = (purchases30 || []).reduce((s, p) => s + Number(p.pack_gbp || 0), 0);
  const spent = (ledger30 || [])
    .filter((l) => ['spend', 'hold'].includes(l.type) && Number(l.amount_tfc) < 0)
    .reduce((s, l) => s + Math.abs(Number(l.amount_tfc || 0)), 0);
  const bonus = (ledger30 || [])
    .filter((l) => ['admin_bonus', 'voucher'].includes(l.type))
    .reduce((s, l) => s + Number(l.amount_tfc || 0), 0);

  const tierCounts = { starter: 0, pro: 0, elite: 0 };
  for (const w of walletRows) {
    const t = String(w.tier || 'starter').toLowerCase();
    if (t === 'elite') tierCounts.elite += 1;
    else if (t === 'pro') tierCounts.pro += 1;
    else tierCounts.starter += 1;
  }
  const tw = Math.max(1, walletRows.length);
  const active24 = walletRows.filter((w) => w.updated_at && w.updated_at >= d1).length;
  const active7 = walletRows.filter((w) => w.updated_at && w.updated_at >= d7).length;
  const inactive30 = walletRows.filter((w) => !w.updated_at || w.updated_at < d30).length;

  const marketMap = {};
  for (const j of activeJ) {
    const m = String(j.market || 'scan');
    marketMap[m] = (marketMap[m] || 0) + 1;
  }
  const mTotal = Math.max(1, activeJ.length);
  const markets = Object.entries(marketMap).map(([name, n]) => ({
    name,
    pct: Math.round((n / mTotal) * 100),
  }));

  const toppedUp = new Set((purchasesAllPaid || []).map((p) => p.user_id).filter(Boolean)).size;
  const demoStarted = walletRows.filter((w) => Number(w.demo_available_tfc) > 0 || Number(w.available_tfc) > 0).length;
  const firstFire = jrows.filter((j) => ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'tfc_holds'].includes(j.current_stage) || j.status === 'completed').length;
  const funnelBase = Math.max(1, totalUsers);
  const funnel = [
    { label: 'Registered', value: totalUsers, pct: 100 },
    { label: 'Demo trial started', value: demoStarted, pct: Math.round((demoStarted / funnelBase) * 100) },
    { label: 'Topped up (real TFC)', value: toppedUp, pct: Math.round((toppedUp / funnelBase) * 100) },
    { label: 'First FIRE', value: firstFire, pct: Math.round((firstFire / funnelBase) * 100) },
    { label: 'Journey complete', value: completedJ.length, pct: Math.round((completedJ.length / funnelBase) * 100) },
  ];

  const registrationsToday = authUsers.filter((u) => u.created_at && u.created_at >= d1).length;
  const registrations7d = authUsers.filter((u) => u.created_at && u.created_at >= d7).length;
  const registrations30d = authUsers.filter((u) => u.created_at && u.created_at >= d30).length;

  // 14-day series from real registrations / wallet updates
  const reg_series = [];
  const act_series = [];
  for (let i = 13; i >= 0; i -= 1) {
    const start = new Date(now - (i + 1) * 86400000);
    const end = new Date(now - i * 86400000);
    const sIso = start.toISOString();
    const eIso = end.toISOString();
    reg_series.push(
      authUsers.filter((u) => u.created_at && u.created_at >= sIso && u.created_at < eIso).length,
    );
    act_series.push(
      walletRows.filter((w) => w.updated_at && w.updated_at >= sIso && w.updated_at < eIso).length,
    );
  }

  return {
    ok: true,
    overview: {
      registrations_today: registrationsToday,
      registrations_7d: registrations7d,
      registrations_30d: registrations30d,
      total_users: totalUsers,
      active_24h: active24,
      active_7d: active7,
      inactive_30d: inactive30,
      trading_now: activeJ.filter((j) => j.status === 'active').length,
      journeys_active: activeJ.length,
      journeys_completed: completedJ.length,
      journeys_stuck: stuckJ.length,
      open_tickets: openTickets || 0,
      critical_alerts: critAlerts || 0,
      tfc_sold_30d: sold,
      tfc_spent_30d: spent,
      tfc_bonus_issued: bonus,
      tfc_demo_issued: walletRows.reduce((s, w) => s + Number(w.demo_available_tfc || 0), 0),
      stripe_sales_gbp_30d: salesGbp,
      reg_series,
      act_series,
      funnel,
      tiers: {
        starter_n: tierCounts.starter,
        pro_n: tierCounts.pro,
        elite_n: tierCounts.elite,
        starter_pct: Math.round((tierCounts.starter / tw) * 100),
        pro_pct: Math.round((tierCounts.pro / tw) * 100),
        elite_pct: Math.round((tierCounts.elite / tw) * 100),
      },
      markets,
    },
  };
}

export async function adminListUsers({ q = '', filter = 'all' } = {}) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const { data: wallets } = await sb
    .from('tfc_wallets')
    .select('user_id, available_tfc, demo_available_tfc, tier, updated_at')
    .limit(200);
  const rows = wallets || [];
  const { data: journeys } = await sb
    .from('captain_journeys')
    .select('id, user_id, status, market, current_stage, guardian_threshold, updated_at')
    .limit(400);
  const jrows = journeys || [];
  const usersMap = await authUserMap(
    sb,
    rows.map((w) => w.user_id),
  );

  let users = rows.map((w) => {
    const auth = usersMap.get(w.user_id) || {};
    const uj = jrows.filter((j) => j.user_id === w.user_id);
    const live = uj.find((j) => j.status === 'active' || j.status === 'paused');
    const completed = uj.filter((j) => j.status === 'completed').length;
    let state = 'Inactive';
    if (live?.status === 'active') state = 'Trading';
    else if (w.updated_at && Date.now() - new Date(w.updated_at).getTime() < 7 * 86400000) {
      state = 'Active';
    }
    const g = live?.guardian_threshold;
    return {
      id: w.user_id,
      user_id: w.user_id,
      name: auth.name || 'Member',
      email: auth.email || '',
      tier: titleCaseTier(w.tier),
      area: '—',
      source: '—',
      joined: fmtWhen(auth.created_at),
      joined_at: auth.created_at,
      last_active: ageLabel(w.updated_at || auth.last_sign_in_at),
      lastActive: ageLabel(w.updated_at || auth.last_sign_in_at),
      state,
      real: Number(w.available_tfc || 0),
      available_tfc: Number(w.available_tfc || 0),
      demo: Number(w.demo_available_tfc || 0),
      journeys: uj.length,
      completed,
      market: live?.market || '—',
      bot: live
        ? live.status === 'paused'
          ? `Paused — ${live.current_stage}`
          : `Running — ${live.current_stage}`
        : 'Idle',
      guardian: g ? `Guardian ${g}%` : '—',
    };
  });

  const qq = String(q || '').trim().toLowerCase();
  if (qq) {
    users = users.filter(
      (u) =>
        u.email.toLowerCase().includes(qq) ||
        u.name.toLowerCase().includes(qq) ||
        u.id.toLowerCase().includes(qq),
    );
  }
  if (filter === 'trading') users = users.filter((u) => u.state === 'Trading');
  else if (filter === 'active') users = users.filter((u) => u.state === 'Active' || u.state === 'Trading');
  else if (filter === 'inactive') users = users.filter((u) => u.state === 'Inactive');
  else if (['starter', 'pro', 'elite'].includes(filter)) {
    users = users.filter((u) => String(u.tier).toLowerCase() === filter);
  }

  return { ok: true, users, note: 'ADMIN READ-ONLY VIEW' };
}

export async function adminUserDetail(userId) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const list = await adminListUsers({});
  const user = (list.users || []).find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'not_found', status: 404 };
  const { data: ledger } = await sb
    .from('tfc_ledger')
    .select('type, amount_tfc, balance_after, created_at, metadata')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(40);
  const { data: journeys } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(10);
  return {
    ok: true,
    user,
    ledger: ledger || [],
    journeys: journeys || [],
    label: 'ADMIN READ-ONLY VIEW',
  };
}

async function diagnoseTicket(sb, ticket) {
  const userId = ticket.user_id;
  const { data: wallet } = await sb
    .from('tfc_wallets')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  const { data: purchases } = await sb
    .from('tfc_purchases')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(5);
  const lastPaid = (purchases || []).find((p) => p.status === 'paid');
  const { data: ledger } = await sb
    .from('tfc_ledger')
    .select('type, amount_tfc, created_at, stripe_event_id, metadata')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(12);
  const { data: journey } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['active', 'paused'])
    .maybeSingle();
  const { data: events } = journey
    ? await sb
        .from('captain_journey_events')
        .select('created_at, event_type, message, stage')
        .eq('journey_id', journey.id)
        .order('created_at', { ascending: false })
        .limit(12)
    : { data: [] };

  let stripe = 'No purchase yet';
  let webhook = 'n/a';
  if (lastPaid) {
    stripe = `£${lastPaid.pack_gbp} pack — ${lastPaid.status} ${fmtWhen(lastPaid.paid_at)}`;
    const credited = (ledger || []).some(
      (l) =>
        l.type === 'purchase' &&
        Number(l.amount_tfc) === Number(lastPaid.tfc_amount),
    );
    webhook = credited
      ? `Delivered — ledger credit ${Number(lastPaid.tfc_amount).toLocaleString()} TFC`
      : 'MISSING — paid purchase, no matching ledger credit';
  } else if ((purchases || [])[0]) {
    const p = purchases[0];
    stripe = `£${p.pack_gbp} — ${p.status}`;
    webhook = p.status === 'pending' ? 'Awaiting payment' : String(p.status);
  }

  const avail = Number(wallet?.available_tfc || 0);
  const demo = Number(wallet?.demo_available_tfc || 0);
  const tier = wallet?.tier || 'starter';
  let cause = ticket.probable_cause || '';
  let answer = ticket.suggested_answer || '';

  if (!cause) {
    if (lastPaid && webhook.startsWith('MISSING')) {
      cause =
        `Stripe payment succeeded (£${lastPaid.pack_gbp} = ${Number(lastPaid.tfc_amount).toLocaleString()} TFC) but no matching ledger purchase credit. Likely webhook/reconcile gap.`;
      answer = `Hi, I can see your £${lastPaid.pack_gbp} top-up cleared on Stripe, but the credit signal did not post to your wallet. We are reconciling this now — you should not pay again. Please refresh Trade Journey after we confirm the credit.`;
    } else if (avail < MIN_FEE_TFC + FIRE_BUFFER_TFC && demo <= 0) {
      cause = `Balance ${avail} TFC is below fee+buffer requirement (${MIN_FEE_TFC}+${FIRE_BUFFER_TFC}=${MIN_FEE_TFC + FIRE_BUFFER_TFC}).`;
      answer = `Hi, FIRE needs the journey fee plus a ${FIRE_BUFFER_TFC} TFC safety buffer available at the moment you press FIRE. Your available balance is ${avail} TFC, so the system blocked FIRE to protect you. Top up a pack and try again — the buffer is held, not spent.`;
    } else if (journey && journey.status === 'active') {
      const ageH =
        (Date.now() - new Date(journey.updated_at || journey.created_at).getTime()) / 3600000;
      if (ageH >= 3) {
        cause = `Journey stage unchanged for ${ageH.toFixed(1)}h at ${journey.current_stage}. Possible stuck bot or flat market / Guardian hold.`;
        answer = `Hi, I checked your journey — it is still at ${journey.current_stage}. Journeys can wait in quiet markets while Guardian keeps sizing cautious. No extra TFC is charged while it waits. We are monitoring it.`;
      } else {
        cause = `Active journey at ${journey.current_stage}; wallet ${avail} TFC (${titleCaseTier(tier)}).`;
      }
    } else if (demo <= 0 && avail <= 0) {
      cause = 'Demo balance zero and no real TFC — trial finished; top-up needed.';
      answer =
        'Hi, your demo trial has finished. Nothing is owed. Top-ups start at £10 for 1,000 TFC (£1 = 100 TFC). Your trading funds stay in your own exchange — TFC only pays for TradeFlow service.';
    } else {
      cause = `Wallet available ${avail} TFC · demo ${demo} · tier ${titleCaseTier(tier)}.`;
    }
  }

  const ledgerPairs = (ledger || []).map((l) => [
    fmtWhen(l.created_at),
    `${l.type} ${Number(l.amount_tfc) > 0 ? '+' : ''}${Number(l.amount_tfc).toLocaleString()} TFC`,
  ]);
  const eventLines = (events || []).map(
    (e) => `${fmtWhen(e.created_at)} ${e.event_type}: ${e.message}`,
  );

  return {
    cause,
    answer,
    stripe,
    webhook,
    stage: journey
      ? `${journey.current_stage} (${journey.status})`
      : 'No active journey',
    ledger: ledgerPairs,
    events: eventLines,
    wallet: {
      available: avail,
      demo,
      tier: titleCaseTier(tier),
      held: Number(wallet?.held_tfc || 0),
    },
    guardian: journey?.guardian_threshold
      ? `Guardian ${journey.guardian_threshold}%`
      : '—',
  };
}

export async function adminListTickets() {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const { data: tickets, error } = await sb
    .from('support_tickets')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return { ok: false, error: error.message };
  const usersMap = await authUserMap(
    sb,
    (tickets || []).map((t) => t.user_id),
  );
  const out = [];
  for (const t of tickets || []) {
    const diag = await diagnoseTicket(sb, t);
    const priority =
      t.priority === 'critical'
        ? 'Critical'
        : t.priority === 'high'
          ? 'High'
          : 'Normal';
    const statusMap = {
      open: 'Open',
      in_progress: 'In progress',
      escalated: 'Escalated',
      resolved: 'Resolved',
    };
    out.push({
      id: t.id,
      subject: t.subject,
      category: t.category,
      priority,
      age: ageLabel(t.created_at),
      userId: t.user_id,
      user_email: usersMap.get(t.user_id)?.email || '',
      user_name: usersMap.get(t.user_id)?.name || '',
      status: statusMap[t.status] || t.status,
      cause: diag.cause,
      answer: t.suggested_answer || diag.answer,
      suggested_answer: t.suggested_answer || diag.answer,
      probable_cause: t.probable_cause || diag.cause,
      stripe: diag.stripe,
      webhook: diag.webhook,
      stage: diag.stage,
      ledger: diag.ledger,
      events: diag.events,
      internal_note: t.internal_note || '',
      wallet: diag.wallet,
      guardian: diag.guardian,
    });
  }
  return { ok: true, tickets: out };
}

export async function adminUpdateTicket(admin, ticketId, body) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const { data: before } = await sb
    .from('support_tickets')
    .select('*')
    .eq('id', ticketId)
    .maybeSingle();
  if (!before) return { ok: false, error: 'not_found', status: 404 };

  const statusRaw = String(body.status || '').toLowerCase().replace(/\s+/g, '_');
  const statusMap = {
    open: 'open',
    in_progress: 'in_progress',
    'in-progress': 'in_progress',
    escalated: 'escalated',
    resolved: 'resolved',
  };
  const patch = {
    updated_at: new Date().toISOString(),
    assigned_admin: admin.email,
  };
  if (statusRaw && statusMap[statusRaw]) {
    patch.status = statusMap[statusRaw];
    if (patch.status === 'resolved') patch.resolved_at = new Date().toISOString();
  }
  if (body.internal_note != null) patch.internal_note = String(body.internal_note);
  if (body.suggested_answer != null) {
    patch.suggested_answer = String(body.suggested_answer);
    patch.user_visible_reply = String(body.suggested_answer);
  }
  if (body.probable_cause != null) patch.probable_cause = String(body.probable_cause);

  const { data: after, error } = await sb
    .from('support_tickets')
    .update(patch)
    .eq('id', ticketId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'ticket_update',
    targetType: 'support_tickets',
    targetId: ticketId,
    before: { status: before.status, internal_note: before.internal_note },
    after: { status: after.status, internal_note: after.internal_note },
    reason: body.reason || null,
  });

  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId: after.user_id,
      category: 'system',
      title: `Support ticket ${after.status}`,
      body: after.user_visible_reply || after.subject,
      href: '/app/mailbox',
      metadata: { ticket_id: after.id, status: after.status },
    });
  } catch {
    /* non-blocking */
  }

  return { ok: true, ticket: after };
}

export async function createSupportTicket(userId, body) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const subject = String(body.subject || '').trim();
  const message = String(body.message || body.body || '').trim();
  if (!subject || !message) return { ok: false, error: 'subject_and_message_required' };
  const category = String(body.category || 'general')
    .toLowerCase()
    .replace(/\s+/g, '_');
  const allowed = ['top_up', 'trading_hang', 'wallet', 'bot_tier', 'payment', 'general'];
  const cat = allowed.includes(category) ? category : 'general';
  const priority = ['critical', 'high', 'normal'].includes(String(body.priority || '').toLowerCase())
    ? String(body.priority).toLowerCase()
    : 'normal';

  const { data, error } = await gate.sb
    .from('support_tickets')
    .insert({
      user_id: userId,
      category: cat,
      priority,
      subject,
      message,
      status: 'open',
    })
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  // Precompute diagnostic fields
  const diag = await diagnoseTicket(gate.sb, data);
  await gate.sb
    .from('support_tickets')
    .update({
      probable_cause: diag.cause,
      suggested_answer: diag.answer,
      updated_at: new Date().toISOString(),
    })
    .eq('id', data.id);

  return { ok: true, ticket: { ...data, probable_cause: diag.cause, suggested_answer: diag.answer } };
}

export async function listMemberTickets(userId) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { data, error } = await gate.sb
    .from('support_tickets')
    .select('id, subject, category, priority, status, user_visible_reply, created_at, updated_at, resolved_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return { ok: false, error: error.message };
  return { ok: true, tickets: data || [] };
}

export async function adminLiveFeed() {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const pause = await getPauseNewFire();
  const { data: journeys } = await sb
    .from('captain_journeys')
    .select('*')
    .in('status', ['active', 'paused'])
    .order('updated_at', { ascending: false })
    .limit(60);
  const usersMap = await authUserMap(
    sb,
    (journeys || []).map((j) => j.user_id),
  );
  const items = (journeys || []).map((j) => {
    const ageH =
      (Date.now() - new Date(j.updated_at || j.created_at).getTime()) / 3600000;
    let status = 'Healthy';
    if (j.status === 'paused') status = 'Paused';
    else if (ageH >= 3) status = 'Stuck';
    const g = j.guardian_threshold;
    return {
      id: j.id,
      user: usersMap.get(j.user_id)?.name || usersMap.get(j.user_id)?.email || j.user_id.slice(0, 8),
      user_id: j.user_id,
      market: j.market || '—',
      capital: j.amount_gbp != null ? `£${j.amount_gbp}` : '—',
      stage: stageIndex(j.current_stage),
      stages: 5,
      bot: `Stage ${j.current_stage}`,
      risk: g ? `Guardian ${g}%` : 'Guardian —',
      guardian: g ? `Guardian ${g}%` : '—',
      elapsed: ageLabel(j.created_at),
      status,
      stuck: status === 'Stuck',
    };
  });
  return {
    ok: true,
    journeys: items,
    pause_new_fire: pause.paused,
    paused: pause.paused,
  };
}

export async function adminListVouchers() {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { data: vouchers, error } = await gate.sb
    .from('coin_vouchers')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return { ok: false, error: error.message };
  const { data: bonuses } = await gate.sb
    .from('tfc_ledger')
    .select('user_id, amount_tfc, metadata, created_at, type')
    .in('type', ['admin_bonus', 'voucher'])
    .order('created_at', { ascending: false })
    .limit(50);
  const usersMap = await authUserMap(
    gate.sb,
    (bonuses || []).map((b) => b.user_id),
  );
  return {
    ok: true,
    vouchers: (vouchers || []).map((v) => ({
      id: v.id,
      code: v.code,
      amount: Number(v.amount_tfc),
      amount_tfc: Number(v.amount_tfc),
      expiry: v.expires_at ? fmtWhen(v.expires_at) : 'No expiry',
      expires_at: v.expires_at,
      maxUses: v.max_uses,
      max_uses: v.max_uses,
      used: v.used_count,
      used_count: v.used_count,
      campaign: v.campaign || '—',
      reason: v.reason || '—',
      when: fmtWhen(v.created_at),
      active: v.active,
    })),
    bonuses: (bonuses || []).map((b) => ({
      who: usersMap.get(b.user_id)?.email || b.user_id.slice(0, 8),
      amount: Number(b.amount_tfc),
      reason: b.metadata?.reason || b.type,
      when: fmtWhen(b.created_at),
      kind: b.type,
    })),
  };
}

function randomCode() {
  return `TF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function adminCreateVoucher(admin, body) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const amount = Number(body.amount_tfc ?? body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'invalid_amount' };
  const code = String(body.code || randomCode()).trim().toUpperCase();
  const maxUses = Math.max(1, Number(body.max_uses ?? body.maxUses ?? 1) || 1);
  const row = {
    code,
    amount_tfc: amount,
    expires_at: body.expires_at || body.expiry || null,
    max_uses: maxUses,
    campaign: body.campaign || null,
    reason: body.reason || null,
    created_by: admin.email,
    active: true,
  };
  const { data, error } = await gate.sb.from('coin_vouchers').insert(row).select('*').single();
  if (error) return { ok: false, error: error.message };
  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'voucher_create',
    targetType: 'coin_vouchers',
    targetId: data.id,
    after: { code: data.code, amount_tfc: data.amount_tfc, max_uses: data.max_uses },
    reason: body.reason || null,
  });
  return { ok: true, voucher: data };
}

export function parseTfcAmount(raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/[£,\s]/g, '');
  if (!s) return NaN;
  const thousands = s.match(/^(\d+(?:\.\d+)?)k$/);
  const n = thousands ? Number(thousands[1]) * 1000 : Number(s);
  if (!Number.isFinite(n) || n <= 0) return NaN;
  return Math.round(n);
}

export async function adminIssueBonus(admin, body) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  let userId = String(body.user_id || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const amount = parseTfcAmount(body.amount_tfc ?? body.amount);
  const reason = String(body.reason || '').trim();
  const at = new Date().toISOString();

  const reject = async (error, before = {}) => {
    try {
      await writeAdminAudit({
        adminEmail: admin.email,
        adminMode: admin.mode,
        action: 'bonus_issue_rejected',
        targetType: 'tfc_wallets',
        targetId: email || userId || null,
        before,
        after: {
          email: email || null,
          amount_tfc: Number.isFinite(amount) ? amount : null,
          error,
          admin_id: admin.email,
          at,
        },
        reason: reason || null,
      });
    } catch {
      /* a failed audit row must not hide the rejection */
    }
    return { ok: false, error, target_email: email || null };
  };

  if (email) {
    if (!email.includes('@')) return reject('invalid_email');
    const authUsers = await listAllAuthUsers(gate.sb);
    const found = authUsers.find((u) => (u.email || '').trim().toLowerCase() === email);
    if (!found) return reject('user_not_found');
    userId = found.id;
  }
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return reject('user_id_required');
  if (!Number.isFinite(amount) || amount < 10 || amount > 500000) {
    return reject('invalid_amount');
  }
  if (!reason) return reject('reason_required');
  const idem =
    String(body.idempotency_key || '').trim() ||
    `admin_bonus:${userId}:${amount}:${crypto.createHash('sha256').update(reason).digest('hex').slice(0, 12)}`;

  const { data: beforeWallet } = await gate.sb
    .from('v_tfc_wallet')
    .select('available_tfc')
    .eq('user_id', userId)
    .maybeSingle();
  const beforeAvailable = Number(beforeWallet?.available_tfc ?? 0);

  const { data: wallet, error } = await gate.sb.rpc('credit_tfc_admin_grant', {
    p_user_id: userId,
    p_amount: amount,
    p_ledger_type: 'admin_bonus',
    p_idempotency_key: idem,
    p_metadata: {
      reason,
      admin: admin.email,
      non_withdrawable: true,
    },
  });
  if (error) {
    return reject(error.message, { email: email || null, available_tfc: beforeAvailable });
  }

  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'bonus_issue',
    targetType: 'tfc_wallets',
    targetId: email || userId,
    before: { email: email || null, available_tfc: beforeAvailable, admin_id: admin.email },
    after: {
      email: email || null,
      amount_tfc: amount,
      available_tfc: wallet?.available_tfc ?? null,
      admin_id: admin.email,
      at,
      idempotency_key: idem,
    },
    reason,
  });

  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId,
      category: 'payment',
      title: `Bonus credited · ${amount.toLocaleString()} TFC`,
      body: reason,
      href: '/app/trade-journey',
      metadata: { amount_tfc: amount, kind: 'admin_bonus' },
    });
  } catch {
    /* non-blocking */
  }

  return { ok: true, wallet, idempotency_key: idem, target_email: email || null, amount_tfc: amount };
}

export async function redeemVoucher(userId, code) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const c = String(code || '').trim().toUpperCase();
  if (!c) return { ok: false, error: 'code_required' };
  const { data: voucher } = await sb
    .from('coin_vouchers')
    .select('*')
    .eq('code', c)
    .maybeSingle();
  if (!voucher || !voucher.active) return { ok: false, error: 'invalid_voucher' };
  if (voucher.expires_at && new Date(voucher.expires_at).getTime() < Date.now()) {
    return { ok: false, error: 'voucher_expired' };
  }
  const { data: prior } = await sb
    .from('voucher_redemptions')
    .select('id')
    .eq('voucher_id', voucher.id)
    .eq('user_id', userId)
    .maybeSingle();
  if (prior) return { ok: false, error: 'already_redeemed' };
  if (voucher.used_count >= voucher.max_uses) {
    return { ok: false, error: 'voucher_exhausted' };
  }

  const idem = `voucher:${voucher.id}:${userId}`;
  const { data: wallet, error: creditErr } = await sb.rpc('credit_tfc_admin_grant', {
    p_user_id: userId,
    p_amount: Number(voucher.amount_tfc),
    p_ledger_type: 'voucher',
    p_idempotency_key: idem,
    p_metadata: {
      voucher_code: voucher.code,
      campaign: voucher.campaign,
      non_withdrawable: true,
    },
  });
  if (creditErr) return { ok: false, error: creditErr.message };

  const { error: redErr } = await sb.from('voucher_redemptions').insert({
    voucher_id: voucher.id,
    user_id: userId,
    amount_tfc: voucher.amount_tfc,
    idempotency_key: idem,
  });
  if (redErr && redErr.code !== '23505') return { ok: false, error: redErr.message };

  await sb
    .from('coin_vouchers')
    .update({ used_count: voucher.used_count + 1 })
    .eq('id', voucher.id)
    .eq('used_count', voucher.used_count);

  return { ok: true, wallet, amount_tfc: Number(voucher.amount_tfc) };
}

export async function adminListPayments() {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const { data: purchases, error } = await sb
    .from('tfc_purchases')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return { ok: false, error: error.message };
  const usersMap = await authUserMap(
    sb,
    (purchases || []).map((p) => p.user_id),
  );
  const { data: refunds } = await sb
    .from('tfc_refund_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  const refundByPurchase = new Map((refunds || []).map((r) => [r.purchase_id, r]));

  const payments = [];
  for (const p of purchases || []) {
    const { count: ledgerHits } = await sb
      .from('tfc_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', p.user_id)
      .eq('type', 'purchase')
      .eq('amount_tfc', p.tfc_amount);
    let status = p.status;
    if (p.status === 'paid' && !(ledgerHits > 0)) status = 'Paid — credit missing';
    else if (p.status === 'paid') status = 'Paid — credited';
    else if (p.status === 'refunded') status = 'Refunded';
    const rr = refundByPurchase.get(p.id);
    if (rr?.status === 'pending') status = 'Refund requested — unused';
    payments.push({
      id: p.id,
      user: usersMap.get(p.user_id)?.name || usersMap.get(p.user_id)?.email || '—',
      user_id: p.user_id,
      pack: `£${p.pack_gbp} pack · ${Number(p.tfc_amount).toLocaleString()} TFC`,
      tier: titleCaseTier(p.tier),
      amount: `£${Number(p.pack_gbp).toFixed(2)}`,
      amount_gbp: Number(p.pack_gbp),
      status,
      when: fmtWhen(p.paid_at || p.created_at),
      refundable: p.status === 'paid' && (!rr || rr.status === 'pending'),
      stripe_checkout_session_id: p.stripe_checkout_session_id
        ? `${String(p.stripe_checkout_session_id).slice(0, 14)}…`
        : null,
      payment_intent: p.stripe_payment_intent_id
        ? `${String(p.stripe_payment_intent_id).slice(0, 12)}…`
        : null,
    });
  }

  return {
    ok: true,
    payments,
    refunds: refunds || [],
    payouts: [
      {
        label: 'Cash owed by TradeFlow',
        amount: '£0.00',
        detail: 'TFC is service credit — no user cash-out queue. Stripe refunds only for unused packs after admin approval.',
      },
    ],
    note: 'TFC has no cash-out. Refunds return money via Stripe to original payment method only.',
  };
}

export async function adminRefundDecision(admin, purchaseId, body) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const decision = String(body.decision || '').toLowerCase();
  const reason = String(body.reason || '').trim();
  if (!['approve', 'reject'].includes(decision)) return { ok: false, error: 'invalid_decision' };
  if (!reason) return { ok: false, error: 'reason_required' };

  const { data: purchase } = await sb
    .from('tfc_purchases')
    .select('*')
    .eq('id', purchaseId)
    .maybeSingle();
  if (!purchase) return { ok: false, error: 'not_found', status: 404 };

  let { data: reqRow } = await sb
    .from('tfc_refund_requests')
    .select('*')
    .eq('purchase_id', purchaseId)
    .maybeSingle();
  if (!reqRow) {
    const { data: created, error: cErr } = await sb
      .from('tfc_refund_requests')
      .insert({
        purchase_id: purchaseId,
        user_id: purchase.user_id,
        status: 'pending',
        reason: 'admin_queue',
      })
      .select('*')
      .single();
    if (cErr) return { ok: false, error: cErr.message };
    reqRow = created;
  }

  if (decision === 'reject') {
    const { data: after, error } = await sb
      .from('tfc_refund_requests')
      .update({
        status: 'rejected',
        admin_email: admin.email,
        decision_reason: reason,
        decided_at: new Date().toISOString(),
      })
      .eq('id', reqRow.id)
      .select('*')
      .single();
    if (error) return { ok: false, error: error.message };
    await writeAdminAudit({
      adminEmail: admin.email,
      adminMode: admin.mode,
      action: 'refund_reject',
      targetType: 'tfc_refund_requests',
      targetId: reqRow.id,
      before: { status: reqRow.status },
      after: { status: 'rejected' },
      reason,
    });
    return { ok: true, refund: after };
  }

  // approve → Stripe refund to original payment method
  const secret = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET;
  if (!secret) return { ok: false, error: 'stripe_not_configured', status: 503 };
  const pi = purchase.stripe_payment_intent_id;
  if (!pi) return { ok: false, error: 'missing_payment_intent' };

  const refundRes = await fetch('https://api.stripe.com/v1/refunds', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      payment_intent: pi,
      reason: 'requested_by_customer',
    }),
  });
  const refundJson = await refundRes.json().catch(() => ({}));
  if (!refundRes.ok) {
    return { ok: false, error: refundJson.error?.message || 'stripe_refund_failed' };
  }

  await sb
    .from('tfc_purchases')
    .update({ status: 'refunded' })
    .eq('id', purchaseId);

  // Debit unused TFC if still available (best-effort; never below 0)
  const { data: wallet } = await sb
    .from('tfc_wallets')
    .select('available_tfc')
    .eq('user_id', purchase.user_id)
    .maybeSingle();
  const debit = Math.min(Number(purchase.tfc_amount || 0), Number(wallet?.available_tfc || 0));
  if (debit > 0) {
    const afterBal = Math.max(0, Number(wallet.available_tfc) - debit);
    await sb
      .from('tfc_wallets')
      .update({ available_tfc: afterBal, updated_at: new Date().toISOString() })
      .eq('user_id', purchase.user_id);
    await sb
      .from('tfc_ledger')
      .insert({
        user_id: purchase.user_id,
        type: 'refund',
        amount_tfc: -debit,
        balance_after: afterBal,
        idempotency_key: `refund_debit:${purchaseId}`,
        metadata: { purchase_id: purchaseId, stripe_refund_id: refundJson.id },
      })
      .catch(() => null);
  }

  const { data: after, error } = await sb
    .from('tfc_refund_requests')
    .update({
      status: 'refunded',
      admin_email: admin.email,
      decision_reason: reason,
      decided_at: new Date().toISOString(),
      stripe_refund_id: refundJson.id,
    })
    .eq('id', reqRow.id)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'refund_approve',
    targetType: 'tfc_purchases',
    targetId: purchaseId,
    before: { status: purchase.status },
    after: { status: 'refunded', stripe_refund_id: refundJson.id },
    reason,
  });

  return { ok: true, refund: after, stripe_refund_id: refundJson.id };
}

export async function adminListAudit({ limit = 100 } = {}) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { data, error } = await gate.sb
    .from('admin_audit_log')
    .select('id, admin_email, admin_mode, action, target_type, target_id, reason, created_at, before, after')
    .order('created_at', { ascending: false })
    .limit(Math.min(200, Number(limit) || 100));
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    entries: (data || []).map((e) => ({
      id: e.id,
      action: e.action,
      detail: `${e.target_type || ''} ${e.target_id || ''}`.trim() || e.action,
      reason: e.reason || '—',
      when: fmtWhen(e.created_at),
      admin: e.admin_email,
      mode: e.admin_mode,
    })),
  };
}

export async function adminMonitor() {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const { data: alerts } = await sb
    .from('admin_alerts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  const { count: webhookGaps } = await sb
    .from('tfc_purchases')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'paid');

  // Approximate missing credits: paid purchases without ledger (sampled)
  const { data: paid } = await sb
    .from('tfc_purchases')
    .select('id, user_id, tfc_amount, paid_at')
    .eq('status', 'paid')
    .order('paid_at', { ascending: false })
    .limit(30);
  let missingCredits = 0;
  for (const p of paid || []) {
    const { count } = await sb
      .from('tfc_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', p.user_id)
      .eq('type', 'purchase')
      .eq('amount_tfc', p.tfc_amount);
    if (!(count > 0)) missingCredits += 1;
  }

  const live = await adminLiveFeed();
  const stuck = (live.journeys || []).filter((j) => j.stuck).length;

  const health = [
    { label: 'API', value: 'OK', tone: 'green' },
    { label: 'Supabase', value: 'OK', tone: 'green' },
    { label: 'Webhook gaps', value: String(missingCredits), tone: missingCredits ? 'red' : 'green' },
    { label: 'Stuck journeys', value: String(stuck), tone: stuck ? 'amber' : 'green' },
    { label: 'Paid packs (sample)', value: String(webhookGaps || 0), tone: 'cyan' },
    { label: 'Open alerts', value: String((alerts || []).filter((a) => !a.acknowledged_at).length), tone: 'amber' },
    { label: 'FIRE pause', value: live.paused ? 'ON' : 'OFF', tone: live.paused ? 'red' : 'green' },
  ];

  return {
    ok: true,
    health,
    alerts: (alerts || []).map((a) => ({
      id: a.id,
      sev: a.severity === 'critical' ? 'Critical' : a.severity === 'warning' ? 'Warning' : 'Info',
      title: a.title,
      detail: a.detail,
      action: a.suggested_action || '—',
      when: fmtWhen(a.created_at),
      acked: Boolean(a.acknowledged_at),
    })),
  };
}

export async function adminAckAlert(admin, alertId) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { data, error } = await gate.sb
    .from('admin_alerts')
    .update({
      acknowledged_at: new Date().toISOString(),
      acknowledged_by: admin.email,
    })
    .eq('id', alertId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };
  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'alert_ack',
    targetType: 'admin_alerts',
    targetId: alertId,
    after: { acknowledged: true },
  });
  return { ok: true, alert: data };
}

export async function adminRunMonitor(admin) {
  const gate = sbOrFail();
  if (!gate.ok) return gate;
  const { sb } = gate;
  const created = [];

  const { data: paid } = await sb
    .from('tfc_purchases')
    .select('id, user_id, pack_gbp, tfc_amount, paid_at, stripe_checkout_session_id')
    .eq('status', 'paid')
    .order('paid_at', { ascending: false })
    .limit(40);
  for (const p of paid || []) {
    const { count } = await sb
      .from('tfc_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', p.user_id)
      .eq('type', 'purchase')
      .eq('amount_tfc', p.tfc_amount);
    if (!(count > 0)) {
      const { data: existing } = await sb
        .from('admin_alerts')
        .select('id')
        .eq('title', 'Webhook missing for paid top-up')
        .contains('metadata', { purchase_id: p.id })
        .is('acknowledged_at', null)
        .maybeSingle();
      if (!existing) {
        const { data: alert } = await sb
          .from('admin_alerts')
          .insert({
            severity: 'critical',
            title: 'Webhook missing for paid top-up',
            detail: `Purchase ${p.id.slice(0, 8)} £${p.pack_gbp} paid, no ledger credit.`,
            suggested_action: 'Reconcile Stripe session / replay webhook after ledger check.',
            source: 'monitor',
            metadata: { purchase_id: p.id },
          })
          .select('*')
          .single();
        if (alert) created.push(alert);
      }
    }
  }

  const live = await adminLiveFeed();
  const stuck = (live.journeys || []).filter((j) => j.stuck);
  if (stuck.length) {
    const stuckTitle = `${stuck.length} journey(s) stuck over 3 hours`;
    const { data: existingStuck } = await sb
      .from('admin_alerts')
      .select('id')
      .eq('title', stuckTitle)
      .is('acknowledged_at', null)
      .maybeSingle();
    if (!existingStuck) {
      const { data: alert } = await sb
        .from('admin_alerts')
        .insert({
          severity: 'warning',
          title: stuckTitle,
          detail: stuck
            .slice(0, 5)
            .map((j) => `${j.id.slice(0, 8)} ${j.market} stage ${j.stage}`)
            .join('; '),
          suggested_action: 'Check Guardian hold + market flatness; message users before they ticket.',
          source: 'monitor',
        })
        .select('*')
        .single();
      if (alert) created.push(alert);
    }
  }

  await writeAdminAudit({
    adminEmail: admin.email,
    adminMode: admin.mode,
    action: 'monitor_run',
    targetType: 'admin_alerts',
    after: { created: created.length },
  });

  return adminMonitor();
}

// silence unused import warning for quoteJourneyFee in diagnose if tree-shaken
void quoteJourneyFee;
