#!/usr/bin/env node
/**
 * Abandon then soft-delete tests. Ephemeral fixture only.
 * Never prints emails, tokens, or hashes. Does not write the owner account.
 *
 *   TRADEFLOW_DATA_DIR=./data node server/scripts/tradeflow-abandoned-delete-test.mjs
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import {
  abandonJourneyByIdCaptain,
  deleteAbandonedJourneyByIdCaptain,
  igniteCaptain,
  loadCaptainContext,
  resumeJourneyByIdCaptain,
} from '../captainIgnition.mjs';
import { loadUpRmDesk } from '../uprmDesk.mjs';
import { getTfcWallet } from '../tfcStripe.mjs';
import {
  ensureMemberRecordForSupabaseUser,
  issueMemberToken,
} from '../memberStore.mjs';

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

const app = read('captain-ignition/App.tsx');
const uprm = read('uprm-dashboard/AnalyticalView.tsx');
const api = read('server/api.mjs');
record(
  'source-ui',
  api.includes('/delete')
    && app.includes('captain-abandoned-section')
    && app.includes('captain-delete-confirm')
    && uprm.includes('uprm-abandoned-section')
    && uprm.includes('uprm-delete-confirm')
    && uprm.includes('Type DELETE'),
  'Abandoned section and DELETE confirm are wired',
);

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('BLOCKED: supabase not configured');
  process.exit(2);
}
const sb = createClient(url, key, { auth: { persistSession: false } });

const { data: ownerLive } = await sb
  .from('captain_journeys')
  .select('id, status, amount_gbp, target_return_gbp, assessment_score')
  .eq('id', '7e756c7f-0000-0000-0000-000000000000')
  .maybeSingle();
const { data: ownerRows } = await sb
  .from('captain_journeys')
  .select('id, status, current_stage, amount_gbp, target_return_gbp, assessment_score, deleted_at')
  .eq('amount_gbp', 100)
  .eq('target_return_gbp', 100)
  .is('deleted_at', null);
const ownerKeep = (ownerRows ?? []).find((r) => Number(r.assessment_score) === 58) || ownerLive;
record(
  'owner-keep-before',
  !ownerKeep || (ownerKeep.status !== 'abandoned' && !ownerKeep.deleted_at),
  ownerKeep ? `status=${ownerKeep.status} stage=${ownerKeep.current_stage}` : 'no matching owner row required',
);

async function makeUser(tag) {
  const stamp = `${Date.now()}-${tag}`;
  const email = `abandon.delete.${stamp}@tradflow.test`;
  const password = `Tmp-${stamp}-Aa1!`;
  const { data: created, error } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: 'AbandonDeleteFixture', test: true },
  });
  if (error || !created?.user?.id) throw new Error('fixture_create_failed');
  ensureMemberRecordForSupabaseUser(created.user);
  await sb.from('tfc_wallets').upsert({
    user_id: created.user.id,
    available_tfc: 10400,
    held_tfc: 0,
  });
  return {
    userId: created.user.id,
    token: issueMemberToken(email),
  };
}

async function cleanup(userId) {
  await sb.from('tfc_holds').delete().eq('user_id', userId);
  await sb.from('captain_journey_events').delete().eq('user_id', userId);
  await sb.from('captain_assessment_scans').delete().eq('user_id', userId);
  await sb.from('uprm_timeline').delete().eq('user_id', userId);
  await sb.from('captain_journeys').delete().eq('user_id', userId);
  await sb.from('tfc_ledger').delete().eq('user_id', userId);
  await sb.from('tfc_wallets').delete().eq('user_id', userId);
  await sb.auth.admin.deleteUser(userId);
}

const a = await makeUser('a');
const b = await makeUser('b');

try {
  const ignited = await igniteCaptain(a.userId, { create_new: true });
  const journeyId = ignited.journey?.id;
  record('ignite', Boolean(ignited.ok && journeyId), `stage=${ignited.journey?.current_stage || ignited.error}`);

  const activeDelete = await deleteAbandonedJourneyByIdCaptain(a.userId, journeyId, 'DELETE');
  record('active-delete-blocked', activeDelete.ok === false && activeDelete.error === 'not_abandoned', `error=${activeDelete.error}`);

  const { count: ledgerBefore } = await sb
    .from('tfc_ledger')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', a.userId);

  const abandoned = await abandonJourneyByIdCaptain(a.userId, journeyId);
  const ctxAbandoned = await loadCaptainContext(a.userId);
  const deskAbandoned = await loadUpRmDesk(a.userId);
  record(
    'abandon-to-section',
    abandoned.ok
      && (ctxAbandoned.abandoned_journeys || []).some((j) => j.id === journeyId)
      && (deskAbandoned.analytical?.abandoned_journeys || []).some((j) => j.id === journeyId)
      && !(deskAbandoned.analytical?.journeys || []).some((j) => j.id === journeyId),
    `abandoned=${(ctxAbandoned.abandoned_journeys || []).length} live=${(deskAbandoned.analytical?.journeys || []).length}`,
  );

  const otherUser = await deleteAbandonedJourneyByIdCaptain(b.userId, journeyId, 'DELETE');
  record('other-user-blocked', otherUser.ok === false && otherUser.error === 'journey_forbidden', `error=${otherUser.error}`);

  const noConfirm = await deleteAbandonedJourneyByIdCaptain(a.userId, journeyId, 'nope');
  record('confirm-required', noConfirm.ok === false && noConfirm.error === 'confirm_required', `error=${noConfirm.error}`);

  const deleted = await deleteAbandonedJourneyByIdCaptain(a.userId, journeyId, 'DELETE');
  const ctxDeleted = await loadCaptainContext(a.userId);
  const deskDeleted = await loadUpRmDesk(a.userId);
  const { data: tomb } = await sb
    .from('captain_journeys')
    .select('id, status, deleted_at, deleted_owner_hash')
    .eq('id', journeyId)
    .maybeSingle();
  const wallet = await getTfcWallet(a.userId).catch(async () => {
    const { data } = await sb.from('tfc_wallets').select('available_tfc, held_tfc').eq('user_id', a.userId).maybeSingle();
    return { available: Number(data?.available_tfc ?? 0), held: Number(data?.held_tfc ?? 0) };
  });
  const { count: ledgerAfter } = await sb
    .from('tfc_ledger')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', a.userId);
  record(
    'delete-hides',
    deleted.ok
      && tomb?.status === 'abandoned'
      && Boolean(tomb?.deleted_at)
      && !(ctxDeleted.abandoned_journeys || []).some((j) => j.id === journeyId)
      && !(ctxDeleted.journeys || []).some((j) => j.id === journeyId)
      && !(deskDeleted.analytical?.abandoned_journeys || []).some((j) => j.id === journeyId)
      && !(deskDeleted.analytical?.journeys || []).some((j) => j.id === journeyId),
    `status=${tomb?.status} deleted=${Boolean(tomb?.deleted_at)}`,
  );
  record(
    'wallet-ledger',
    Number(wallet.available) === 10400
      && Number(wallet.held) === 0
      && Number(ledgerAfter) === Number(ledgerBefore),
    `available=${wallet.available} held=${wallet.held} ledger=${ledgerBefore}->${ledgerAfter}`,
  );

  const resumeDeleted = await resumeJourneyByIdCaptain(a.userId, journeyId);
  record('resume-deleted-blocked', resumeDeleted.ok === false && resumeDeleted.error === 'journey_closed', `error=${resumeDeleted.error}`);

  const next = await igniteCaptain(a.userId, { create_new: true });
  record(
    'new-journey-new-id',
    next.ok && next.journey?.id && next.journey.id !== journeyId,
    `new=${Boolean(next.journey?.id)} reused=${next.journey?.id === journeyId}`,
  );

  await sb
    .from('captain_journeys')
    .update({ current_stage: 'monday', status: 'active', stage_status: 'active' })
    .eq('id', next.journey.id)
    .eq('user_id', a.userId);
  const day1Abandon = await abandonJourneyByIdCaptain(a.userId, next.journey.id);
  const day1Delete = await deleteAbandonedJourneyByIdCaptain(a.userId, next.journey.id, 'DELETE');
  record(
    'day1-blocked',
    day1Abandon.error === 'trading_started' && day1Delete.error === 'not_abandoned',
    `abandon=${day1Abandon.error} delete=${day1Delete.error}`,
  );

  const apiBase = (process.env.TRADEFLOW_DELETE_TEST_API || 'http://127.0.0.1:4100').replace(/\/$/, '');
  try {
    const unauth = await fetch(`${apiBase}/api/captain/journeys/${next.journey.id}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'DELETE' }),
    });
    record('signed-unauth', unauth.status === 401, `status=${unauth.status}`);
  } catch (e) {
    record('signed-http', false, e instanceof Error ? e.message : 'api_unreachable');
  }
} finally {
  await cleanup(a.userId);
  await cleanup(b.userId);
  console.log('CLEANED fixtures');
}

const { data: ownerAfterRows } = await sb
  .from('captain_journeys')
  .select('id, status, current_stage, assessment_score, deleted_at')
  .eq('amount_gbp', 100)
  .eq('target_return_gbp', 100)
  .is('deleted_at', null);
const ownerAfter = (ownerAfterRows ?? []).find((r) => Number(r.assessment_score) === 58);
record(
  'owner-keep-after',
  !ownerKeep || (ownerAfter && ownerAfter.id === ownerKeep.id && ownerAfter.status === ownerKeep.status && !ownerAfter.deleted_at),
  ownerAfter ? `status=${ownerAfter.status} stage=${ownerAfter.current_stage}` : 'owner row unchanged or absent',
);

const failed = results.filter((r) => !r.ok);
console.log(`RESULT ${results.filter((r) => r.ok).length}/${results.length}`);
if (failed.length) for (const f of failed) console.log(`FAILED ${f.id}`);
process.exit(failed.length ? 1 : 0);
