import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady } from './captainSchema.mjs';
import { loadProductionGates } from './productionGates.mjs';
import { igniteCaptain, listAbandonedJourneys } from './captainIgnition.mjs';
import { journeyMoney, journeyNameForIndex, letterForIndex } from './journeyLetters.mjs';
import { dateForStage, formatDayLabel, waitingDateLabel } from './journeyDates.mjs';

const STAGES_UI = [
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

const STAGE_DB = [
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

function stageToIndex(stage) {
  const i = STAGE_DB.indexOf(String(stage || 'ignition'));
  return i >= 0 ? i : 0;
}

function marketLabel(m) {
  const s = String(m || 'crypto');
  if (s === 'forex') return 'Forex';
  if (s === 'indices') return 'Indices';
  if (s === 'scan') return 'Scan';
  return 'Crypto';
}

function buildAnalyticalSummary(j) {
  const amount = Number(j.amount_gbp ?? 0);
  const target = Number(j.target_return_gbp ?? 0);
  const dep = j.deployment || {};
  const sim = j.simulation_result || {};
  const score = Number(j.assessment_score ?? 0);
  const feas = j.feasibility || 'Tight';
  const guardian = Number(j.guardian_threshold ?? 15);
  const money = journeyMoney(amount);
  const dailyCap = money.dailyCap;
  const pl = Number(sim.paper_pl_gbp ?? sim.pl_gbp ?? 0);
  return {
    amount_gbp: amount,
    target_return_gbp: target,
    paper_pl_gbp: pl,
    pl_history: Array.isArray(sim.pl_history) ? sim.pl_history : [0, pl],
    daily_cap_gbp: dailyCap,
    daily_cap_used_pct: Number(sim.cap_used_pct ?? 0),
    assessment_score: score,
    assessment_gate_met: score >= 68,
    feasibility: feas,
    guardian_threshold: guardian,
    deployment: {
      simulator: money.simulator,
      journey: money.journey,
      safety: money.safety,
    },
    win_low: Number(sim.win_low ?? 52),
    win_high: Number(sim.win_high ?? 66),
    paper_only: true,
  };
}

function mapJourneyRow(j, ordinal, heldTfc = 0) {
  const awaiting = (j.gate_status || 'hold') === 'awaiting_approval' && !j.day1_date;
  const idx = awaiting ? stageToIndex('assessment') : stageToIndex(j.current_stage);
  const summary = buildAnalyticalSummary(j);
  const dayDates = [j.day1_date, j.day2_date, j.day3_date, j.day4_date, j.day5_date];
  const pretty = formatDayLabel(j.current_stage, j);
  const stageDate = dateForStage(j, j.current_stage);
  const stageLabel = awaiting
    ? 'Assessment'
    : pretty
      ? stageDate
        ? pretty
        : `${pretty} · ${waitingDateLabel()}`
      : STAGES_UI[idx] || 'Ignition';
  return {
    id: j.id,
    letter: letterForIndex(ordinal),
    name: journeyNameForIndex(ordinal),
    held_tfc: Number(heldTfc) || 0,
    market: marketLabel(j.market),
    status: j.status,
    paused: j.status === 'paused',
    stage_index: idx,
    stage_label: stageLabel,
    day_dates: dayDates,
    legacy_date: j.legacy_date || null,
    plan_score: j.plan_score ?? null,
    market_score: j.market_score ?? null,
    gate_status: j.gate_status || 'hold',
    scan_keep: Boolean(j.scan_keep),
    score_expires_at: j.score_expires_at || null,
    approval_expires_at: j.approval_expires_at || null,
    status_line:
      j.stage_status === 'paused'
        ? `Paused at ${stageLabel} — place saved in Supabase.`
        : awaiting
          ? `Assessment gate OPEN AWAITING APPROVAL — score ${Number(j.assessment_score) || 0}%.`
          : j.current_stage === 'assessment'
            ? `Assessment HOLD ${Number(j.assessment_score) || 0}% — Date set when gate opens.`
            : `${stageLabel} — Captain journey ${j.status}.`,
    ...summary,
    raw: j,
  };
}

export async function loadJourneyFeed(sb, userId, journeyId) {
  const [captainEv, botEv, timeline] = await Promise.all([
    sb
      .from('captain_journey_events')
      .select('id, stage, event_type, message, created_at')
      .eq('journey_id', journeyId)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50),
    sb
      .from('bot_events')
      .select('id, event_type, source, created_at, bot_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30),
    sb
      .from('uprm_timeline')
      .select('id, event_type, message, created_at, metadata')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  const feed = [];
  for (const row of captainEv.data ?? []) {
    feed.push({
      id: row.id,
      journey_id: journeyId,
      bot: 'Captain',
      kind: row.event_type,
      text: row.message,
      at: row.created_at,
      stage: row.stage,
    });
  }
  for (const row of botEv.data ?? []) {
    const meta = row.metadata || {};
    if (meta.journey_id && meta.journey_id !== journeyId) continue;
    feed.push({
      id: row.id,
      journey_id: journeyId,
      bot: row.source || 'Bot',
      kind: row.event_type,
      text: row.event_type,
      at: row.created_at,
    });
  }
  for (const row of timeline.data ?? []) {
    const md = row.metadata || {};
    if (md.journey_id && md.journey_id !== journeyId) continue;
    feed.push({
      id: row.id,
      journey_id: journeyId,
      bot: 'UPRM',
      kind: row.event_type,
      text: row.message,
      at: row.created_at,
    });
  }
  feed.sort((a, b) => new Date(b.at) - new Date(a.at));
  return feed.slice(0, 50);
}

export async function loadEliteSignalsDesk(sb, userId, market = 'all') {
  const { data: signals } = await sb
    .from('elite_signals')
    .select('id, symbol, side, signal_at, wallet_id, raw')
    .order('signal_at', { ascending: false })
    .limit(40);

  const walletIds = [...new Set((signals ?? []).map((s) => s.wallet_id).filter(Boolean))];
  let walletById = {};
  if (walletIds.length) {
    const { data: wallets } = await sb
      .from('elite_wallets')
      .select('id, score, win_rate, wallet_address')
      .in('id', walletIds);
    walletById = Object.fromEntries((wallets ?? []).map((w) => [w.id, w]));
  }

  const { data: watch } = await sb
    .from('user_elite_watchlist')
    .select('wallet_id')
    .eq('user_id', userId);

  const watched = new Set((watch ?? []).map((w) => w.wallet_id));
  const rows = (signals ?? []).map((s, i) => {
    const wallet = walletById[s.wallet_id];
    const sym = String(s.symbol || 'ASSET').toUpperCase();
    const m =
      sym.includes('GBP') || sym.includes('USD') || sym.includes('EUR')
        ? 'Forex'
        : sym.length <= 4
          ? 'Crypto'
          : 'Indices';
    if (market !== 'all' && m.toLowerCase() !== market.toLowerCase()) return null;
    return {
      id: s.id,
      wallet_id: s.wallet_id,
      code: `ELITE-${String(i + 1).padStart(2, '0')}`,
      market: m,
      asset: sym,
      action: s.side === 'buy' ? 'Copy signal — paper size' : 'Watch for confirmation',
      strength: Math.round(Number(wallet?.score ?? 70)),
      win_rate: Math.round(Number(wallet?.win_rate ?? 58)),
      risk: 'Medium',
      source: 'elite_signals',
      source_timestamp: s.signal_at,
      watched: watched.has(s.wallet_id),
      paper: false,
    };
  }).filter(Boolean);

  const hasReal = rows.length > 0;
  if (hasReal) {
    return {
      signals: rows,
      source: 'elite_signals',
      scanned_at: rows[0]?.source_timestamp ?? new Date().toISOString(),
      label: 'On-chain elite wallet signals (Supabase)',
    };
  }

  return {
    signals: [],
    source: 'none',
    scanned_at: null,
    label: 'PAPER/SIMULATOR — no elite_signals rows yet. Connect feed after backup PASS.',
  };
}

function avatarInitials(profile) {
  const name = String(profile?.display_name || 'Trader').trim();
  const fromDb = profile?.avatar_initials;
  if (fromDb) return fromDb;
  return (
    name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'TF'
  );
}

export async function enrichAnalyticalDesk(userId, base, opts = {}) {
  const selectedJourneyId = opts.selectedJourneyId || null;
  const sb = getServiceSupabase();
  if (!sb) {
    return {
      ...base,
      gates: { backup: 'BLOCKED', ddl_multi_journey: 'BLOCKED' },
      analytical: { journeys: [], journey_feed: [], elite: { signals: [], label: 'supabase_offline' } },
    };
  }

  const schemaReady = await captainSchemaReady(sb);
  let journeys = [];
  let selected = null;
  let journeyFeed = [];
  let abandonedJourneys = [];
  let holdsBreakdown = { simulator: 0, journey: 0, safety: 0, total: 0 };
  let journeyHoldsBreakdown = holdsBreakdown;

  if (schemaReady) {
    const [{ data: rows }, { data: holdRows }] = await Promise.all([
      sb
        .from('captain_journeys')
        .select('*')
        .eq('user_id', userId)
        .neq('status', 'abandoned')
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(20),
      sb
        .from('tfc_holds')
        .select('journey_id, hold_type, amount_tfc, status')
        .eq('user_id', userId)
        .eq('status', 'active'),
    ]);
    const heldByJourney = {};
    for (const hold of holdRows ?? []) {
      const id = String(hold.journey_id);
      heldByJourney[id] = Math.round(((heldByJourney[id] || 0) + Number(hold.amount_tfc || 0)) * 100) / 100;
    }
    const { holdBreakdownFromRows } = await import('./holdBreakdown.mjs');
    holdsBreakdown = holdBreakdownFromRows(holdRows);
    journeyHoldsBreakdown = holdsBreakdown;

    journeys = (rows ?? []).map((j, i) => mapJourneyRow(j, i, heldByJourney[j.id] || 0));
    const pick =
      (selectedJourneyId
        ? (rows ?? []).find((j) => j.id === selectedJourneyId)
        : null) ??
      (rows ?? []).find((j) => j.status === 'active' || j.status === 'paused') ??
      (rows ?? [])[(rows ?? []).length - 1];
    if (pick) {
      const ord = (rows ?? []).indexOf(pick);
      selected = mapJourneyRow(pick, ord >= 0 ? ord : 0, heldByJourney[pick.id] || 0);
      journeyHoldsBreakdown = holdBreakdownFromRows(holdRows, pick.id);
      selected.holds_breakdown = journeyHoldsBreakdown;
      journeyFeed = await loadJourneyFeed(sb, userId, pick.id);
    }
    const abandoned = await listAbandonedJourneys(userId);
    abandonedJourneys = abandoned.journeys ?? [];
  } else {
    base.captain = { schema_pending: true, gate: 'backup_before_ddl' };
  }

  const elite = await loadEliteSignalsDesk(sb, userId, 'all');
  const welcomeLine = base.welcome?.[0];
  const eliteCode = elite.signals[0]?.code ?? '—';

  const gates = await loadProductionGates(sb);

  return {
    ...base,
    gates,
    header: {
      display_name: base.profile?.display_name || 'Trader',
      avatar_initials: avatarInitials(base.profile),
      status_line: selected
        ? `Watching ${eliteCode} · Journey ${selected.letter} ${selected.stage_label}`
        : welcomeLine?.message || 'Press FIRE to start Captain Ignition.',
      elite_code: eliteCode,
    },
    analytical: {
      journeys,
      abandoned_journeys: abandonedJourneys,
      selected_journey: selected,
      journey_feed: journeyFeed,
      stages_ui: STAGES_UI,
      elite,
      paper_mode: true,
      held_by_journey: Object.fromEntries(journeys.map((j) => [j.id, j.held_tfc || 0])),
      held_total_tfc: journeys.reduce((s, j) => s + Number(j.held_tfc || 0), 0),
      holds_breakdown: holdsBreakdown,
      journey_holds_breakdown: journeyHoldsBreakdown,
    },
    sync: {
      poll_seconds: 5,
      journey_query_param: 'journey',
    },
  };
}

export async function loadJourneyFeedForId(userId, journeyId) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending' };
  }
  const { data: j } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('user_id', userId)
    .eq('id', journeyId)
    .maybeSingle();
  if (!j || j.deleted_at) return { ok: false, error: 'not_found' };
  const feed = await loadJourneyFeed(sb, userId, journeyId);
  return { ok: true, journey: mapJourneyRow(j, 0), feed };
}

export async function pauseJourneyById(userId, journeyId) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending' };
  }
  const { data: j } = await sb
    .from('captain_journeys')
    .select('id, current_stage, status, deleted_at')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden' };
  if (j.deleted_at || j.status === 'abandoned' || j.status === 'completed') {
    return { ok: false, error: 'journey_closed' };
  }
  const { error } = await sb
    .from('captain_journeys')
    .update({
      status: 'paused',
      stage_status: 'paused',
      paused_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', journeyId)
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };
  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: j.current_stage,
    event_type: 'journey_paused',
    message: 'Journey paused from Analytical UPRM — bots hold position.',
    payload: {},
  });
  await sb.from('uprm_timeline').insert({
    user_id: userId,
    event_type: 'journey_paused',
    message: 'Captain journey paused',
    metadata: { journey_id: journeyId },
  });
  return { ok: true };
}

export async function resumeJourneyById(userId, journeyId) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending' };
  }
  const { data: j } = await sb
    .from('captain_journeys')
    .select('id, current_stage, status, deleted_at')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden' };
  if (j.deleted_at || j.status === 'abandoned' || j.status === 'completed') {
    return { ok: false, error: 'journey_closed' };
  }
  await sb
    .from('captain_journeys')
    .update({
      status: 'paused',
      stage_status: 'paused',
      paused_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('status', 'active')
    .neq('id', journeyId);
  const { error } = await sb
    .from('captain_journeys')
    .update({
      status: 'active',
      stage_status: 'active',
      resumed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', journeyId)
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };
  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: j.current_stage,
    event_type: 'journey_resumed',
    message: 'Journey resumed from Analytical UPRM — crew back on station.',
    payload: {},
  });
  await sb.from('uprm_timeline').insert({
    user_id: userId,
    event_type: 'journey_resumed',
    message: 'Captain journey resumed',
    metadata: { journey_id: journeyId },
  });
  return { ok: true };
}

export async function listAnalyticalJourneys(userId) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending' };
  }
  const { data: rows } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('user_id', userId)
    .neq('status', 'abandoned')
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(20);
  return { ok: true, journeys: (rows ?? []).map((j, i) => mapJourneyRow(j, i)) };
}

export async function useEliteSignal(userId, signalId, journeyId) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  const { data: j } = await sb
    .from('captain_journeys')
    .select('id, user_id, current_stage')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden' };
  const { data: sig } = await sb.from('elite_signals').select('id, symbol, side').eq('id', signalId).maybeSingle();
  const msg = sig
    ? `Elite signal used: ${sig.symbol} (${sig.side}) — paper route only, no live trade.`
    : `Elite signal ${signalId} noted — paper only.`;
  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: j.current_stage,
    event_type: 'elite_signal_used',
    message: msg,
    payload: { signal_id: signalId },
  });
  await sb.from('uprm_timeline').insert({
    user_id: userId,
    event_type: 'elite_signal_used',
    message: msg,
    metadata: { journey_id: journeyId, signal_id: signalId },
  });
  return { ok: true, message: msg };
}

export async function watchEliteWallet(userId, walletId) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  const { error } = await sb.from('user_elite_watchlist').upsert(
    { user_id: userId, wallet_id: walletId, rank: 1 },
    { onConflict: 'user_id,wallet_id' },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export { igniteCaptain, STAGES_UI };