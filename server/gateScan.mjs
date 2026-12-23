import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady } from './captainSchema.mjs';
async function captainApi() {
  return import('./captainIgnition.mjs');
}
import {
  APPROVAL_TTL_MS,
  SCAN_INTERVAL_MS,
  SCORE_TTL_MS,
  combinedAssessmentScore,
  scoreIsExpired,
} from './assessmentScore.mjs';
import { generateJourneyDates } from './journeyDates.mjs';

async function schemaOrBlocked(sb) {
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  if (!(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending' };
  }
  return { ok: true };
}

async function loadOwnedJourney(sb, userId, journeyId) {
  const { data } = await sb
    .from('captain_journeys')
    .select('*')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!data || data.deleted_at || data.status === 'abandoned') return null;
  return data;
}

async function writeScanHistory(sb, journey, scored, scan, gateStatus) {
  await sb.from('captain_assessment_scans').insert({
    journey_id: journey.id,
    user_id: journey.user_id,
    plan_score: scored.plan,
    market_score: scored.market,
    total_score: scored.total,
    scan_result: scan || {},
    gate_status: gateStatus,
  });
  await sb.from('captain_journey_events').insert({
    journey_id: journey.id,
    user_id: journey.user_id,
    stage: 'assessment',
    event_type: 'assessment_scan',
    message: `Assessment scan: plan ${scored.plan}% · market ${scored.market}% · total ${scored.total}%`,
    payload: { plan: scored.plan, market: scored.market, total: scored.total, gate_status: gateStatus },
  });
}

async function notifyGate(userId, journey, title, body) {
  try {
    const { createNotification } = await import('./notifications.mjs');
    let emailTo = null;
    try {
      const sb = getServiceSupabase();
      const { data: authUser } = await sb.auth.admin.getUserById(userId);
      emailTo = authUser?.user?.email || null;
    } catch {
      emailTo = null;
    }
    await createNotification({
      userId,
      category: 'journey',
      title,
      body,
      href: '/app/trade-journey',
      metadata: { journey_id: journey.id, gate_status: journey.gate_status },
      emailTo,
      emailSubject: title,
      emailHtml: `<p>${body}</p><p>Open Trade Journey to review the Assessment gate. Paper only.</p>`,
      emailText: `${title}\n${body}`,
    });
  } catch {
    /* non-blocking */
  }
}

export async function applyAssessmentScore(userId, journeyId, { scan, scanKeep, fresh } = {}) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const journey = await loadOwnedJourney(sb, userId, journeyId);
  if (!journey) return { ok: false, error: 'journey_forbidden', status: 403 };
  if (journey.gate_status === 'approved') {
    return { ok: false, error: 'gate_already_approved' };
  }

  const market = journey.market || 'crypto';
  const { buildMarketScan } = await captainApi();
  const nextScan =
    scan ||
    (fresh || !journey.scan_result?.items
      ? buildMarketScan(market, { vary: Boolean(fresh) })
      : journey.scan_result);
  const scored = combinedAssessmentScore({
    amount: journey.amount_gbp,
    target: journey.target_return_gbp,
    scan: nextScan,
    guardian: journey.guardian_threshold,
  });
  const now = new Date();
  const scoreExpires = new Date(now.getTime() + SCORE_TTL_MS).toISOString();
  let gateStatus = 'hold';
  let approvalExpires = null;
  if (scored.pass) {
    gateStatus = 'awaiting_approval';
    approvalExpires = new Date(now.getTime() + APPROVAL_TTL_MS).toISOString();
  }

  const patch = {
    scan_result: nextScan,
    plan_score: scored.plan,
    market_score: scored.market,
    assessment_score: scored.total,
    assessment_decision: scored.decision,
    feasibility: scored.feasibility,
    gate_status: gateStatus,
    last_scan_at: now.toISOString(),
    score_expires_at: scoreExpires,
    approval_expires_at: approvalExpires,
    scan_keep: scanKeep == null ? Boolean(journey.scan_keep) : Boolean(scanKeep),
    current_stage: 'assessment',
    day1_date: null,
    day2_date: null,
    day3_date: null,
    day4_date: null,
    day5_date: null,
    legacy_date: null,
    approved_at: null,
  };

  const { data, error } = await sb
    .from('captain_journeys')
    .update(patch)
    .eq('id', journeyId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };

  await writeScanHistory(sb, data, scored, nextScan, gateStatus);
  if (gateStatus === 'awaiting_approval' && journey.gate_status !== 'awaiting_approval') {
    await notifyGate(
      userId,
      data,
      'Assessment gate open — awaiting approval',
      `Score ${scored.total}% meets 68%. Approve within 12 hours. Trading does not start until you approve.`,
    );
  }
  if (gateStatus === 'hold' && journey.gate_status === 'awaiting_approval') {
    await notifyGate(
      userId,
      data,
      'Assessment gate closed',
      `Score ${scored.total}% fell below 68%. Approval is closed until a later scan opens the gate.`,
    );
  }
  return { ok: true, journey: data, score: scored, scan: nextScan };
}

export async function keepScanningJourney(userId, journeyId) {
  return applyAssessmentScore(userId, journeyId, { scanKeep: true, fresh: true });
}

export async function pauseAssessmentScan(userId, journeyId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const journey = await loadOwnedJourney(sb, userId, journeyId);
  if (!journey) return { ok: false, error: 'journey_forbidden', status: 403 };
  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      scan_keep: false,
      status: 'paused',
      stage_status: 'paused',
      paused_at: new Date().toISOString(),
    })
    .eq('id', journeyId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, journey: data };
}

function approveMessage(error) {
  const map = {
    journey_forbidden: 'This journey is not on your account.',
    not_at_assessment: 'This journey is not ready for approval yet. Open Trade Journey and wait for the Assessment card.',
    score_expired: 'The assessment score expired. Keep scanning for a fresh score, then approve.',
    gate_not_awaiting_approval: 'The gate is not open for approval. Keep scanning until the score is 68% or higher.',
    approval_expired: 'The 12-hour approval window closed. Keep scanning for a fresh score, then approve.',
    score_below_gate: 'The score is under 68%. Keep scanning or re-plan before approving.',
    insufficient_tfc: 'Not enough TFC to lock holds. Buy a pack, then retry Approve.',
    fire_paused: 'New FIRE is paused by TradeFlow admin. Existing journeys keep running.',
  };
  return map[error] || 'Approval failed. Retry Approve gate / lock holds.';
}

function failApprove(error, extra = {}) {
  return { ok: false, error, message: approveMessage(error), ...extra };
}

export async function approveAssessmentGate(userId, journeyId) {
  const sb = getServiceSupabase();
  const gate = await schemaOrBlocked(sb);
  if (!gate.ok) return gate;
  const journey = await loadOwnedJourney(sb, userId, journeyId);
  if (!journey) return failApprove('journey_forbidden', { status: 403 });

  if (journey.gate_status === 'approved' && journey.day1_date) {
    return { ok: true, journey, idempotent: true };
  }

  const atApprovalStage =
    journey.current_stage === 'assessment' ||
    (journey.current_stage === 'simulation' && journey.gate_status === 'awaiting_approval') ||
    journey.gate_status === 'approved';
  if (!atApprovalStage) {
    return failApprove('not_at_assessment');
  }

  const approvalOpen =
    journey.gate_status === 'awaiting_approval' &&
    journey.approval_expires_at &&
    new Date(journey.approval_expires_at).getTime() > Date.now();
  if (!approvalOpen && (scoreIsExpired(journey.score_expires_at) || journey.gate_status === 'expired')) {
    await sb
      .from('captain_journeys')
      .update({ gate_status: 'expired', approval_expires_at: null })
      .eq('id', journeyId);
    return failApprove(journey.gate_status === 'expired' ? 'approval_expired' : 'score_expired', { needs_scan: true });
  }
  if (journey.gate_status !== 'awaiting_approval' && journey.gate_status !== 'approved') {
    return failApprove('gate_not_awaiting_approval');
  }
  if (journey.approval_expires_at && new Date(journey.approval_expires_at).getTime() <= Date.now()) {
    await sb
      .from('captain_journeys')
      .update({ gate_status: 'expired', approval_expires_at: null })
      .eq('id', journeyId);
    return failApprove('approval_expired', { needs_scan: true });
  }
  if (Number(journey.assessment_score) < 68) {
    return failApprove('score_below_gate');
  }

  if (journey.current_stage === 'simulation' && journey.gate_status === 'awaiting_approval') {
    await sb
      .from('captain_journeys')
      .update({ current_stage: 'assessment', stage_status: 'active' })
      .eq('id', journeyId)
      .eq('user_id', userId);
  }

  const { data: existingHolds } = await sb
    .from('tfc_holds')
    .select('id, amount_tfc, status')
    .eq('user_id', userId)
    .eq('journey_id', journeyId)
    .eq('status', 'active');
  let holds = { ok: true, holds: existingHolds ?? [], idempotent: Boolean(existingHolds?.length) };
  if (!existingHolds?.length) {
    const { placeTfcHolds } = await captainApi();
    holds = await placeTfcHolds(userId, journeyId, journey.amount_gbp);
    if (!holds.ok) {
      return {
        ...holds,
        message: holds.message || approveMessage(holds.error),
      };
    }
  }

  const generated = generateJourneyDates(new Date(), journey.market || 'crypto');
  const dates = {
    day1_date: generated.day1_date,
    day2_date: generated.day2_date,
    day3_date: generated.day3_date,
    day4_date: generated.day4_date,
    day5_date: generated.day5_date,
    legacy_date: generated.legacy_date,
  };
  const { data, error } = await sb
    .from('captain_journeys')
    .update({
      ...dates,
      gate_status: 'approved',
      approved_at: new Date().toISOString(),
      scan_keep: false,
      current_stage: 'monday',
      stage_status: 'active',
      status: 'active',
      paused_at: null,
    })
    .eq('id', journeyId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message, message: 'Approval could not write Day 1–5 dates. Retry Approve.' };
  await sb.from('captain_journey_events').insert({
    journey_id: journeyId,
    user_id: userId,
    stage: 'monday',
    event_type: 'gate_approved',
    message: `Gate approved. Day 1 ${dates.day1_date}. TFC holds locked for this journey.`,
    payload: dates,
  });
  await notifyGate(
    userId,
    data,
    'Gate approved — Day 1 dated',
    `Day 1 is ${dates.day1_date}. Holds are locked on this journey only.`,
  );
  return { ok: true, journey: data, dates, holds };
}

export async function runDueAssessmentScans(now = new Date()) {
  const sb = getServiceSupabase();
  if (!sb || !(await captainSchemaReady(sb))) return { ok: false, scanned: 0 };
  const { data: rows } = await sb
    .from('captain_journeys')
    .select('*')
    .in('status', ['active', 'paused'])
    .is('deleted_at', null)
    .or('current_stage.eq.assessment,gate_status.eq.awaiting_approval')
    .limit(50);

  let scanned = 0;
  for (const journey of rows ?? []) {
    if (journey.gate_status === 'approved') continue;
    const expiredScore = scoreIsExpired(journey.score_expires_at, now);
    const approvalExpired =
      journey.gate_status === 'awaiting_approval' &&
      journey.approval_expires_at &&
      new Date(journey.approval_expires_at).getTime() <= now.getTime();
    if (approvalExpired) {
      await sb
        .from('captain_journeys')
        .update({ gate_status: 'expired', approval_expires_at: null })
        .eq('id', journey.id);
      await notifyGate(
        journey.user_id,
        journey,
        'Approval window expired',
        'The 12-hour approval window closed. A fresh scan is required before the gate can open again.',
      );
    }
    const shouldScan = Boolean(journey.scan_keep) || Boolean(approvalExpired);
    if (!shouldScan) continue;
    const last = journey.last_scan_at ? new Date(journey.last_scan_at).getTime() : 0;
    if (now.getTime() - last < SCAN_INTERVAL_MS && !expiredScore && !approvalExpired) continue;
    const { buildMarketScan } = await captainApi();
    const scan = buildMarketScan(journey.market || 'crypto', { vary: true });
    await applyAssessmentScore(journey.user_id, journey.id, {
      scan,
      scanKeep: Boolean(journey.scan_keep) || Boolean(approvalExpired),
    });
    scanned += 1;
  }
  return { ok: true, scanned };
}

export async function repairActivePausedAt() {
  const sb = getServiceSupabase();
  if (!sb) return;
  await sb
    .from('captain_journeys')
    .update({ paused_at: null })
    .eq('status', 'active')
    .not('paused_at', 'is', null);
}
