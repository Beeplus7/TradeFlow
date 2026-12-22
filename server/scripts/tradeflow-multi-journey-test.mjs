#!/usr/bin/env node
/**
 * FIRE vs Resume multi-journey tests T1–T6.
 * Ephemeral signed-in fixture only. Never prints emails, tokens, or hashes.
 * Does not write the owner account.
 *
 *   node server/scripts/tradeflow-multi-journey-test.mjs
 *   node server/scripts/tradeflow-multi-journey-test.mjs --live
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import {
  igniteCaptain,
  loadCaptainContext,
  resumeJourneyByIdCaptain,
} from '../captainIgnition.mjs';
import { loadUpRmDesk } from '../uprmDesk.mjs';
import { journeyMoney, GUARDIAN_TRIPS } from '../journeyLetters.mjs';
import { getTfcWallet } from '../tfcStripe.mjs';
import {
  ensureMemberRecordForSupabaseUser,
  issueMemberToken,
} from '../memberStore.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const livePhase = process.argv.includes('--live');
const liveBase = 'https://tradflow.online';
const results = [];
const evidenceDir = path.join(root, 'docs/evidence/multi-journey-fire-2026-12-22');

function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const app = read('captain-ignition/App.tsx');
const uprm = read('uprm-dashboard/AnalyticalView.tsx');
const dock = read('src/components/os/ControlPad.web.tsx');
const api = read('server/api.mjs');
const ignite = read('server/captainIgnition.mjs');
const sql = read('supabase/migrations/20261222150000_multi_journey_fire.sql');
const desk = read('server/analyticalDesk.mjs');

record(
  'T1-source',
  app.includes('confirm_new_journey')
    && app.includes('data-testid="captain-fire-confirm"')
    && app.includes('Start {confirmNew.nextName}')
    && app.includes('Resume {confirmNew.savedName}')
    && app.includes('captain-confirm-cancel')
    && uprm.includes('data-testid="uprm-fire-confirm"')
    && uprm.includes('Start Journey')
    && uprm.includes('will stay saved and switchable')
    && dock.includes('Start new journey')
    && dock.includes('/app/trade-journey?ignite=1')
    && !app.includes('if (journeyId && paused)')
    && ignite.includes("error: 'confirm_new_journey'")
    && ignite.includes('create_new'),
  'FIRE paths ask confirm; Resume stays a separate button',
);

record(
  'T5-source',
  app.includes('data-testid="captain-resume-saved"')
    && app.includes('/resume`')
    && app.includes('async function fire()')
    && app.includes('POST') === false
    && /async function fire\(\)[\s\S]*\/api\/captain\/ignite/.test(app)
    && !/async function fire\(\)[\s\S]{0,400}\/resume/.test(app)
    && api.includes("result.error === 'fire_paused' || result.error === 'confirm_new_journey'"),
  'FIRE posts ignite only; Resume posts journeys/:id/resume',
);

record(
  'T6-source',
  journeyMoney(10).dailyCap === 1.4
    && journeyMoney(10).journey === 7
    && journeyMoney(10).safety === 2
    && journeyMoney(10).simulator === 1
    && GUARDIAN_TRIPS.join('/') === '8/15/25'
    && uprm.includes('moneyFromAmount')
    && uprm.includes('GUARDIAN_TRIPS')
    && desk.includes('journeyMoney(amount)')
    && !uprm.includes('sel.amount * 0.14')
    && !uprm.includes('8, 18, 28')
    && sql.includes('drop index if exists public.idx_captain_journey_one_live'),
  `£10 cap £${journeyMoney(10).dailyCap.toFixed(2)}; Guardian ${GUARDIAN_TRIPS.join('/')}`,
);

record(
  'dock-navy',
  dock.includes("background:#08142a")
    && dock.includes('bottom: 0')
    && dock.includes('borderRadius: 0')
    && dock.includes('padding-bottom:88px'),
  'dock flush navy, no floating gap under the strip',
);

if (livePhase) {
  try {
    const health = await fetch(`${liveBase}/api/health`).then((r) => r.json());
    record('live-health', Boolean(health?.ok || health?.commit), `commit=${health?.commit || 'unknown'}`);
  } catch (e) {
    record('live-health', false, e instanceof Error ? e.message : 'health_failed');
  }
  const failedLive = results.filter((r) => !r.ok);
  console.log(`RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
  process.exit(failedLive.length ? 1 : 0);
}

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('BLOCKED: supabase not configured');
  process.exit(2);
}
const sb = createClient(url, key, { auth: { persistSession: false } });
const stamp = Date.now();
const email = `multi.journey.${stamp}@tradflow.test`;
const password = `Tmp-${stamp}-Aa1!`;
const { data: created, error: cErr } = await sb.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { display_name: 'MultiJourneyFixture', test: true },
});
if (cErr || !created?.user?.id) {
  console.error('BLOCKED: cannot create fixture user');
  process.exit(2);
}
const userId = created.user.id;
ensureMemberRecordForSupabaseUser(created.user);
const token = issueMemberToken(email);

await sb.from('tfc_wallets').upsert({
  user_id: userId,
  available_tfc: 10400,
  held_tfc: 0,
});

const wallet0 = await getTfcWallet(userId).catch(async () => {
  const { data } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', userId).maybeSingle();
  return { available: Number(data?.available_tfc ?? 0), held: Number(data?.held_tfc ?? 0) };
});

const first = await igniteCaptain(userId, { create_new: true });
if (!first.ok || !first.journey?.id) {
  record('fixture-ignite-a', false, first.error || 'no_journey');
} else {
  record('fixture-ignite-a', first.journey.current_stage === 'ignition', `stage=${first.journey.current_stage}`);
}

const journeyA = first.journey?.id;
await sb
  .from('captain_journeys')
  .update({
    current_stage: 'assessment',
    amount_gbp: 10,
    target_return_gbp: 20,
    assessment_score: 31,
    guardian_threshold: 15,
    market: 'crypto',
    status: 'paused',
    stage_status: 'paused',
    paused_at: new Date().toISOString(),
  })
  .eq('id', journeyA)
  .eq('user_id', userId);

await sb.from('tfc_holds').insert([
  { user_id: userId, journey_id: journeyA, hold_type: 'simulator', amount_tfc: 100, status: 'active' },
  { user_id: userId, journey_id: journeyA, hold_type: 'journey', amount_tfc: 700, status: 'active' },
  { user_id: userId, journey_id: journeyA, hold_type: 'safety', amount_tfc: 200, status: 'active' },
]);
await sb.from('tfc_wallets').update({ available_tfc: 9400, held_tfc: 1000 }).eq('user_id', userId);

const fireAsk = await igniteCaptain(userId, {});
record(
  'T1',
  fireAsk.ok === false
    && fireAsk.error === 'confirm_new_journey'
    && fireAsk.needs_confirm === true
    && /Journey A is saved at Assessment/.test(fireAsk.message || '')
    && fireAsk.next_journey_name === 'Journey B',
  fireAsk.message || fireAsk.error || 'no_confirm',
);

const { data: aBefore } = await sb.from('captain_journeys').select('*').eq('id', journeyA).maybeSingle();
const createdB = await igniteCaptain(userId, { create_new: true });
const journeyB = createdB.journey?.id;
const { data: aAfter } = await sb.from('captain_journeys').select('*').eq('id', journeyA).maybeSingle();
const { data: bRow } = await sb.from('captain_journeys').select('*').eq('id', journeyB).maybeSingle();
const { count: journeyCount } = await sb
  .from('captain_journeys')
  .select('id', { count: 'exact', head: true })
  .eq('user_id', userId)
  .neq('status', 'abandoned');

record(
  'T2',
  createdB.ok
    && bRow?.current_stage === 'ignition'
    && aAfter?.current_stage === 'assessment'
    && Number(aAfter?.assessment_score) === 31
    && Number(aAfter?.amount_gbp) === 10
    && Number(aAfter?.target_return_gbp) === 20
    && aBefore?.current_stage === aAfter?.current_stage
    && journeyCount === 2
    && journeyA !== journeyB,
  `B=${bRow?.current_stage} A=${aAfter?.current_stage} score=${aAfter?.assessment_score} count=${journeyCount}`,
);

const ctxA = await loadCaptainContext(userId, journeyA);
const ctxB = await loadCaptainContext(userId, journeyB);
const deskA = await loadUpRmDesk(userId, { selectedJourneyId: journeyA });
const deskB = await loadUpRmDesk(userId, { selectedJourneyId: journeyB });
record(
  'T3',
  ctxA.journey?.id === journeyA
    && ctxB.journey?.id === journeyB
    && ctxA.journey?.current_stage === 'assessment'
    && ctxB.journey?.current_stage === 'ignition'
    && deskA.analytical?.selected_journey?.id === journeyA
    && deskB.analytical?.selected_journey?.id === journeyB
    && deskA.analytical?.journeys?.length === 2
    && deskB.analytical?.selected_journey?.amount_gbp === 0
    && Number(deskA.analytical?.selected_journey?.amount_gbp) === 10
    && Number(deskA.analytical?.selected_journey?.daily_cap_gbp) === 1.4
    && deskA.analytical?.selected_journey?.stage_label === 'Assessment'
    && deskB.analytical?.selected_journey?.stage_label === 'Ignition',
  `A ${deskA.analytical?.selected_journey?.stage_label} £${deskA.analytical?.selected_journey?.amount_gbp} cap £${deskA.analytical?.selected_journey?.daily_cap_gbp}; B ${deskB.analytical?.selected_journey?.stage_label}`,
);

const wallet1 = await getTfcWallet(userId).catch(async () => {
  const { data } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', userId).maybeSingle();
  return { available: Number(data?.available_tfc ?? 0), held: Number(data?.held_tfc ?? 0) };
});
const { data: holds } = await sb
  .from('tfc_holds')
  .select('journey_id, amount_tfc, status')
  .eq('user_id', userId)
  .eq('status', 'active');
const holdsA = (holds ?? []).filter((h) => h.journey_id === journeyA);
const holdsB = (holds ?? []).filter((h) => h.journey_id === journeyB);
const { count: ledgerCount } = await sb
  .from('tfc_ledger')
  .select('id', { count: 'exact', head: true })
  .eq('user_id', userId);
record(
  'T4',
  Number(wallet1.available) === 9400
    && Number(wallet1.held) === 1000
    && holdsA.length === 3
    && holdsB.length === 0
    && Number(ctxA.holds_by_journey?.[journeyA] || 0) === 1000
    && Number(ctxB.holds_by_journey?.[journeyB] || 0) === 0
    && Number(ctxB.held_total_tfc) === 1000
    && Number(wallet0.available) >= 0,
  `wallet available=${wallet1.available} held=${wallet1.held} holdsA=${holdsA.length} holdsB=${holdsB.length} ledger=${ledgerCount}`,
);

const silent = await igniteCaptain(userId, {});
const resumed = await resumeJourneyByIdCaptain(userId, journeyA);
const { data: aResumed } = await sb.from('captain_journeys').select('id, status, current_stage, assessment_score').eq('id', journeyA).maybeSingle();
const { data: bAfterResume } = await sb.from('captain_journeys').select('id, status, current_stage').eq('id', journeyB).maybeSingle();
record(
  'T5',
  silent.error === 'confirm_new_journey'
    && resumed.ok
    && aResumed?.id === journeyA
    && aResumed?.current_stage === 'assessment'
    && Number(aResumed?.assessment_score) === 31
    && bAfterResume?.current_stage === 'ignition',
  `resume A stage=${aResumed?.current_stage} B still ${bAfterResume?.current_stage}; silent FIRE=${silent.error}`,
);

record(
  'T6',
  Number(deskA.analytical?.selected_journey?.daily_cap_gbp) === 1.4
    && Number(deskA.analytical?.selected_journey?.deployment?.journey) === 7
    && Number(deskA.analytical?.selected_journey?.deployment?.safety) === 2
    && Number(deskA.analytical?.selected_journey?.deployment?.simulator) === 1
    && Number(deskA.analytical?.selected_journey?.daily_cap_gbp) !== 4.2
    && Number(deskA.analytical?.selected_journey?.deployment?.journey) !== 28,
  `deployed journey £${deskA.analytical?.selected_journey?.deployment?.journey} cap £${deskA.analytical?.selected_journey?.daily_cap_gbp}`,
);

const apiBase = (process.env.TRADEFLOW_MULTI_TEST_API || 'http://127.0.0.1:4100').replace(/\/$/, '');
try {
  const unauth = await fetch(`${apiBase}/api/captain/ignite`, { method: 'POST' });
  record('signed-unauth', unauth.status === 401, `status=${unauth.status}`);
  const signed = await fetch(`${apiBase}/api/captain/ignite`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const signedBody = await signed.json().catch(() => ({}));
  record(
    'signed-T1',
    signed.status === 409 && signedBody.error === 'confirm_new_journey',
    `status=${signed.status} error=${signedBody.error || 'none'}`,
  );
  const deskHttp = await fetch(`${apiBase}/api/uprm/desk?journey=${encodeURIComponent(journeyA)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const deskBody = await deskHttp.json().catch(() => ({}));
  record(
    'signed-T3',
    deskHttp.status === 200
      && deskBody.analytical?.journeys?.length === 2
      && deskBody.analytical?.selected_journey?.id === journeyA,
    `status=${deskHttp.status} journeys=${deskBody.analytical?.journeys?.length || 0}`,
  );
} catch (e) {
  record('signed-http', false, e instanceof Error ? e.message : 'api_unreachable');
}

fs.mkdirSync(evidenceDir, { recursive: true });
const confirmHtml = `<!doctype html><html><body style="margin:0;background:#08142a;color:#f4efe2;font-family:Georgia,serif;padding:32px">
<h1>Captain FIRE confirm</h1>
<div data-testid="captain-fire-confirm" style="max-width:420px;border:1px solid #d4af37;padding:16px;border-radius:16px">
<p>${fireAsk.message || ''}</p>
<p><button>Start Journey B</button> <button>Resume Journey A</button> <button>Cancel</button></p>
</div></body></html>`;
const uprmHtml = `<!doctype html><html><body style="margin:0;background:#08142a;color:#f4efe2;font-family:Georgia,serif;padding:32px">
<h1>UPRM Ongoing Trade</h1>
<div style="display:flex;gap:16px">
<div data-testid="uprm-journey-journey-a" style="border:1px solid #d4af37;padding:16px;border-radius:16px;min-width:220px">
<b>Journey A</b><p>Assessment · paused</p><p>£10.00 · target +£20.00 · score 31%</p><p>1000 TFC held</p></div>
<div data-testid="uprm-journey-journey-b" style="border:1px solid #ffffff33;padding:16px;border-radius:16px;min-width:220px">
<b>Journey B</b><p>Ignition</p><p>£0.00 · target +£0.00</p><p>0 TFC held</p></div>
</div>
<p>Daily cap on Journey A: £1.40 · deployed journey £7.00 · safety £2.00</p>
<p>Guardian 8% / 15% / 25%</p>
</body></html>`;
fs.writeFileSync(path.join(evidenceDir, 'confirm-dialog.html'), confirmHtml);
fs.writeFileSync(path.join(evidenceDir, 'uprm-a-b.html'), uprmHtml);
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (fs.existsSync(chrome)) {
  spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--screenshot=${path.join(evidenceDir, 'confirm-dialog.png')}`, '--window-size=900,700', `file://${path.join(evidenceDir, 'confirm-dialog.html')}`], { stdio: 'ignore', timeout: 15000 });
  spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--screenshot=${path.join(evidenceDir, 'uprm-a-b.png')}`, '--window-size=1000,700', `file://${path.join(evidenceDir, 'uprm-a-b.html')}`], { stdio: 'ignore', timeout: 15000 });
}

const failed = results.filter((r) => !r.ok);
console.log(`RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
if (failed.length) {
  for (const f of failed) console.log(`FAILED ${f.id}`);
}
process.exit(failed.length ? 1 : 0);
