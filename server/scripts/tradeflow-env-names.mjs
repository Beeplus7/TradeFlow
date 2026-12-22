#!/usr/bin/env node
/**
 * Prints env NAMES only: present or missing. Never prints values.
 */
import 'dotenv/config';

const EXPECTED = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY',
  'TRADEFLOW_ADMIN_EMAILS',
  'TRADEFLOW_MEMBER_SALT',
  'TRADEFLOW_CAPTAIN_PASSWORD',
  'TRADEFLOW_GATE_BACKUP',
  'TRADEFLOW_GATE_BACKUP_PROOF_AT',
  'TRADEFLOW_GATE_SECURITY_ROTATION',
  'TRADEFLOW_GATE_SECURITY_ROTATED_AT',
  'TRADEFLOW_GATE_OAUTH',
];

const present = [];
const missing = [];
for (const name of EXPECTED) {
  if (String(process.env[name] || '').trim()) present.push(name);
  else missing.push(name);
}

const stripe = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET || '';
let stripeMode = 'missing';
if (stripe.startsWith('sk_live')) stripeMode = 'live';
else if (stripe.startsWith('sk_test')) stripeMode = 'test';
else if (stripe) stripeMode = 'unrecognised_prefix';

const webhookPresent = Boolean(
  String(process.env.STRIPE_WEBHOOK_SECRET || process.env.STRIPE_TFC_WEBHOOK_SECRET || '').trim(),
);
const webhookAliasPresent = Boolean(String(process.env.STRIPE_TFC_WEBHOOK_SECRET || '').trim());

console.log(JSON.stringify({
  present,
  missing,
  stripe_mode: stripeMode,
  stripe_webhook_secret_present: webhookPresent,
  stripe_tfc_webhook_secret_alias: webhookAliasPresent ? 'present' : 'optional_fallback',
  note: stripeMode === 'test'
    ? 'Test secret is present on this host. Staged beta expects that. Do not switch it to live from this script.'
    : stripeMode === 'live'
      ? 'Live secret is present. This script does not change it.'
      : 'Stripe secret missing or unrecognised.',
}, null, 2));
