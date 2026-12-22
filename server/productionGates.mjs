import { captainSchemaReady } from './captainSchema.mjs';
import { stripeBillingStatus, stripeMode } from './stripeReadiness.mjs';
import { memberSaltState } from './memberStore.mjs';
import { backupAgeStatus, newerProofAt, readBackupProof } from './backupProof.mjs';

export { backupAgeStatus };

function gateFromEnv(name, fallback = 'BLOCKED') {
  const v = process.env[name];
  if (!v) return fallback;
  const u = String(v).trim().toUpperCase();
  if (u === 'PASS' || u === 'READY') return 'PASS';
  if (u === 'BLOCKED' || u === 'PENDING') return u === 'PENDING' ? 'PENDING' : 'BLOCKED';
  return fallback;
}

/** Google OAuth publishing state — env override only; never infers secrets. */
export function googleOauthGate() {
  const raw =
    process.env.TRADEFLOW_GATE_OAUTH ||
    process.env.GOOGLE_OAUTH_PUBLISHING_STATUS ||
    'testing';
  const s = String(raw).trim().toLowerCase();
  if (s === 'production' || s === 'pass') return 'production';
  if (s === 'testing' || s === 'wip') return 'testing';
  return 'testing';
}

/**
 * Desk + /api/readiness gates. PASS on backup/security only via env proof fields.
 */
export async function loadProductionGates(sb) {
  const schemaReady = sb ? await captainSchemaReady(sb) : false;
  const billing = stripeBillingStatus();
  const secretMode = stripeMode();

  const security = gateFromEnv('TRADEFLOW_GATE_SECURITY_ROTATION', 'BLOCKED');
  const backup = gateFromEnv('TRADEFLOW_GATE_BACKUP', 'BLOCKED');
  const envProofAt = process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT?.trim() || null;
  const fileProof = readBackupProof();
  const backupProofAt = newerProofAt(fileProof?.proof_at || null, envProofAt);
  const securityProofAt = process.env.TRADEFLOW_GATE_SECURITY_ROTATED_AT?.trim() || null;

  const oauth = googleOauthGate();
  const liveExchange = false;
  const backupAge = backupAgeStatus(backup === 'PASS' ? backupProofAt : null);
  const saltState = memberSaltState();
  const production = String(process.env.NODE_ENV || '').trim() === 'production';

  const red = [];
  if (security !== 'PASS') red.push('security_rotation');
  if (backup !== 'PASS') red.push('backup');
  if (!schemaReady) red.push('captain_schema');
  if (secretMode === 'live') red.push('stripe_live');
  if (oauth !== 'production') red.push('oauth_production');
  if (production && saltState !== 'set') red.push('member_salt');

  return {
    captain_schema: schemaReady ? 'READY' : 'PENDING',
    security_rotation: security,
    security_rotated_at: security === 'PASS' ? securityProofAt : null,
    backup,
    backup_proof_at: backup === 'PASS' ? backupProofAt : null,
    backup_age_hours: backupAge.backup_age_hours,
    backup_age_alert: backupAge.backup_age_alert,
    member_salt: saltState,
    stripe_mode: secretMode === 'live' ? 'live' : secretMode === 'test' ? 'test' : secretMode,
    stripe_checkout: billing.checkout_ready ? 'ready' : 'missing',
    oauth_google: oauth,
    live_exchange: liveExchange,
    multi_journey_unique_index: schemaReady ? 'ACTIVE' : 'PENDING',
    staged_beta: red.length > 0,
    blocked_gates: red,
    production_complete: red.length === 0,
    ddl_frozen: backup !== 'PASS',
    note:
      backup !== 'PASS'
        ? 'Captain migration applied with backup gate BLOCKED — owner must record PITR/export proof in TRADEFLOW_GATE_BACKUP_* before further DDL.'
        : null,
  };
}