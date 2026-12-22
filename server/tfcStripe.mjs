import crypto from 'node:crypto';
import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady, isSchemaMissingError } from './captainSchema.mjs';
import { stripeBillingStatus, stripeSecretPresent, stripeWebhookSecretPresent } from './stripeReadiness.mjs';
import {
  TFC_PACKS,
  listTfcPacks,
  packByGbp,
  packValid,
  quoteJourneyFee,
  RATE_LABEL,
  normalizeTier,
} from './tfcModel.mjs';

export { TFC_PACKS, listTfcPacks, quoteJourneyFee, RATE_LABEL };

export { stripeBillingStatus, stripeSecretPresent };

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
      demo_available: 0,
      tier: null,
      currency: 'GBP',
      rate: RATE_LABEL,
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

  const tier = wallet?.tier ? normalizeTier(wallet.tier) : null;
  return {
    ok: true,
    schema_ready: true,
    available: Number(wallet?.available_tfc ?? 0),
    held: Number(wallet?.held_tfc ?? 0),
    demo_available: Number(wallet?.demo_available_tfc ?? 0),
    tier,
    currency: wallet?.currency ?? 'GBP',
    rate: RATE_LABEL,
    ledger: (ledger ?? []).map((row) => ({
      id: row.id,
      type: row.type,
      amount_tfc: row.amount_tfc,
      balance_after: row.balance_after,
      created_at: row.created_at,
      metadata: row.metadata,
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
  const packMeta = packByGbp(pack);
  const tfcAmount = packMeta.tfc_amount;
  const tier = packMeta.tier || '';
  const params = new URLSearchParams({
    mode: 'payment',
    success_url: `${base}/app/payment-confirm?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/app/payment-confirm?cancelled=1`,
    'line_items[0][price_data][currency]': 'gbp',
    'line_items[0][price_data][product_data][name]': `TradeFlow ${packMeta.label}`,
    'line_items[0][price_data][product_data][description]':
      `${tfcAmount} TFC · ${RATE_LABEL}` + (tier ? ` · unlocks ${tier} fee rate` : ''),
    'line_items[0][price_data][unit_amount]': String(Math.round(pack * 100)),
    'line_items[0][quantity]': '1',
    'metadata[type]': 'tfc_pack',
    'metadata[user_id]': userId,
    'metadata[pack_gbp]': String(pack),
    'metadata[pack_key]': packMeta.pack_key,
    'metadata[tfc_amount]': String(tfcAmount),
    'metadata[tier]': tier,
    client_reference_id: userId,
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
    tfc_amount: tfcAmount,
    tier: packMeta.tier,
    stripe_checkout_session_id: session.id,
    status: 'pending',
  });

  return {
    ok: true,
    url: session.url,
    session_id: session.id,
    pack_gbp: pack,
    tfc_amount: tfcAmount,
    tier: packMeta.tier,
    mode: 'test',
  };
}

export function stripeCreditIdempotencyKey(eventId) {
  return `stripe:${eventId}`;
}

export function stripeDuplicateCredit(prior) {
  return Boolean(prior?.id);
}

/** Unit-testable. Returns invalid_signature or ok. Does not log the secret. */
export function classifyStripeSignature(rawBody, sigHeader, secret) {
  try {
    return verifyStripeSignature(rawBody, sigHeader, secret) ? 'ok' : 'invalid_signature';
  } catch {
    return 'invalid_signature';
  }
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
  const packGbp = Number(session.metadata?.pack_gbp || 0);
  const packMeta = packByGbp(packGbp);
  const tfcAmount = Number(
    session.metadata?.tfc_amount || packMeta?.tfc_amount || 0,
  );
  const tier = session.metadata?.tier || packMeta?.tier || null;
  if (!userId || !tfcAmount) {
    return { ok: false, error: 'missing_metadata', status: 400 };
  }

  const idempotencyKey = stripeCreditIdempotencyKey(event.id);
  const { data: prior } = await sb
    .from('tfc_ledger')
    .select('id')
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();
  if (stripeDuplicateCredit(prior)) {
    return { ok: true, duplicate: true, event_id: event.id };
  }
  const { error: rpcErr } = await sb.rpc('credit_tfc_purchase', {
    p_user_id: userId,
    p_amount: tfcAmount,
    p_stripe_event_id: event.id,
    p_idempotency_key: idempotencyKey,
    p_metadata: {
      session_id: session.id,
      pack_gbp: packGbp,
      tier,
      tfc_amount: tfcAmount,
    },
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
      tier: tier || null,
      tfc_amount: tfcAmount,
    })
    .eq('stripe_checkout_session_id', session.id);

  // In-app mailbox + optional email (Resend when configured)
  try {
    const { notifyPaymentCredited } = await import('./notifications.mjs');
    const { data: walletAfter } = await sb
      .from('v_tfc_wallet')
      .select('available_tfc, tier')
      .eq('user_id', userId)
      .maybeSingle();
    const { data: authUser } = await sb.auth.admin.getUserById(userId);
    const email =
      authUser?.user?.email ||
      session.customer_details?.email ||
      session.customer_email ||
      null;
    const displayName =
      authUser?.user?.user_metadata?.display_name ||
      authUser?.user?.user_metadata?.full_name ||
      email?.split('@')[0] ||
      'Captain';
    await notifyPaymentCredited({
      userId,
      email,
      displayName,
      packGbp: packGbp || session.metadata?.pack_gbp,
      tfcAmount,
      tier: tier || walletAfter?.tier || null,
      sessionId: session.id,
      available: Number(walletAfter?.available_tfc ?? tfcAmount),
    });
  } catch {
    /* notification failure must not fail webhook credit */
  }

  return { ok: true, credited: tfcAmount, tier, event_id: event.id };
}

/** Verify a Checkout session for the confirmation page (no secrets returned). */
export async function getCheckoutSessionStatus(sessionId, userId) {
  const id = String(sessionId || '').trim();
  if (!id.startsWith('cs_')) return { ok: false, error: 'invalid_session_id' };
  const secret = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET;
  if (!secret) return { ok: false, error: 'stripe_not_configured' };

  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${id}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const s = await res.json();
  if (!res.ok) return { ok: false, error: s.error?.message || 'stripe_session_lookup_failed' };

  const owner = s.metadata?.user_id || s.client_reference_id;
  if (userId && owner && owner !== userId) {
    return { ok: false, error: 'session_forbidden', status: 403 };
  }

  const paymentStatus = s.payment_status;
  const status = s.status;
  let verdict = 'unknown';
  if (status === 'expired') verdict = 'expired';
  else if (status === 'open') verdict = 'open';
  else if (status === 'complete' && paymentStatus === 'paid') verdict = 'paid';
  else if (status === 'complete') verdict = 'complete_unpaid';

  const sb = getServiceSupabase();
  let wallet = null;
  let purchase = null;
  if (sb && owner) {
    const { data: w } = await sb
      .from('v_tfc_wallet')
      .select('available_tfc, held_tfc, demo_available_tfc, tier')
      .eq('user_id', owner)
      .maybeSingle();
    wallet = w
      ? {
          available: Number(w.available_tfc ?? 0),
          held: Number(w.held_tfc ?? 0),
          demo: Number(w.demo_available_tfc ?? 0),
          tier: w.tier || null,
        }
      : null;
    const { data: p } = await sb
      .from('tfc_purchases')
      .select('status, tfc_amount, pack_gbp, tier, paid_at')
      .eq('stripe_checkout_session_id', id)
      .maybeSingle();
    purchase = p;
  }

  return {
    ok: true,
    mode: secret.startsWith('sk_test_') ? 'test' : secret.startsWith('sk_live_') ? 'live' : 'unknown',
    session_id: id,
    status,
    payment_status: paymentStatus,
    verdict,
    amount_total_pence: s.amount_total,
    currency: s.currency,
    pack_gbp: Number(s.metadata?.pack_gbp || purchase?.pack_gbp || 0) || null,
    tfc_amount: Number(s.metadata?.tfc_amount || purchase?.tfc_amount || 0) || null,
    tier: s.metadata?.tier || purchase?.tier || wallet?.tier || null,
    purchase_status: purchase?.status || null,
    wallet,
    rate: RATE_LABEL,
  };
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
