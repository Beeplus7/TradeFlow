import crypto from 'node:crypto';
import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady, isSchemaMissingError } from './captainSchema.mjs';
import { stripeBillingStatus, stripeSecretPresent, stripeWebhookSecretPresent } from './stripeReadiness.mjs';

export const TFC_PACKS = [
  { pack_key: 'tfc_10', pack_gbp: 10, tfc_amount: 10, label: '10 TFC pack', popular: false },
  { pack_key: 'tfc_20', pack_gbp: 20, tfc_amount: 20, label: '20 TFC pack', popular: false },
  { pack_key: 'tfc_30', pack_gbp: 30, tfc_amount: 30, label: '30 TFC pack', popular: false },
  { pack_key: 'tfc_50', pack_gbp: 50, tfc_amount: 50, label: '50 TFC pack', popular: true },
];

export function listTfcPacks() {
  return TFC_PACKS.map((p) => ({
    pack_key: p.pack_key,
    pack_gbp: p.pack_gbp,
    tfc_amount: p.tfc_amount,
    gbp_pence: p.pack_gbp * 100,
    label: p.label,
    popular: p.popular,
  }));
}

export { stripeBillingStatus, stripeSecretPresent };

function packValid(packGbp) {
  return TFC_PACKS.some((p) => p.pack_gbp === Number(packGbp));
}

export function stripeConfigured() {
  return stripeSecretPresent();
}

function originBase() {
  return (
    process.env.EXPO_PUBLIC_APP_URL ||
    process.env.TRADEFLOW_PUBLIC_URL ||
    'https://tradflow.online'
  ).replace(/\/$/, '');
}

export async function getTfcWallet(userId) {
  const billing = stripeBillingStatus();
  const packs = listTfcPacks();
  const sb = getServiceSupabase();
  if (!sb) {
    return {
      ok: false,
      error: 'supabase_not_configured',
      billing,
      packs,
      available: 0,
      held: 0,
      currency: 'GBP',
      ledger: [],
    };
  }
  const schemaReady = await captainSchemaReady(sb);
  if (!schemaReady) {
    return {
      ok: true,
      preview: true,
      schema_ready: false,
      gate: 'backup_before_ddl',
      available: 0,
      held: 0,
      currency: 'GBP',
      rate: '1 TFC = £1',
      ledger: [],
      packs,
      billing,
    };
  }

  await sb.from('tfc_wallets').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });

  const { data: wallet } = await sb
    .from('v_tfc_wallet')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  const { data: ledger } = await sb
    .from('tfc_ledger')
    .select('id, type, amount_tfc, balance_after, metadata, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);
  return {
    ok: true,
    schema_ready: true,
    available: Number(wallet?.available_tfc ?? 0),
    held: Number(wallet?.held_tfc ?? 0),
    currency: wallet?.currency ?? 'GBP',
    rate: '1 TFC = £1',
    ledger: (ledger ?? []).map((row) => ({
      id: row.id,
      type: row.type,
      amount_tfc: row.amount_tfc,
      balance_after: row.balance_after,
      created_at: row.created_at,
    })),
    packs,
    billing,
  };
}

export async function createTfcCheckout(userId, packGbp, memberEmail) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  if (!(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending', gate: 'backup_before_ddl' };
  }
  const billing = stripeBillingStatus();
  if (!billing.checkout_ready) {
    return { ok: false, error: 'stripe_not_configured', billing };
  }
  const pack = Number(packGbp);
  if (!packValid(pack)) return { ok: false, error: 'invalid_pack' };

  const secret = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET;
  const base = originBase();
  const packMeta = TFC_PACKS.find((p) => p.pack_gbp === pack);
  const params = new URLSearchParams({
    mode: 'payment',
    success_url: `${base}/app/trade-journey?tfc_ok=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/app/trade-journey?tfc_cancel=1`,
    'line_items[0][price_data][currency]': 'gbp',
    'line_items[0][price_data][product_data][name]': `TradeFlow TFC ${pack} pack`,
    'line_items[0][price_data][product_data][description]': `${pack} TFC — TradeFlow services · 1 TFC = £1`,
    'line_items[0][price_data][unit_amount]': String(pack * 100),
    'line_items[0][quantity]': '1',
    'metadata[type]': 'tfc_pack',
    'metadata[user_id]': userId,
    'metadata[pack_gbp]': String(pack),
    'metadata[pack_key]': packMeta?.pack_key || `tfc_${pack}`,
    'metadata[tfc_amount]': String(pack),
    'client_reference_id': userId,
  });
  if (memberEmail) params.set('customer_email', memberEmail);

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const session = await res.json();
  if (!res.ok) {
    return { ok: false, error: session.error?.message || 'stripe_checkout_failed' };
  }

  await sb.from('tfc_purchases').insert({
    user_id: userId,
    pack_gbp: pack,
    tfc_amount: pack,
    stripe_checkout_session_id: session.id,
    status: 'pending',
  });

  return { ok: true, url: session.url, session_id: session.id };
}

function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!sigHeader || !secret) return null;
  const parts = Object.fromEntries(
    sigHeader.split(',').map((p) => {
      const [k, v] = p.split('=');
      return [k, v];
    }),
  );
  const ts = parts.t;
  const v1 = parts.v1;
  if (!ts || !v1) return null;
  const payload = `${ts}.${rawBody}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (expected !== v1) return null;
  return JSON.parse(rawBody);
}

export async function handleStripeWebhook(rawBody, sigHeader) {
  const whSecret =
    process.env.STRIPE_WEBHOOK_SECRET || process.env.STRIPE_TFC_WEBHOOK_SECRET || '';
  if (!stripeWebhookSecretPresent()) {
    return { ok: false, error: 'stripe_webhook_not_configured', status: 503 };
  }
  let event;
  try {
    event = verifyStripeSignature(rawBody, sigHeader, whSecret);
  } catch {
    return { ok: false, error: 'invalid_signature', status: 400 };
  }
  if (!event) return { ok: false, error: 'invalid_signature', status: 400 };

  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured', status: 503 };
  if (!(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending', status: 503 };
  }

  if (event.type !== 'checkout.session.completed') {
    return { ok: true, ignored: true, type: event.type };
  }

  const session = event.data.object;
  if (session.metadata?.type && session.metadata.type !== 'tfc_pack') {
    return { ok: true, ignored: true, skipped: 'not_tfc_pack' };
  }
  const userId = session.metadata?.user_id || session.client_reference_id;
  const tfcAmount = Number(session.metadata?.tfc_amount || session.metadata?.pack_gbp || 0);
  if (!userId || !tfcAmount) {
    return { ok: false, error: 'missing_metadata', status: 400 };
  }

  const idempotencyKey = `stripe:${event.id}`;
  const { data: prior } = await sb
    .from('tfc_ledger')
    .select('id')
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();
  if (prior?.id) {
    return { ok: true, duplicate: true, event_id: event.id };
  }
  const { error: rpcErr } = await sb.rpc('credit_tfc_purchase', {
    p_user_id: userId,
    p_amount: tfcAmount,
    p_stripe_event_id: event.id,
    p_idempotency_key: idempotencyKey,
    p_metadata: { session_id: session.id },
  });
  if (rpcErr && !isSchemaMissingError(rpcErr)) {
    if (String(rpcErr.message).includes('duplicate') || rpcErr.code === '23505') {
      return { ok: true, duplicate: true };
    }
    return { ok: false, error: rpcErr.message, status: 500 };
  }

  await sb
    .from('tfc_purchases')
    .update({
      status: 'paid',
      paid_at: new Date().toISOString(),
      stripe_payment_intent_id: session.payment_intent,
    })
    .eq('stripe_checkout_session_id', session.id);

  return { ok: true, credited: tfcAmount, event_id: event.id };
}

/** Release active holds for a journey back to available TFC (service role, owner-checked). */
export async function releaseTfcHoldsForJourney(userId, journeyId) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  if (!(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending', gate: 'backup_before_ddl' };
  }
  const { data: journey } = await sb
    .from('captain_journeys')
    .select('id')
    .eq('id', journeyId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!journey?.id) return { ok: false, error: 'journey_not_found', status: 404 };

  const { data: holds, error: hErr } = await sb
    .from('tfc_holds')
    .select('id, amount_tfc, released_tfc, status')
    .eq('user_id', userId)
    .eq('journey_id', journeyId)
    .eq('status', 'active');
  if (hErr) return { ok: false, error: hErr.message };
  if (!holds?.length) return { ok: true, released: 0, note: 'no_active_holds' };

  const releaseTotal = holds.reduce(
    (s, h) => s + (Number(h.amount_tfc) - Number(h.released_tfc || 0)),
    0,
  );
  if (releaseTotal <= 0) return { ok: true, released: 0 };

  const { data: wallet, error: wErr } = await sb
    .from('tfc_wallets')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (wErr) return { ok: false, error: wErr.message };

  const available = Number(wallet?.available_tfc ?? 0);
  const held = Number(wallet?.held_tfc ?? 0);
  const nextAvail = available + releaseTotal;
  const nextHeld = Math.max(0, held - releaseTotal);

  const { error: wUpd } = await sb
    .from('tfc_wallets')
    .update({ available_tfc: nextAvail, held_tfc: nextHeld })
    .eq('user_id', userId);
  if (wUpd) return { ok: false, error: wUpd.message };

  for (const h of holds) {
    await sb
      .from('tfc_holds')
      .update({ status: 'released', released_tfc: Number(h.amount_tfc) })
      .eq('id', h.id);
  }

  await sb.from('tfc_ledger').insert({
    user_id: userId,
    type: 'release',
    amount_tfc: releaseTotal,
    balance_after: nextAvail,
    reference_type: 'captain_journey',
    reference_id: journeyId,
    idempotency_key: `release:${journeyId}:${Date.now()}`,
    metadata: { hold_count: holds.length },
  });

  return {
    ok: true,
    released: releaseTotal,
    wallet: { available_tfc: nextAvail, held_tfc: nextHeld },
  };
}

export async function withdrawUnusedTfc(userId) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  if (!(await captainSchemaReady(sb))) {
    return { ok: false, error: 'captain_schema_pending', gate: 'backup_before_ddl' };
  }
  const { data: wallet, error: wErr } = await sb
    .from('tfc_wallets')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (wErr) return { ok: false, error: wErr.message };
  const available = Number(wallet?.available_tfc ?? 0);
  const held = Number(wallet?.held_tfc ?? 0);
  if (held > 0) return { ok: false, error: 'held_tfc_not_withdrawable' };
  if (available <= 0) return { ok: false, error: 'nothing_to_withdraw' };

  if (!stripeConfigured()) {
    return { ok: false, error: 'stripe_not_configured', note: 'production_refund_requires_stripe' };
  }

  const refundAmount = available;
  const { error: updErr } = await sb
    .from('tfc_wallets')
    .update({ available_tfc: 0 })
    .eq('user_id', userId);
  if (updErr) return { ok: false, error: updErr.message };

  await sb.from('tfc_ledger').insert({
    user_id: userId,
    type: 'refund',
    amount_tfc: -refundAmount,
    balance_after: 0,
    metadata: { note: 'Unused TFC refund queued — original payment method via Stripe' },
    idempotency_key: `refund:${userId}:${Date.now()}`,
  });

  await sb.from('uprm_timeline').insert({
    user_id: userId,
    event_type: 'tfc_refund',
    message: `Unused TFC refund: ${refundAmount} TFC`,
    metadata: { amount_tfc: refundAmount },
  });

  return { ok: true, refunded_tfc: refundAmount, paper_note: 'Stripe refund API call required for live payout' };
}