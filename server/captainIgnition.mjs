import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady } from './captainSchema.mjs';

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

export async function loadCaptainContext(userId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;

  const [
    profileRes,
    journeyRes,
    historyRes,
    timelineRes,
    daysRes,
    walletRes,
  ] = await Promise.all([
    sb.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
    sb.from('v_captain_journey_current').select('*').eq('user_id', userId).maybeSingle(),
    sb
      .from('captain_journeys')
      .select('market, amount_gbp, target_return_gbp, current_stage, status, created_at')
      .eq('user_id', userId)
      .neq('status', 'abandoned')
      .order('created_at', { ascending: false })
      .limit(3),
    sb
      .from('uprm_timeline')
      .select('event_type, message, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(12),
    sb.from('journey_days').select('day, status, task').eq('user_id', userId),
    sb.from('v_tfc_wallet').select('*').eq('user_id', userId).maybeSingle(),
  ]);

  let pauseNewFire = false;
  try {
    const { getPauseNewFire } = await import('./adminCommand.mjs');
    const pauseState = await getPauseNewFire();
    pauseNewFire = Boolean(pauseState.paused);
  } catch {
    pauseNewFire = false;
  }

  return {
    ok: true,
    profile: profileRes.data,
    journey: journeyRes.data,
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

export async function igniteCaptain(userId) {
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

  const { data, error } = await sb.rpc('start_captain_journey', { p_user_id: userId });
  if (error) return { ok: false, error: error.message };

  const ctx = await loadCaptainContext(userId);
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

export function buildMarketScan(marketKey) {
  const key = String(marketKey || 'scan').toLowerCase();
  const row = SCAN_PROTO[key] || SCAN_PROTO.crypto;
  return {
    ...row,
    scanned_at: new Date().toISOString(),
    label: 'PAPER / SIMULATOR — prototype data, not live exchange prices',
  };
}

export async function advanceCaptain(userId, body) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;

  const action = body.action;
  const journeyId = body.journey_id;

  if (action === 'market') {
    const market = String(body.market || 'crypto').toLowerCase();
    const scan = buildMarketScan(market);
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: 'market_scan',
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
    const feas = feasibility(amount, target);
    const patch = {
      amount_gbp: amount,
      target_return_gbp: target,
      guardian_threshold: guardian,
      feasibility: feas.label,
      assessment_score: feas.score,
      assessment_decision: feas.decision,
      answers: { amount, target, guardian },
    };
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: 'assessment',
      p_patch: patch,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, journey: data, feasibility: feas };
  }

  if (action === 'simulation') {
    const sim = {
      source: 'paper_simulator',
      completed_at: new Date().toISOString(),
      go_pct: 68,
      note: 'Mon–Fri paper path simulated — not a guarantee of live results',
    };
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: 'simulation',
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
          p_patch: { answers: { amount }, quote },
        });
        await sb
          .from('captain_journeys')
          .update({ status: 'paused', stage_status: 'awaiting_tfc', paused_at: new Date().toISOString() })
          .eq('user_id', userId)
          .in('status', ['active', 'paused']);
        const { data: j } = await sb
          .from('captain_journeys')
          .select('*')
          .eq('user_id', userId)
          .in('status', ['active', 'paused'])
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
      .eq('user_id', userId)
      .in('status', ['active', 'paused'])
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
    const { data, error } = await sb.rpc('advance_captain_stage', {
      p_user_id: userId,
      p_stage: stage,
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
    .order('created_at', { ascending: true })
    .limit(4);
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
  if (!data) return { ok: false, error: 'not_found', status: 404 };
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
    .select('id')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!j) return { ok: false, error: 'journey_forbidden', status: 403 };
  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      status: 'active',
      stage_status: 'active',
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

export async function recordCaptainBotFire(userId, botSlug, source) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) return;
  const { data: journey } = await sb
    .from('captain_journeys')
    .select('id, current_stage')
    .eq('user_id', userId)
    .in('status', ['active', 'paused'])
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