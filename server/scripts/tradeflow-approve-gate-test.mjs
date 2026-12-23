#!/usr/bin/env node
/**
 * Approve-gate regression: simulation must not rewind assessment, approve must
 * lock holds, write dates, and stay idempotent. Fixture users only.
 *
 *   TRADEFLOW_DATA_DIR=./data node server/scripts/tradeflow-approve-gate-test.mjs
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { advanceCaptain, igniteCaptain } from '../captainIgnition.mjs';
import { approveAssessmentGate, keepScanningJourney } from '../gateScan.mjs';
import { quoteJourneyFee } from '../tfcModel.mjs';
import { generateJourneyDates } from '../journeyDates.mjs';
import { ensureMemberRecordForSupabaseUser } from '../memberStore.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (!process.env.TRADEFLOW_DATA_DIR || process.env.TRADEFLOW_DATA_DIR.startsWith('/var/www/')) {
  process.env.TRADEFLOW_DATA_DIR = path.join(root, 'data');
}

const results = [];
function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const captain = read('captain-ignition/App.tsx');
const uprm = read('uprm-dashboard/AnalyticalView.tsx');
record(
  'source-ui',
  captain.includes('captain-approve-gate')
    && captain.includes('Approving...')
    && captain.includes('captain-approve-error')
    && captain.includes('WAITING APPROVAL')
    && uprm.includes('uprm-approve-gate')
    && uprm.includes('uprm-approve-error')
    && uprm.includes('WAITING APPROVAL'),
  'Captain and UPRM expose approve pending/error and waiting day labels',
);

const quote = quoteJourneyFee(50, 'starter');
record(
  'hold-quote-50',
  quote.ok && quote.required_tfc === 1000 && quote.tfc_per_gbp === 100,
  `required=${quote.required_tfc} fee=${quote.fee_tfc} buffer=${quote.fire_buffer_tfc}`,
);

const weekend = generateJourneyDates(new Date('2026-12-23T10:00:00Z'), 'indices');
record(
  'indices-weekday',
  weekend.day1_date && ![0, 6].includes(new Date(`${weekend.day1_date}T12:00:00Z`).getUTCDay()),
  `day1=${weekend.day1_date}`,
);

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('BLOCKED: supabase not configured');
  process.exit(2);
}
const sb = createClient(url, key, { auth: { persistSession: false } });

const { data: ownerRows } = await sb
  .from('captain_journeys')
  .select('id, status, current_stage, market, amount_gbp, target_return_gbp, assessment_score, gate_status, day1_date, deleted_at')
  .eq('amount_gbp', 50)
  .eq('target_return_gbp', 20)
  .eq('assessment_score', 77)
  .is('deleted_at', null);
const ownerKeep = (ownerRows ?? []).find((r) => String(r.id).startsWith('7e756c7f'));
record(
  'owner-keep-before',
  Boolean(ownerKeep)
    && ownerKeep.gate_status === 'awaiting_approval'
    && !ownerKeep.day1_date
    && ownerKeep.status === 'active',
  ownerKeep
    ? `stage=${ownerKeep.current_stage} gate=${ownerKeep.gate_status} score=${ownerKeep.assessment_score}`
    : 'owner journey missing',
);

async function makeUser(tag, available = 10400) {
  const stamp = `${Date.now()}-${tag}`;
  const email = `approve.gate.${stamp}@tradflow.test`;
  const password = `Tmp-${stamp}-Aa1!`;
  const { data: created, error } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: 'ApproveGateFixture', test: true },
  });
  if (error || !created?.user?.id) throw new Error('fixture_create_failed');
  ensureMemberRecordForSupabaseUser(created.user);
  await sb.from('tfc_wallets').upsert({
    user_id: created.user.id,
    available_tfc: available,
    held_tfc: 0,
  });
  return created.user.id;
}

async function cleanup(userId) {
  await sb.from('tfc_holds').delete().eq('user_id', userId);
  await sb.from('captain_journey_events').delete().eq('user_id', userId);
  await sb.from('captain_assessment_scans').delete().eq('user_id', userId);
  await sb.from('uprm_timeline').delete().eq('user_id', userId);
  await sb.from('member_notifications').delete().eq('user_id', userId);
  await sb.from('captain_journeys').delete().eq('user_id', userId);
  await sb.from('tfc_ledger').delete().eq('user_id', userId);
  await sb.from('tfc_wallets').delete().eq('user_id', userId);
  await sb.auth.admin.deleteUser(userId);
}

async function openGate(userId) {
  const ignited = await igniteCaptain(userId, { create_new: true });
  const journeyId = ignited.journey?.id;
  await advanceCaptain(userId, { action: 'market', market: 'indices', journey_id: journeyId });
  let scored = await advanceCaptain(userId, {
    action: 'answers',
    journey_id: journeyId,
    amount_gbp: 50,
    target_return_gbp: 20,
    guardian_threshold: 15,
  });
  for (let i = 0; i < 6 && scored.journey?.gate_status !== 'awaiting_approval'; i += 1) {
    scored = await keepScanningJourney(userId, journeyId);
  }
  return { journeyId, journey: scored.journey };
}

const rich = await makeUser('rich', 10400);
const poor = await makeUser('poor', 0);
try {
  const opened = await openGate(rich);
  record(
    'gate-open',
    opened.journey?.gate_status === 'awaiting_approval' && opened.journey?.current_stage === 'assessment',
    `stage=${opened.journey?.current_stage} gate=${opened.journey?.gate_status} score=${opened.journey?.assessment_score}`,
  );

  const sim = await advanceCaptain(rich, { action: 'simulation', journey_id: opened.journeyId });
  const { data: afterSim } = await sb
    .from('captain_journeys')
    .select('current_stage, gate_status, assessment_score, day1_date')
    .eq('id', opened.journeyId)
    .maybeSingle();
  record(
    'simulation-no-regress',
    sim.ok && afterSim?.current_stage === 'assessment' && afterSim?.gate_status === 'awaiting_approval',
    `stage=${afterSim?.current_stage} skipped=${Boolean(sim.skipped_regression)}`,
  );

  await sb
    .from('captain_journeys')
    .update({ current_stage: 'simulation' })
    .eq('id', opened.journeyId)
    .eq('user_id', rich);
  const approved = await approveAssessmentGate(rich, opened.journeyId);
  const { data: after } = await sb
    .from('captain_journeys')
    .select('current_stage, gate_status, day1_date, day2_date, day3_date, day4_date, day5_date, legacy_date, market')
    .eq('id', opened.journeyId)
    .maybeSingle();
  const { data: holds } = await sb
    .from('tfc_holds')
    .select('amount_tfc, status')
    .eq('journey_id', opened.journeyId)
    .eq('status', 'active');
  const held = (holds ?? []).reduce((s, h) => s + Number(h.amount_tfc || 0), 0);
  const { data: wallet } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', rich).maybeSingle();
  const { data: notes } = await sb
    .from('member_notifications')
    .select('title')
    .eq('user_id', rich)
    .order('created_at', { ascending: false })
    .limit(8);
  const dow = after?.day1_date ? new Date(`${after.day1_date}T12:00:00Z`).getUTCDay() : -1;
  record(
    'approve-drifted-simulation',
    approved.ok
      && after?.gate_status === 'approved'
      && after?.current_stage === 'monday'
      && Boolean(after?.day1_date)
      && Boolean(after?.legacy_date)
      && dow !== 0
      && dow !== 6
      && held === 1000
      && Number(wallet?.held_tfc) === 1000
      && Number(wallet?.available_tfc) === 9400,
    `ok=${approved.ok} stage=${after?.current_stage} day1=${after?.day1_date} held=${held} wallet=${wallet?.available_tfc}/${wallet?.held_tfc} err=${approved.error || ''}`,
  );
  record(
    'approve-notification',
    (notes ?? []).some((n) => /gate approved/i.test(String(n.title || ''))),
    `notes=${(notes ?? []).length}`,
  );

  const again = await approveAssessmentGate(rich, opened.journeyId);
  const { data: wallet2 } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', rich).maybeSingle();
  const { data: holds2 } = await sb
    .from('tfc_holds')
    .select('id')
    .eq('journey_id', opened.journeyId)
    .eq('status', 'active');
  record(
    'approve-idempotent',
    again.ok && Number(wallet2?.held_tfc) === 1000 && (holds2 ?? []).length === (holds ?? []).length,
    `held=${wallet2?.held_tfc} holds=${(holds2 ?? []).length}`,
  );

  const poorOpen = await openGate(poor);
  const poorApprove = await approveAssessmentGate(poor, poorOpen.journeyId);
  record(
    'approve-error-plain',
    poorApprove.ok === false
      && poorApprove.error === 'insufficient_tfc'
      && /TFC|pack|holds/i.test(String(poorApprove.message || '')),
    `error=${poorApprove.error} message=${poorApprove.message || ''}`,
  );
} finally {
  await cleanup(rich);
  await cleanup(poor);
  console.log('CLEANED fixtures');
}

const { data: ownerAfterRows } = await sb
  .from('captain_journeys')
  .select('id, status, current_stage, assessment_score, gate_status, day1_date, deleted_at')
  .eq('id', ownerKeep?.id || '00000000-0000-0000-0000-000000000000')
  .maybeSingle();
record(
  'owner-keep-after',
  Boolean(ownerKeep)
    && ownerAfterRows?.id === ownerKeep.id
    && ownerAfterRows?.gate_status === 'awaiting_approval'
    && !ownerAfterRows?.day1_date
    && Number(ownerAfterRows?.assessment_score) === 77,
  ownerAfterRows
    ? `stage=${ownerAfterRows.current_stage} gate=${ownerAfterRows.gate_status} day1=${ownerAfterRows.day1_date}`
    : 'owner missing',
);

const failed = results.filter((r) => !r.ok);
console.log(`RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
if (failed.length) for (const f of failed) console.log(`FAILED ${f.id}`);
process.exit(failed.length ? 1 : 0);
