#!/usr/bin/env node
/**
 * Live Day date-gate + wallet single-truth fixture tests.
 * Fixture users only. Owner journey is read-only.
 *
 *   TRADEFLOW_DATA_DIR=./data node server/scripts/tradeflow-date-gate-wallet-test.mjs
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { advanceCaptain, igniteCaptain } from '../captainIgnition.mjs';
import { approveAssessmentGate, keepScanningJourney } from '../gateScan.mjs';
import {
  generateJourneyDates,
  liveAdvanceGate,
  marketClosedLabel,
} from '../journeyDates.mjs';
import { quoteJourneyFee } from '../tfcModel.mjs';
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
const dock = read('src/components/os/ControlPad.web.tsx');
const server = read('server/captainIgnition.mjs');
record(
  'source-date-gate-wallet',
  captain.includes('captain-advance-day')
    && captain.includes('Day2 opens') === false
    && captain.includes('nextOpenMessage')
    && captain.includes('SIMULATION preview')
    && captain.includes('simulator / ${held.journey} journey / ${held.safety} safety')
    && !captain.includes('held (fee ${feePreview} + FIRE buffer 500)')
    && captain.includes('captain-wallet-held')
    && uprm.includes('uprm-hold-breakdown')
    && !captain.includes('{split.simulator} TFC simulator')
    && uprm.includes('uprm-wallet-truth')
    && uprm.includes('Market closed — no deployment')
    && dock.includes('held')
    && dock.includes('total')
    && server.includes('liveAdvanceGate')
    && server.includes('simulation_cannot_write_live'),
  'Captain/UPRM/dock date-gate live Advance and show wallet truth',
);

const quote = quoteJourneyFee(50, 'starter');
record(
  'hold-quote-50',
  quote.required_tfc === 1000 && quote.fee_tfc === 500 && quote.fire_buffer_tfc === 500,
  `required=${quote.required_tfc} fee=${quote.fee_tfc} buffer=${quote.fire_buffer_tfc}`,
);

const rolled = generateJourneyDates(new Date('2026-12-23T10:06:00Z'), 'indices');
record(
  'indices-roll-christmas',
  rolled.day1_date === '2026-12-23'
    && rolled.day2_date === '2026-12-24'
    && rolled.day3_date === '2026-12-29'
    && marketClosedLabel('2026-12-25', 'indices') === 'Market closed — no deployment',
  `Day1=${rolled.day1_date} Day2=${rolled.day2_date} Day3=${rolled.day3_date}`,
);

const ownerDates = {
  current_stage: 'monday',
  day1_date: '2026-12-23',
  day2_date: '2026-12-24',
  day3_date: '2026-12-25',
  day4_date: '2026-12-28',
  day5_date: '2026-12-29',
  legacy_date: '2026-12-30',
};
const sameDay = liveAdvanceGate(ownerDates, 'tuesday', new Date('2026-12-23T12:00:00Z'));
const day2Open = liveAdvanceGate(ownerDates, 'tuesday', new Date('2026-12-24T12:00:00Z'));
const legacyEarly = liveAdvanceGate(
  { ...ownerDates, current_stage: 'friday' },
  'legacy_uprm',
  new Date('2026-12-29T12:00:00Z'),
);
record(
  'unit-date-gate',
  sameDay.ok === false
    && sameDay.error === 'day_not_open'
    && sameDay.message === 'Day2 opens Thu 24 Dec'
    && day2Open.ok === true
    && legacyEarly.ok === false
    && legacyEarly.message === 'Legacy opens Wed 30 Dec',
  `sameDay=${sameDay.message} day2=${day2Open.ok} legacy=${legacyEarly.message}`,
);

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('BLOCKED: supabase not configured');
  process.exit(2);
}
const sb = createClient(url, key, { auth: { persistSession: false } });

const ownerId = '7e756c7f-4676-49fe-aced-36369cdc4a1b';
async function readOwner() {
  const { data: j } = await sb
    .from('captain_journeys')
    .select('id, status, current_stage, gate_status, day1_date, day2_date, day3_date, day4_date, day5_date, legacy_date, user_id, updated_at')
    .eq('id', ownerId)
    .maybeSingle();
  const { data: holds } = await sb
    .from('tfc_holds')
    .select('amount_tfc, status, released_tfc')
    .eq('journey_id', ownerId);
  const { data: wallet } = j?.user_id
    ? await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', j.user_id).maybeSingle()
    : { data: null };
  return { j, holds: holds ?? [], wallet };
}

const ownerBefore = await readOwner();
record(
  'owner-readonly-before',
  ownerBefore.j?.current_stage === 'monday'
    && ownerBefore.j?.gate_status === 'approved'
    && ownerBefore.j?.day1_date === '2026-12-23'
    && ownerBefore.j?.day3_date === '2026-12-29'
    && ownerBefore.j?.legacy_date === '2027-01-04'
    && ownerBefore.holds.filter((h) => h.status === 'active').reduce((s, h) => s + Number(h.amount_tfc || 0), 0) === 1000
    && Number(ownerBefore.wallet?.available_tfc) === 9400
    && Number(ownerBefore.wallet?.held_tfc) === 1000,
  ownerBefore.j
    ? `stage=${ownerBefore.j.current_stage} gate=${ownerBefore.j.gate_status} wallet=${ownerBefore.wallet?.available_tfc}/${ownerBefore.wallet?.held_tfc}`
    : 'owner missing',
);

async function makeUser() {
  const stamp = `${Date.now()}-date`;
  const email = `date.gate.${stamp}@tradflow.test`;
  const { data: created, error } = await sb.auth.admin.createUser({
    email,
    password: `Tmp-${stamp}-Aa1!`,
    email_confirm: true,
    user_metadata: { display_name: 'DateGateFixture', test: true },
  });
  if (error || !created?.user?.id) throw new Error('fixture_create_failed');
  ensureMemberRecordForSupabaseUser(created.user);
  await sb.from('tfc_wallets').upsert({
    user_id: created.user.id,
    available_tfc: 10400,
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

async function walletOf(userId) {
  const { data } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', userId).maybeSingle();
  return {
    available: Number(data?.available_tfc ?? 0),
    held: Number(data?.held_tfc ?? 0),
    total: Number(data?.available_tfc ?? 0) + Number(data?.held_tfc ?? 0),
  };
}

const userId = await makeUser();
const prevClock = process.env.TRADEFLOW_TEST_CLOCK;
const prevEnv = process.env.NODE_ENV;
try {
  process.env.NODE_ENV = 'test';
  delete process.env.TRADEFLOW_TEST_CLOCK;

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
  const approved = await approveAssessmentGate(userId, journeyId);
  const { data: afterApprove } = await sb
    .from('captain_journeys')
    .select('current_stage, gate_status, day1_date, day2_date, day3_date, legacy_date')
    .eq('id', journeyId)
    .maybeSingle();
  const walletApproved = await walletOf(userId);
  record(
    'approve-day1',
    approved.ok
      && afterApprove?.current_stage === 'monday'
      && afterApprove?.gate_status === 'approved'
      && Boolean(afterApprove?.day1_date)
      && walletApproved.available === 9400
      && walletApproved.held === 1000
      && walletApproved.total === 10400,
    `stage=${afterApprove?.current_stage} day1=${afterApprove?.day1_date} day2=${afterApprove?.day2_date} wallet=${walletApproved.available}/${walletApproved.held}/${walletApproved.total}`,
  );

  const blocked = await advanceCaptain(userId, {
    action: 'advance_day',
    stage: 'tuesday',
    journey_id: journeyId,
  });
  const { data: afterBlock } = await sb
    .from('captain_journeys')
    .select('current_stage')
    .eq('id', journeyId)
    .maybeSingle();
  const walletBlocked = await walletOf(userId);
  record(
    'same-day-advance-blocked',
    blocked.ok === false
      && blocked.error === 'day_not_open'
      && /Day2 opens/.test(String(blocked.message || ''))
      && afterBlock?.current_stage === 'monday'
      && walletBlocked.held === 1000
      && walletBlocked.available === 9400,
    `error=${blocked.error} message=${blocked.message || ''} stage=${afterBlock?.current_stage} wallet=${walletBlocked.available}/${walletBlocked.held}`,
  );

  const simWrite = await advanceCaptain(userId, {
    action: 'advance_day',
    stage: 'tuesday',
    journey_id: journeyId,
    simulation: true,
  });
  record(
    'simulation-cannot-write-live',
    simWrite.ok === false && simWrite.error === 'simulation_cannot_write_live',
    `error=${simWrite.error}`,
  );

  process.env.TRADEFLOW_TEST_CLOCK = `${afterApprove.day2_date}T12:00:00Z`;
  const unlocked = await advanceCaptain(userId, {
    action: 'advance_day',
    stage: 'tuesday',
    journey_id: journeyId,
  });
  const { data: afterDay2 } = await sb
    .from('captain_journeys')
    .select('current_stage, legacy_date')
    .eq('id', journeyId)
    .maybeSingle();
  const walletDay2 = await walletOf(userId);
  record(
    'day2-unlocks',
    unlocked.ok === true
      && afterDay2?.current_stage === 'tuesday'
      && walletDay2.available === 9400
      && walletDay2.held === 1000
      && walletDay2.total === 10400,
    `ok=${unlocked.ok} stage=${afterDay2?.current_stage} err=${unlocked.error || ''} wallet=${walletDay2.available}/${walletDay2.held}`,
  );

  const skipLegacy = await advanceCaptain(userId, {
    action: 'advance_day',
    stage: 'legacy_uprm',
    journey_id: journeyId,
  });
  const { data: afterSkip } = await sb
    .from('captain_journeys')
    .select('current_stage')
    .eq('id', journeyId)
    .maybeSingle();
  record(
    'legacy-blocked-before-date',
    skipLegacy.ok === false
      && afterSkip?.current_stage === 'tuesday'
      && (skipLegacy.error === 'invalid_advance' || skipLegacy.error === 'day_not_open'),
    `error=${skipLegacy.error} message=${skipLegacy.message || ''} stage=${afterSkip?.current_stage}`,
  );

  await sb
    .from('captain_journeys')
    .update({ current_stage: 'friday' })
    .eq('id', journeyId)
    .eq('user_id', userId);
  process.env.TRADEFLOW_TEST_CLOCK = `${afterApprove.day2_date}T12:00:00Z`;
  const legacyBlocked = await advanceCaptain(userId, {
    action: 'advance_day',
    stage: 'legacy_uprm',
    journey_id: journeyId,
  });
  const { data: afterLegacyBlock } = await sb
    .from('captain_journeys')
    .select('current_stage')
    .eq('id', journeyId)
    .maybeSingle();
  const walletLegacy = await walletOf(userId);
  const { data: holdsAfter } = await sb
    .from('tfc_holds')
    .select('status, amount_tfc, released_tfc')
    .eq('journey_id', journeyId);
  record(
    'legacy-date-blocked',
    legacyBlocked.ok === false
      && legacyBlocked.error === 'day_not_open'
      && /Legacy opens/.test(String(legacyBlocked.message || ''))
      && afterLegacyBlock?.current_stage === 'friday'
      && walletLegacy.held === 1000
      && (holdsAfter ?? []).every((h) => h.status === 'active' && Number(h.released_tfc || 0) === 0),
    `error=${legacyBlocked.error} message=${legacyBlocked.message || ''} stage=${afterLegacyBlock?.current_stage} held=${walletLegacy.held}`,
  );
} finally {
  if (prevClock == null) delete process.env.TRADEFLOW_TEST_CLOCK;
  else process.env.TRADEFLOW_TEST_CLOCK = prevClock;
  if (prevEnv == null) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = prevEnv;
  await cleanup(userId);
  console.log('CLEANED fixture');
}

const ownerAfter = await readOwner();
record(
  'owner-readonly-after',
  ownerAfter.j?.current_stage === ownerBefore.j?.current_stage
    && ownerAfter.j?.gate_status === ownerBefore.j?.gate_status
    && ownerAfter.j?.updated_at === ownerBefore.j?.updated_at
    && ownerAfter.j?.day1_date === ownerBefore.j?.day1_date
    && ownerAfter.j?.legacy_date === ownerBefore.j?.legacy_date
    && Number(ownerAfter.wallet?.available_tfc) === 9400
    && Number(ownerAfter.wallet?.held_tfc) === 1000
    && ownerAfter.holds.filter((h) => h.status === 'active').length === ownerBefore.holds.filter((h) => h.status === 'active').length,
  ownerAfter.j
    ? `stage=${ownerAfter.j.current_stage} gate=${ownerAfter.j.gate_status} wallet=${ownerAfter.wallet?.available_tfc}/${ownerAfter.wallet?.held_tfc}`
    : 'owner missing',
);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
