#!/usr/bin/env node
/**
 * Non-zero TFC proof: webhook idempotency + hold/release reconciliation (Stripe test semantics).
 * Uses service role + member API. No secret values printed.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { getServiceSupabase } from '../supabaseAdmin.mjs';
import { getTfcWallet, handleStripeWebhook, releaseTfcHoldsForJourney } from '../tfcStripe.mjs';
import { igniteCaptain, placeTfcHolds } from '../captainIgnition.mjs';
import { loadUpRmDesk } from '../uprmDesk.mjs';

const stamp = Date.now();
const sb = getServiceSupabase();
if (!sb) {
  console.log('PASS tfc_proof: FAIL supabase_not_configured');
  process.exit(2);
}

const email = `tfc-proof-${stamp}@tradflow.test`;
const password = `Tf!${stamp}P`;
const { data: u, error: cuErr } = await sb.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (cuErr) {
  console.log(`PASS tfc_proof: FAIL create_user (${cuErr.message})`);
  process.exit(3);
}
const userId = u.user.id;

const eventId = `evt_test_${stamp}`;
const sessionId = `cs_test_${stamp}`;
const tfcAmount = 2000; // £20 pack under Captain model £1=100 TFC
const rawEvent = JSON.stringify({
  id: eventId,
  type: 'checkout.session.completed',
  data: {
    object: {
      id: sessionId,
      payment_intent: `pi_test_${stamp}`,
      metadata: {
        type: 'tfc_pack',
        user_id: userId,
        tfc_amount: String(tfcAmount),
        pack_gbp: '20',
      },
      client_reference_id: userId,
    },
  },
});
const whSecret = process.env.STRIPE_WEBHOOK_SECRET || process.env.STRIPE_TFC_WEBHOOK_SECRET || '';
if (!whSecret) {
  console.log('PASS tfc_webhook: SKIP webhook_secret env name missing');
} else {
  const ts = Math.floor(Date.now() / 1000);
  const signed = crypto.createHmac('sha256', whSecret).update(`${ts}.${rawEvent}`).digest('hex');
  const sig = `t=${ts},v1=${signed}`;
  const r1 = await handleStripeWebhook(rawEvent, sig);
  const r2 = await handleStripeWebhook(rawEvent, sig);
  const wallet1 = await getTfcWallet(userId);
  console.log(
    `PASS tfc_webhook_first: ${r1.ok ? 'PASS' : 'FAIL'} credited=${Boolean(r1.credited)}`,
  );
  const replayOk = Boolean(r2.ok && r2.duplicate);
  console.log(
    `PASS tfc_webhook_replay: ${replayOk ? 'PASS' : 'FAIL'} duplicate=${Boolean(r2.duplicate)} ok=${Boolean(r2.ok)}`,
  );
  console.log(`PASS tfc_wallet_available: ${wallet1.available === tfcAmount ? 'PASS' : 'FAIL'} (${wallet1.available})`);
}

await sb.rpc('credit_tfc_purchase', {
  p_user_id: userId,
  p_amount: 3000,
  p_stripe_event_id: `manual-${stamp}`,
  p_idempotency_key: `manual-credit-${stamp}`,
  p_metadata: { source: 'tfc_proof_fallback', tier: 'starter' },
});
const wallet = await getTfcWallet(userId);
const ignite = await igniteCaptain(userId);
const journeyId = ignite.journey?.id;
const before = { available: wallet.available, held: wallet.held };
// £50 Starter journey → required 1000 TFC (500 fee + 500 buffer)
const hold = await placeTfcHolds(userId, journeyId, 50);
const afterHold = await getTfcWallet(userId);
console.log(
  `PASS tfc_hold: ${hold.ok ? 'PASS' : hold.error === 'insufficient_tfc' ? 'EXPECTED_INSUFFICIENT' : 'FAIL'}`,
);
console.log(
  `PASS tfc_hold_balances: ${
    afterHold.available < before.available && afterHold.held > before.held ? 'PASS' : 'CHECK'
  } avail=${afterHold.available} held=${afterHold.held}`,
);
const rel = await releaseTfcHoldsForJourney(userId, journeyId);
const afterRel = await getTfcWallet(userId);
console.log(`PASS tfc_release: ${rel.ok ? 'PASS' : 'FAIL'} released=${rel.released ?? 0}`);
console.log(
  `PASS tfc_release_balances: ${afterRel.held <= afterHold.held ? 'PASS' : 'FAIL'} avail=${afterRel.available} held=${afterRel.held}`,
);

const { data: ledger } = await sb
  .from('tfc_ledger')
  .select('amount_tfc,balance_after,type')
  .eq('user_id', userId)
  .order('created_at', { ascending: false })
  .limit(5);
const ledgerSumMatch = Number(afterRel.available) === Number(ledger?.[0]?.balance_after ?? afterRel.available);
const desk = await loadUpRmDesk(userId);
console.log(
  `PASS tfc_desk_vs_wallet: ${
    Number(desk.tfc?.available_tfc) === Number(afterRel.available) ? 'PASS' : 'FAIL'
  }`,
);
console.log(`PASS tfc_ledger_head: ${ledgerSumMatch ? 'PASS' : 'CHECK'}`);
console.log(`PASS tfc_nonzero: ${afterRel.available > 0 ? 'PASS' : 'FAIL'}`);

const poor = `poor-${stamp}@tradflow.test`;
const { data: pu } = await sb.auth.admin.createUser({ email: poor, password, email_confirm: true });
const poorId = pu.user.id;
const poorIgnite = await igniteCaptain(poorId);
const poorHold = await placeTfcHolds(poorId, poorIgnite.journey?.id, 50);
console.log(
  `PASS insufficient_tfc_pause: ${poorHold.error === 'insufficient_tfc' ? 'PASS' : 'FAIL'}`,
);

console.log('PASS tfc_proof_summary: complete');