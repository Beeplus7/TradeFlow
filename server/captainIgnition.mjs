import crypto from 'node:crypto';
import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady } from './captainSchema.mjs';
import { journeyNameForIndex, letterForIndex, stageLabel } from './journeyLetters.mjs';

const STAGES = [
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

const PREP_STAGES = new Set(['ignition', 'market_scan', 'simulation', 'assessment', 'tfc_holds']);

export function journeyIsPrepStage(stage) {
  return PREP_STAGES.has(String(stage || 'ignition'));
}

export function journeyIsDeleted(row) {
  return Boolean(row?.deleted_at);
}

function ownerHash(userId) {
  return crypto.createHash('sha256').update(String(userId)).digest('hex');
}

function mapAbandonedJourney(row) {
  return {
    id: row.id,
    status: row.status,
    market: row.market,
    amount_gbp: row.amount_gbp,
    target_return_gbp: row.target_return_gbp,
    current_stage: row.current_stage,
    stage_label: stageLabel(row.current_stage),
    abandoned_at: row.abandoned_at || row.paused_at || row.updated_at || row.created_at,
    label: `${String(row.market || 'scan').toUpperCase()} · abandoned`,
  };
}

export async function listAbandonedJourneys(userId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data, error } = await sb
    .from('captain_journeys')
    .select('id, status, market, amount_gbp, target_return_gbp, current_stage, abandoned_at, paused_at, updated_at, created_at, deleted_at')
    .eq('user_id', userId)
    .eq('status', 'abandoned')
    .is('deleted_at', null)
    .order('abandoned_at', { ascending: false })
    .limit(20);
  if (error) return { ok: false, error: error.message };
  return { ok: true, journeys: (data ?? []).map(mapAbandonedJourney) };
}

/** PAPER/SIMULATOR scan — not live exchange prices. */
const SCAN_PROTO = {
  crypto: {
    source: 'paper_prototype',
    items: [
      { name: 'BTC', note: 'Most traded in the system right now', signal: 78 },
      { name: 'ETH', note: 'Strong follow-through behind BTC', signal: 71 },
      { name: 'SOL', note: 'Selling pressure easing', signal: 64 },
    ],
    elite: 'Elite wallets in the prototype feed are accumulating BTC on dips.',
    win_range: '55–68%',
  },
  forex: {
    source: 'paper_prototype',
    items: [
      { name: 'EUR/USD', note: 'Most traded pair in the system', signal: 72 },
      { name: 'GBP/USD', note: 'Steady range, clean levels', signal: 68 },
      { name: 'USD/JPY', note: 'Momentum building, higher risk', signal: 61 },
    ],
    elite: 'Elite wallets favour EUR/USD longs in the prototype feed.',
    win_range: '52–64%',
  },
  indices: {
    source: 'paper_prototype',
    items: [
      { name: 'S&P 500', note: 'Most traded index', signal: 74 },
      { name: 'Nasdaq 100', note: 'Tech leading', signal: 70 },
      { name: 'FTSE 100', note: 'Quiet, defensive rotation', signal: 58 },
    ],
    elite: 'Elite wallets adding to broad indices in the prototype feed.',
    win_range: '54–66%',
  },
};

function feasibility(amount, target) {
  const r = amount > 0 ? target / amount : 1;
  if (r <= 0.25) return { label: 'Possible', score: 82, decision: 'GO' };
  if (r <= 0.6) return { label: 'Tight', score: 68, decision: 'GO' };
  return { label: 'Unrealistic', score: 31, decision: 'NO_GO' };
}

async function schemaOrBlocked(sb) {
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  if (!(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending', gate: 'backup_before_ddl' };
  }
  return { ok: true };
}

export async function loadCaptainContext(userId, selectedJourneyId = null) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;

  const [
    profileRes,
    journeysRes,
    historyRes,
    timelineRes,
    daysRes,
    walletRes,
    holdsRes,
  ] = await Promise.all([
    sb.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
    sb
      .from('captain_journeys')
      .select('*')
      .eq('user_id', userId)
      .neq('status', 'abandoned')
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .limit(20),
    sb
      .from('captain_journeys')
      .select('id, market, amount_gbp, target_return_gbp, current_stage, status, created_at')
      .eq('user_id', userId)
      .neq('status', 'abandoned')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(20),
    sb
      .from('uprm_timeline')
      .select('event_type, message, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(12),
    sb.from('journey_days').select('day, status, task').eq('user_id', userId),
    sb.from('v_tfc_wallet').select('*').eq('user_id', userId).maybeSingle(),
    sb.from('tfc_holds').select('journey_id, hold_type, amount_tfc, status').eq('user_id', userId).eq('status', 'active'),
  ]);

  const { formatDayLabel, waitingDateLabel } = await import('./journeyDates.mjs');
  const journeys = (journeysRes.data ?? []).map((row, i) => ({
    ...row,
    letter: letterForIndex(i),
    name: journeyNameForIndex(i),
    stage_display: formatDayLabel(row.current_stage, row) || stageLabel(row.current_stage),
    waiting_dates: !row.day1_date,
    waiting_date_label: waitingDateLabel(),
  }));
  const selected =
    (selectedJourneyId ? journeys.find((j) => j.id === selectedJourneyId) : null) ||
    journeys.find((j) => j.status === 'active') ||
    journeys.find((j) => j.status === 'paused') ||
    journeys[journeys.length - 1] ||
    null;
  const holds = holdsRes.data ?? [];
  const heldByJourney = {};
  for (const hold of holds) {
    const id = String(hold.journey_id);
    heldByJourney[id] = Math.round(((heldByJourney[id] || 0) + Number(hold.amount_tfc || 0)) * 100) / 100;
  }
  const { holdBreakdownFromRows } = await import('./holdBreakdown.mjs');
  const holdsBreakdown = holdBreakdownFromRows(holds);
  const journeyHoldsBreakdown = selected?.id ? holdBreakdownFromRows(holds, selected.id) : holdsBreakdown;

  let pauseNewFire = false;
  try {
    const { getPauseNewFire } = await import('./adminCommand.mjs');
    const pauseState = await getPauseNewFire();
    pauseNewFire = Boolean(pauseState.paused);
  } catch {
    pauseNewFire = false;
  }

  let assessmentScans = [];
  if (selected?.id) {
    const { data: scans } = await sb
      .from('captain_assessment_scans')
      .select('id, plan_score, market_score, total_score, gate_status, created_at')
      .eq('journey_id', selected.id)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(12);
    assessmentScans = scans ?? [];
  }

  const abandoned = await listAbandonedJourneys(userId);

  return {
    ok: true,
    profile: profileRes.data,
    journey: selected,
    journeys,
    abandoned_journeys: abandoned.journeys ?? [],
    assessment_scans: assessmentScans,
    selected_journey_id: selected?.id || null,
    holds_by_journey: heldByJourney,
    held_total_tfc: Object.values(heldByJourney).reduce((s, n) => s + Number(n || 0), 0),
    holds_breakdown: holdsBreakdown,
    journey_holds_breakdown: journeyHoldsBreakdown,
    wallet_truth: {
      available_tfc: Number(walletRes.data?.available_tfc ?? 0),
      held_tfc: Number(walletRes.data?.held_tfc ?? 0),
      total_tfc:
        Number(walletRes.data?.available_tfc ?? 0) + Number(walletRes.data?.held_tfc ?? 0),
    },
    prior_journeys: historyRes.data ?? [],
    timeline: timelineRes.data ?? [],
    journey_days: daysRes.data ?? [],
    wallet: walletRes.data,
    stages: STAGES,
    scan_feed: 'paper_simulator',
    live_exchange: false,
    pause_new_fire: pauseNewFire,
  };
}

export async function igniteCaptain(userId, body = {}) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;

  try {
    const { getPauseNewFire } = await import('./adminCommand.mjs');
    const pauseState = await getPauseNewFire();
    if (pauseState.paused) {
      return {
        ok: false,
        error: 'fire_paused',
        status: 409,
        message:
          'New FIRE is temporarily paused by TradeFlow admin. Existing journeys are unaffected. Try again once the pause is lifted.',
      };
    }
  } catch {
    /* if settings table missing, do not block FIRE */
  }

  const { data: existing } = await sb
    .from('captain_journeys')
    .select('id, status, current_stage, amount_gbp, target_return_gbp, assessment_score, created_at')
    .eq('user_id', userId)
    .neq('status', 'abandoned')
    .is('deleted_at', null)
    .order('created_at', { ascending: true });
  const live = existing ?? [];
  if (live.length && !body.create_new) {
    const saved = live.find((j) => j.status === 'paused' || j.status === 'active') || live[live.length - 1];
    const savedIndex = live.findIndex((j) => j.id === saved.id);
    const nextIndex = live.length;
    return {
      ok: false,
      error: 'confirm_new_journey',
      status: 409,
      needs_confirm: true,
      saved_journey: {
        id: saved.id,
        name: journeyNameForIndex(savedIndex >= 0 ? savedIndex : 0),
        letter: letterForIndex(savedIndex >= 0 ? savedIndex : 0),
        current_stage: saved.current_stage,
        status: saved.status,
        amount_gbp: saved.amount_gbp,
        target_return_gbp: saved.target_return_gbp,
        assessment_score: saved.assessment_score,
      },
      next_journey_name: journeyNameForIndex(nextIndex),
      message: `${journeyNameForIndex(savedIndex >= 0 ? savedIndex : 0)} is saved at ${stageLabel(saved.current_stage)}. Start ${journeyNameForIndex(nextIndex)} as a new journey? ${journeyNameForIndex(savedIndex >= 0 ? savedIndex : 0)} will stay saved and switchable.`,
    };
  }

  await sb
    .from('captain_journeys')
    .update({
      status: 'paused',
      stage_status: 'paused',
      paused_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('status', 'active');

  const { data, error } = await sb
    .from('captain_journeys')
    .insert({
      user_id: userId,
      current_stage: 'ignition',
      stage_status: 'active',
      status: 'active',
    })
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  await sb.from('captain_journey_events').insert({
    journey_id: data.id,
    user_id: userId,
    stage: 'ignition',
    event_type: 'ignite',
    message: 'Captain ignition fired',
    payload: {},
  });

  const ctx = await loadCaptainContext(userId, data.id);
  const name =
    ctx.profile?.display_name?.trim()?.split(/\s+/)[0] || 'Trader';
  const prior = ctx.prior_journeys?.[0];
  let historySummary = 'No completed Captain journey on record yet.';
  if (prior?.amount_gbp) {
    historySummary = `Last journey: £${prior.amount_gbp} on ${prior.market}, stage ${prior.current_stage}.`;
  }

  return {
    ok: true,
    journey: data,
    greeting: `Hello ${name}, how are you? What are you trading with today?`,
    history_summary: historySummary,
    journey_id: data.id,
    current_stage: data.current_stage,
    status: data.status,
  };
}

export async function pauseCaptain(userId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data, error } = await sb.rpc('pause_captain_journey', { p_user_id: userId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, journey: data };
}

export async function resumeCaptain(userId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data, error } = await sb.rpc('resume_captain_journey', { p_user_id: userId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, journey: data };
}

export function buildMarketScan(marketKey, opts = {}) {
  const key = String(marketKey || 'scan').toLowerCase();
  const row = SCAN_PROTO[key] || SCAN_PROTO.crypto;
  const now = opts.now instanceof Date ? opts.now : new Date();
  let items = row.items.map((item) => ({ ...item }));
  if (opts.vary) {
    const tick = Math.floor(now.getTime() / 60_000);
    items = items.map((item, i) => ({
      ...item,
      signal: Math.max(40, Math.min(95, Number(item.signal) + ((tick + i * 5) % 11) - 5)),
    }));
  }
  return {
    ...row,
    items,
    scanned_at: now.toISOString(),
    label: 'PAPER / SIMULATOR — prototype data, not live exchange prices',
  };
}

export async function advanceCaptain(userId, body) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;

  const action = body.action;
  const journeyId = body.journey_id;
  if (!journeyId) return { ok: false, error: 'journey_id_required' };

  if (action === 'market') {
    const market = String(body.market || 'crypto').toLowerCase();
    const scan = buildMarketScan(market);
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: 'market_scan',
      p_journey_id: journeyId,
      p_patch: {
        market,
        scan_result: scan,
        answers: { market },
      },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, journey: data, scan };
  }

  if (action === 'answers') {
    const amount = Number(body.amount_gbp);
    const target = Number(body.target_return_gbp);
    const guardian = Number(body.guardian_threshold);
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: 'assessment',
      p_journey_id: journeyId,
      p_patch: {
        amount_gbp: amount,
        target_return_gbp: target,
        guardian_threshold: guardian,
        answers: { amount, target, guardian },
      },
    });
    if (error) return { ok: false, error: error.message };
    const { applyAssessmentScore } = await import('./gateScan.mjs');
    const scored = await applyAssessmentScore(userId, journeyId, { scanKeep: false });
    if (!scored.ok) return scored;
    return { ok: true, journey: scored.journey, feasibility: scored.score, score: scored.score };
  }

  if (action === 'simulation') {
    const sim = {
      source: 'paper_simulator',
      completed_at: new Date().toISOString(),
      go_pct: 68,
      note: 'Day 1 to Day 5 paper path simulated — not a guarantee of live results',
    };
    const { data: current } = await sb
      .from('captain_journeys')
      .select('*')
      .eq('id', journeyId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!current) return { ok: false, error: 'journey_forbidden', status: 403 };
    const stageOrder = [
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
    const here = stageOrder.indexOf(String(current.current_stage || 'ignition'));
    const assessmentAt = stageOrder.indexOf('assessment');
    if (here >= assessmentAt || current.gate_status === 'awaiting_approval' || current.gate_status === 'approved') {
      return { ok: true, journey: current, simulation: current.simulation_result || sim, skipped_regression: true };
    }
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: 'simulation',
      p_journey_id: journeyId,
      p_patch: { simulation_result: sim },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, journey: data, simulation: sim };
  }

  if (action === 'place_holds') {
    const { getPauseNewFire } = await import('./adminCommand.mjs');
    const pauseState = await getPauseNewFire();
    if (pauseState.paused) {
      return {
        ok: false,
        error: 'fire_paused',
        message:
          'New FIRE is temporarily paused by TradeFlow admin. Existing journeys are unaffected. Try again once the pause is lifted.',
      };
    }
    const { data: gateJourney } = await sb
      .from('captain_journeys')
      .select('id, current_stage, gate_status, assessment_score, score_expires_at, approval_expires_at')
      .eq('id', journeyId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!gateJourney) return { ok: false, error: 'journey_forbidden', status: 403 };
    if (gateJourney.gate_status !== 'awaiting_approval' && gateJourney.gate_status !== 'approved') {
      return { ok: false, error: 'gate_not_awaiting_approval' };
    }
    if (Number(gateJourney.assessment_score) < 68) {
      return { ok: false, error: 'score_below_gate' };
    }
    const amount = Number(body.amount_gbp);
    const { quoteJourneyFee } = await import('./tfcModel.mjs');
    const { data: walletRow } = await sb
      .from('tfc_wallets')
      .select('tier')
      .eq('user_id', userId)
      .maybeSingle();
    const quote = quoteJourneyFee(amount, walletRow?.tier || 'starter');
    if (!quote.ok) return { ok: false, error: quote.error || 'invalid_quote' };
    const requiredTfc = quote.required_tfc;
    const { data, error } = await sb.rpc('place_tfc_holds', {
      p_user_id: userId,
      p_journey_id: journeyId,
      p_amount: requiredTfc,
    });
    if (error) {
      if (String(error.message).includes('insufficient')) {
        await sb.rpc('advance_captain_stage', {
          p_user_id: userId,
          p_stage: 'tfc_holds',
          p_journey_id: journeyId,
          p_patch: { answers: { amount }, quote },
        });
        await sb
          .from('captain_journeys')
          .update({ status: 'paused', stage_status: 'awaiting_tfc', paused_at: new Date().toISOString() })
          .eq('id', journeyId)
          .eq('user_id', userId);
        const { data: j } = await sb
          .from('captain_journeys')
          .select('*')
          .eq('id', journeyId)
          .eq('user_id', userId)
          .maybeSingle();
        return {
          ok: false,
          error: 'insufficient_tfc',
          needs_pack: true,
          journey: j,
          quote,
        };
      }
      return { ok: false, error: error.message };
    }
    const { data: journey } = await sb
      .from('captain_journeys')
      .select('*')
      .eq('id', journeyId)
      .eq('user_id', userId)
      .maybeSingle();
    try {
      const { createNotification } = await import('./notifications.mjs');
      await createNotification({
        userId,
        category: 'journey',
        title: `TFC holds placed · ${quote.required_tfc} TFC`,
        body: `Fee ${quote.fee_tfc} + FIRE buffer ${quote.fire_buffer_tfc} for £${amount} (${quote.tier_label}).`,
        href: '/app/trade-journey',
        metadata: { quote, journey_id: journeyId },
      });
    } catch {
      /* non-blocking */
    }
    return { ok: true, holds: data, journey, quote };
  }

  if (action === 'advance_day') {
    const stage = String(body.stage);
    if (!STAGES.includes(stage)) return { ok: false, error: 'invalid_stage' };
    if (body.simulation === true || body.mode === 'simulation') {
      return {
        ok: false,
        error: 'simulation_cannot_write_live',
        message: 'SIMULATION cannot write the live stage, bank Legacy, or settle holds.',
      };
    }
    const { data: dayJourney } = await sb
      .from('captain_journeys')
      .select('gate_status, current_stage, day1_date, day2_date, day3_date, day4_date, day5_date, legacy_date, market')
      .eq('id', journeyId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!dayJourney?.day1_date || dayJourney.gate_status !== 'approved') {
      return { ok: false, error: 'gate_not_approved' };
    }
    const { liveAdvanceGate } = await import('./journeyDates.mjs');
    const gate = liveAdvanceGate(dayJourney, stage);
    if (!gate.ok) {
      return { ok: false, error: gate.error, message: gate.message, opens_on: gate.opens_on, today: gate.today };
    }
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: stage,
      p_journey_id: journeyId,
      p_patch: body.patch ?? {},
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, journey: data };
  }

  return { ok: false, error: 'unknown_action' };
}

export async function listCaptainJourneys(userId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data, error } = await sb
    .from('captain_journeys')
    .select(
      'id, status, market, amount_gbp, target_return_gbp, current_stage, paused_at, created_at, updated_at',
    )
    .eq('user_id', userId)
    .neq('status', 'abandoned')
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) return { ok: false, error: error.message };
  return { ok: true, journeys: data ?? [] };
}

export async function getCaptainJourney(userId, journeyId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data, error } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('user_id', userId)
    .eq('id', journeyId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data || data.deleted_at) return { ok: false, error: 'not_found', status: 404 };
  const { data: events } = await sb
    .from('captain_journey_events')
    .select('id, stage, event_type, message, created_at')
    .eq('journey_id', journeyId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(40);
  return { ok: true, journey: data, events: events ?? [] };
}

export async function advanceJourneyStage(userId, journeyId, body) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data: owned } = await sb
    .from('captain_journeys')
    .select('id')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!owned) return { ok: false, error: 'journey_forbidden', status: 403 };
  const payload = { ...body, journey_id: journeyId };
  return advanceCaptain(userId, payload);
}

export async function placeTfcHolds(userId, journeyId, amountGbp) {
  return advanceCaptain(userId, {
    action: 'place_holds',
    journey_id: journeyId,
    amount_gbp: Number(amountGbp),
  });
}

export async function pauseJourneyByIdCaptain(userId, journeyId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data: j } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden', status: 403 };
  if (j.deleted_at || j.status === 'abandoned' || j.status === 'completed') {
    return { ok: false, error: 'journey_closed', status: 409 };
  }
  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      status: 'paused',
      stage_status: 'paused',
      paused_at: new Date().toISOString(),
    })
    .eq('id', journeyId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };
  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: data.current_stage,
    event_type: 'pause',
    message: 'Journey paused',
    payload: {},
  });
  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId,
      category: 'journey',
      title: 'Journey paused',
      body: `Stage ${data.current_stage} paused.`,
      href: '/app/trade-journey',
      metadata: { journey_id: journeyId },
    });
  } catch {
    /* non-blocking */
  }
  return { ok: true, journey: data };
}

export async function resumeJourneyByIdCaptain(userId, journeyId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data: j } = await sb
    .from('captain_journeys')
    .select('id, status, deleted_at')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden', status: 403 };
  if (j.deleted_at || j.status === 'abandoned' || j.status === 'completed') {
    return { ok: false, error: 'journey_closed', status: 409 };
  }
  await sb
    .from('captain_journeys')
    .update({
      status: 'paused',
      stage_status: 'paused',
      paused_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('status', 'active')
    .neq('id', journeyId);
  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      status: 'active',
      stage_status: 'active',
      paused_at: null,
      resumed_at: new Date().toISOString(),
    })
    .eq('id', journeyId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };
  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: data.current_stage,
    event_type: 'resume',
    message: 'Journey resumed',
    payload: {},
  });
  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId,
      category: 'journey',
      title: 'Journey resumed',
      body: `Stage ${data.current_stage} active again.`,
      href: '/app/trade-journey',
      metadata: { journey_id: journeyId },
    });
  } catch {
    /* non-blocking */
  }
  return { ok: true, journey: data };
}

export async function abandonJourneyByIdCaptain(userId, journeyId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const { data: j } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden', status: 403 };
  if (j.deleted_at) return { ok: false, error: 'not_found', status: 404 };
  if (j.status === 'abandoned') {
    return { ok: true, journey: j, already_abandoned: true };
  }
  if (j.status === 'completed') {
    return {
      ok: false,
      error: 'journey_completed',
      status: 409,
      message: 'This journey is already complete and stays on the record.',
    };
  }
  if (!journeyIsPrepStage(j.current_stage)) {
    return {
      ok: false,
      error: 'trading_started',
      status: 409,
      message: 'Trading has started. Abandon is only available while the journey is still in prep.',
    };
  }

  const { releaseTfcHoldsForJourney } = await import('./tfcStripe.mjs');
  const released = await releaseTfcHoldsForJourney(userId, journeyId);
  if (!released.ok) return released;

  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      status: 'abandoned',
      stage_status: 'abandoned',
      paused_at: new Date().toISOString(),
      abandoned_at: new Date().toISOString(),
    })
    .eq('id', journeyId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: data.current_stage,
    event_type: 'abandon',
    message: 'Journey abandoned in prep — removed from the UPRM timeline. Ledger kept.',
    payload: { released_tfc: Number(released.released || 0) },
  });
  await sb.from('uprm_timeline').insert({
    user_id: userId,
    event_type: 'journey_abandoned',
    message: 'Captain journey abandoned before trading',
    metadata: { journey_id: journeyId, stage: data.current_stage },
  });
  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId,
      category: 'journey',
      title: 'Journey abandoned',
      body: 'Prep journey hidden from the UPRM timeline. Holds released. History kept. You can delete it from Abandoned journeys.',
      href: '/dashboard-preview',
      metadata: { journey_id: journeyId },
    });
  } catch {
    /* non-blocking */
  }
  return { ok: true, journey: data, released_tfc: Number(released.released || 0) };
}

export async function deleteAbandonedJourneyByIdCaptain(userId, journeyId, confirm) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  if (String(confirm || '').trim() !== 'DELETE') {
    return {
      ok: false,
      error: 'confirm_required',
      status: 409,
      message: 'Type DELETE to permanently remove this abandoned journey from your view.',
    };
  }
  const { data: j } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden', status: 403 };
  if (j.deleted_at) return { ok: false, error: 'not_found', status: 404 };
  if (j.status !== 'abandoned') {
    return {
      ok: false,
      error: 'not_abandoned',
      status: 409,
      message: 'Only an abandoned journey can be deleted. Abandon it first if trading has not started.',
    };
  }
  const { data: holds } = await sb
    .from('tfc_holds')
    .select('id, amount_tfc, released_tfc, status')
    .eq('user_id', userId)
    .eq('journey_id', journeyId)
    .eq('status', 'active');
  const held = (holds ?? []).reduce(
    (s, h) => s + (Number(h.amount_tfc) - Number(h.released_tfc || 0)),
    0,
  );
  if (held > 0) {
    return {
      ok: false,
      error: 'holds_active',
      status: 409,
      message: 'This journey still has active TFC holds. Delete is blocked until holds are released.',
    };
  }

  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: j.current_stage,
    event_type: 'delete',
    message: 'Abandoned journey deleted from user view. TFC ledger kept. Tombstone retained.',
    payload: { method: 'soft_delete' },
  });
  await sb.from('uprm_timeline').insert({
    user_id: userId,
    event_type: 'journey_deleted',
    message: 'Abandoned journey deleted from user view',
    metadata: { journey_id: journeyId, method: 'soft_delete' },
  });
  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId,
      category: 'journey',
      title: 'Abandoned journey deleted',
      body: 'The journey left your Abandoned list. Wallet ledger history stays.',
      href: '/dashboard-preview',
      metadata: { journey_id: journeyId },
    });
  } catch {
    /* non-blocking */
  }

  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: userId,
      deleted_owner_hash: ownerHash(userId),
    })
    .eq('id', journeyId)
    .eq('user_id', userId)
    .eq('status', 'abandoned')
    .select('id, status, deleted_at, deleted_owner_hash')
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, journey: data, method: 'soft_delete' };
}

export async function recordCaptainBotFire(userId, botSlug, source) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) return;
  const { data: journey } = await sb
    .from('captain_journeys')
    .select('id, current_stage')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!journey?.id) return;
  await sb.from('captain_journey_events').insert({
    journey_id: journey.id,
    user_id: userId,
    stage: journey.current_stage,
    event_type: 'bot_fire',
    message: `Bot fired: ${botSlug}`,
    payload: { slug: botSlug, source },
  });
  try {
    const { createNotification } = await import('./notifications.mjs');
    await createNotification({
      userId,
      category: 'trading',
      title: `Station bot · ${botSlug} (not Captain FIRE)`,
      body: 'Trading-station bot event. This is not the Captain FIRE button.',
      href: '/app/station',
      metadata: { slug: botSlug, source, journey_id: journey.id },
    });
  } catch {
    /* non-blocking */
  }
}