#!/usr/bin/env node
/**
 * Prep-stage abandon must persist and hide the journey from UPRM.
 * Ephemeral signed-in fixture only. Never prints emails, tokens, or hashes.
 * Does not write the owner account.
 *
 *   node server/scripts/tradeflow-abandon-journey-test.mjs
 */
import 'dotenv/config';
if (!process.env.TRADEFLOW_DATA_DIR || process.env.TRADEFLOW_DATA_DIR.startsWith('/var/www/')) {
  process.env.TRADEFLOW_DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import {
  abandonJourneyByIdCaptain,
  igniteCaptain,
  loadCaptainContext,
  pauseJourneyByIdCaptain,
} from '../captainIgnition.mjs';
import { loadUpRmDesk } from '../uprmDesk.mjs';
import { getTfcWallet } from '../tfcStripe.mjs';
import {
  ensureMemberRecordForSupabaseUser,
  issueMemberToken,
} from '../memberStore.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const results = [];

function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const app = read('captain-ignition/App.tsx');
const uprm = read('uprm-dashboard/AnalyticalView.tsx');
const deskHook = read('uprm-dashboard/useAnalyticalDesk.ts');
const api = read('server/api.mjs');
const ignite = read('server/captainIgnition.mjs');

record(
  'source-api',
  api.includes('/abandon') && api.includes('abandonJourneyByIdCaptain'),
  'POST /api/captain/journeys/:id/abandon is wired',
);
record(
  'source-captain',
  app.includes('/abandon`')
    && app.includes('data-testid="captain-abandon-confirm"')
    && app.includes('async function abandonJourney'),
  'Captain Confirm abandon posts the persist route',
);
record(
  'source-uprm',
  uprm.includes('data-testid="uprm-abandon"')
    && uprm.includes('data-testid="uprm-abandon-confirm"')
    && deskHook.includes('/abandon`')
    && ignite.includes("status: 'abandoned'"),
  'UPRM can abandon a prep journey and lists hide abandoned rows',
);

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('BLOCKED: supabase not configured');
  process.exit(2);
}
const sb = createClient(url, key, { auth: { persistSession: false } });
const stamp = Date.now();
const email = `abandon.journey.${stamp}@tradflow.test`;
const password = `Tmp-${stamp}-Aa1!`;
const { data: created, error: cErr } = await sb.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { display_name: 'AbandonFixture', test: true },
});
if (cErr || !created?.user?.id) {
  console.error('BLOCKED: cannot create fixture user');
  process.exit(2);
}
const userId = created.user.id;
ensureMemberRecordForSupabaseUser(created.user);
const token = issueMemberToken(email);

async function cleanup() {
  await sb.from('tfc_holds').delete().eq('user_id', userId);
  await sb.from('captain_journey_events').delete().eq('user_id', userId);
  await sb.from('uprm_timeline').delete().eq('user_id', userId);
  await sb.from('captain_journeys').delete().eq('user_id', userId);
  await sb.from('tfc_ledger').delete().eq('user_id', userId);
  await sb.from('tfc_wallets').delete().eq('user_id', userId);
  await sb.auth.admin.deleteUser(userId);
}

try {
  await sb.from('tfc_wallets').upsert({
    user_id: userId,
    available_tfc: 10400,
    held_tfc: 0,
  });

  const first = await igniteCaptain(userId, { create_new: true });
  const journeyA = first.journey?.id;
  record(
    'fixture-ignite',
    Boolean(first.ok && journeyA && first.journey.current_stage === 'ignition'),
    `stage=${first.journey?.current_stage || first.error || 'none'}`,
  );

  await sb.from('tfc_holds').insert([
    { user_id: userId, journey_id: journeyA, hold_type: 'simulator', amount_tfc: 100, status: 'active' },
    { user_id: userId, journey_id: journeyA, hold_type: 'journey', amount_tfc: 700, status: 'active' },
    { user_id: userId, journey_id: journeyA, hold_type: 'safety', amount_tfc: 200, status: 'active' },
  ]);
  await sb.from('tfc_wallets').update({ available_tfc: 9400, held_tfc: 1000 }).eq('user_id', userId);

  const abandoned = await abandonJourneyByIdCaptain(userId, journeyA);
  const { data: rowA } = await sb
    .from('captain_journeys')
    .select('id, status, current_stage')
    .eq('id', journeyA)
    .maybeSingle();
  const ctxAfter = await loadCaptainContext(userId);
  const deskAfter = await loadUpRmDesk(userId);
  const walletAfter = await getTfcWallet(userId).catch(async () => {
    const { data } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', userId).maybeSingle();
    return { available: Number(data?.available_tfc ?? 0), held: Number(data?.held_tfc ?? 0) };
  });
  const { data: holdsAfter } = await sb
    .from('tfc_holds')
    .select('id, status')
    .eq('user_id', userId)
    .eq('journey_id', journeyA)
    .eq('status', 'active');

  record(
    'prep-abandon',
    abandoned.ok
      && rowA?.status === 'abandoned'
      && !(ctxAfter.journeys || []).some((j) => j.id === journeyA)
      && !(deskAfter.analytical?.journeys || []).some((j) => j.id === journeyA)
      && (deskAfter.analytical?.journeys || []).length === 0,
    `status=${rowA?.status} captain=${(ctxAfter.journeys || []).length} uprm=${(deskAfter.analytical?.journeys || []).length}`,
  );
  record(
    'holds-released',
    Number(walletAfter.available) === 10400
      && Number(walletAfter.held) === 0
      && (holdsAfter || []).length === 0
      && Number(abandoned.released_tfc || 0) === 1000,
    `available=${walletAfter.available} held=${walletAfter.held} released=${abandoned.released_tfc || 0}`,
  );

  const pauseClosed = await pauseJourneyByIdCaptain(userId, journeyA);
  record(
    'pause-abandoned-blocked',
    pauseClosed.ok === false && pauseClosed.error === 'journey_closed',
    `error=${pauseClosed.error || 'none'}`,
  );

  const second = await igniteCaptain(userId, { create_new: true });
  const journeyB = second.journey?.id;
  await sb
    .from('captain_journeys')
    .update({ current_stage: 'monday', status: 'active', stage_status: 'active' })
    .eq('id', journeyB)
    .eq('user_id', userId);
  const blocked = await abandonJourneyByIdCaptain(userId, journeyB);
  const { data: rowB } = await sb
    .from('captain_journeys')
    .select('id, status, current_stage')
    .eq('id', journeyB)
    .maybeSingle();
  const deskB = await loadUpRmDesk(userId);
  record(
    'trading-abandon-blocked',
    blocked.ok === false
      && blocked.error === 'trading_started'
      && rowB?.status === 'active'
      && (deskB.analytical?.journeys || []).some((j) => j.id === journeyB),
    `error=${blocked.error || 'none'} status=${rowB?.status} uprm=${(deskB.analytical?.journeys || []).length}`,
  );

  const apiBase = (process.env.TRADEFLOW_ABANDON_TEST_API || 'http://127.0.0.1:4100').replace(/\/$/, '');
  try {
    const unauth = await fetch(`${apiBase}/api/captain/journeys/${journeyB}/abandon`, { method: 'POST' });
    record('signed-unauth', unauth.status === 401, `status=${unauth.status}`);
    const signed = await fetch(`${apiBase}/api/captain/journeys/${journeyB}/abandon`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const signedBody = await signed.json().catch(() => ({}));
    record(
      'signed-trading-blocked',
      signed.status === 409 && signedBody.error === 'trading_started',
      `status=${signed.status} error=${signedBody.error || 'none'}`,
    );
  } catch (e) {
    record('signed-http', false, e instanceof Error ? e.message : 'api_unreachable');
  }
} finally {
  await cleanup();
  console.log('CLEANED test user');
}

const failed = results.filter((r) => !r.ok);
console.log(`RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
if (failed.length) {
  for (const f of failed) console.log(`FAILED ${f.id}`);
}
process.exit(failed.length ? 1 : 0);
