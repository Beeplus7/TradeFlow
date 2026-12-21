/** Stripe credential checks (VisaGuide VGC / AiKOVA AKC pattern). No secret values in responses. */

export function stripeSecretPresent() {
  const key = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET || '';
  return Boolean(String(key).trim());
}

export function stripeWebhookSecretPresent() {
  const s =
    process.env.STRIPE_WEBHOOK_SECRET ||
    process.env.STRIPE_TFC_WEBHOOK_SECRET ||
    '';
  return Boolean(String(s).trim());
}

/** missing | test | live | ok (unrecognized prefix but set) */
export function stripeMode() {
  const key = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET || '';
  if (!key) return 'missing';
  if (key.startsWith('sk_live')) return 'live';
  if (key.startsWith('sk_test')) return 'test';
  return 'ok';
}

export function publishableStripeMode() {
  const key =
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
    process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
    '';
  if (!key) return 'missing';
  if (key.startsWith('pk_live')) return 'live';
  if (key.startsWith('pk_test')) return 'test';
  return 'ok';
}

/** Safe for /api/readiness and wallet UI banners */
export function stripeBillingStatus() {
  const secret = stripeMode();
  const publishable = publishableStripeMode();
  const webhook = stripeWebhookSecretPresent() ? 'configured' : 'missing';
  const checkoutReady = secret !== 'missing' && publishable !== 'missing';
  return {
    stripe_secret: secret,
    stripe_publishable: publishable,
    stripe_webhook: webhook,
    checkout_ready: checkoutReady,
    webhook_ready: checkoutReady && webhook === 'configured',
  };
}