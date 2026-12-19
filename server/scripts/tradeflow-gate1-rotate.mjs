/**
 * Gate 1: rotate what we can without printing secrets.
 * Supabase publishable/secret keys require Dashboard or Management API token (401 without it).
 *
 * Usage (from repo root, .env loaded):
 *   node server/scripts/tradeflow-gate1-rotate.mjs --db-only
 *   ROTATE_APPLY=1 node server/scripts/tradeflow-gate1-rotate.mjs --db-only
 *
 * After dashboard API key rotation, set ROTATE_SUPABASE_SECRET_KEY and
 * ROTATE_SUPABASE_PUBLISHABLE_KEY in env (do not commit) and run with --api-keys
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const exposedNames = [
  'SUPABASE_DB_PASSWORD',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'GOOGLE_CLIENT_SECRET',
  'SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'TRADEFLOW_MEMBER_PASSWORD',
  'TRADEFLOW_CAPTAIN_PASSWORD',
  'VPS_INITIAL_PASSWORD',
  'GITHUB_TOKEN',
  'GITHUB_WEBHOOK_SECRET',
];

function sha(name, value) {
  if (!value) return null;
  return crypto.createHash('sha256').update(`${name}:${value}`).digest('hex').slice(0, 16);
}

function envSet(path, key, value) {
  let text = fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '';
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
  fs.writeFileSync(path, text);
}

function testSupabaseKey(url, key) {
  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return sb.from('profiles').select('id').limit(1);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  console.log('=== EXPOSED SECRET NAMES (chat / summary) ===');
  for (const n of exposedNames) console.log(n);

  const url =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.EXPO_PUBLIC_SUPABASE_URL;
  const oldSecret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const oldPub =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY;

  const auditPath = '.rotation-audit.json';
  const audit = {
    at: new Date().toISOString(),
    old_secret_sha16: sha('secret', oldSecret),
    old_publishable_sha16: sha('publishable', oldPub),
  };
  fs.writeFileSync(auditPath, JSON.stringify(audit, null, 2));
  console.log(`Wrote ${auditPath} (sha16 fingerprints only, no values)`);

  if (args.has('--api-keys')) {
    const newSecret = process.env.ROTATE_SUPABASE_SECRET_KEY;
    const newPub = process.env.ROTATE_SUPABASE_PUBLISHABLE_KEY;
    if (!newSecret || !newPub || !url) {
      console.error(
        'BLOCKED: set ROTATE_SUPABASE_SECRET_KEY, ROTATE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL',
      );
      process.exit(2);
    }
    if (process.env.ROTATE_APPLY === '1') {
      envSet('.env', 'SUPABASE_SECRET_KEY', newSecret);
      envSet('.env', 'SUPABASE_SERVICE_ROLE_KEY', newSecret);
      envSet('.env', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', newPub);
      envSet('.env', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', newPub);
      envSet('.env', 'SUPABASE_PUBLISHABLE_KEY', newPub);
      console.log('Updated local .env key names (values not printed)');
    }
    const oldProbe = await testSupabaseKey(url, oldSecret);
    const newProbe = await testSupabaseKey(url, newSecret);
    console.log(
      JSON.stringify({
        old_secret_works: !oldProbe.error,
        new_secret_works: !newProbe.error,
        old_secret_error: oldProbe.error?.message ?? null,
      }),
    );
    return;
  }

  if (!args.has('--db-only')) {
    console.log(
      'Supabase API keys: BLOCKED without Dashboard — revoke/regenerate at Project Settings → API, then re-run with --api-keys',
    );
    return;
  }

  const dbUrl = process.env.SUPABASE_DB_PASSWORD;
  if (!dbUrl || !process.env.SUPABASE_PROJECT_REF) {
    console.error('BLOCKED: SUPABASE_DB_PASSWORD / SUPABASE_PROJECT_REF missing');
    process.exit(2);
  }

  const newDbPw = crypto.randomBytes(24).toString('base64url');
  const host = `db.${process.env.SUPABASE_PROJECT_REF}.supabase.co`;
  const conn = `postgresql://postgres@${host}:5432/postgres`;

  if (process.env.ROTATE_APPLY === '1') {
    const sql = `ALTER USER postgres PASSWORD '${newDbPw.replace(/'/g, "''")}';`;
    const r = spawnSync(
      'psql',
      ['-v', 'ON_ERROR_STOP=1', conn],
      {
        env: { ...process.env, PGPASSWORD: process.env.SUPABASE_DB_PASSWORD },
        input: sql,
        encoding: 'utf8',
      },
    );
    if (r.status !== 0) {
      console.error('DB password rotate failed:', r.stderr?.slice(0, 200));
      process.exit(1);
    }
    envSet('.env', 'SUPABASE_DB_PASSWORD', newDbPw);
    console.log('Rotated postgres DB password and updated .env (value not printed)');
  } else {
    console.log('Dry run: pass ROTATE_APPLY=1 to apply DB password rotation');
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});