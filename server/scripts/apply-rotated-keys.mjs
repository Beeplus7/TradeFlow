/**
 * Apply rotated Supabase JWT keys from env (never logs values).
 * Requires: ROTATE_SUPABASE_PUBLISHABLE_KEY, ROTATE_SUPABASE_SECRET_KEY
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';

const pub = process.env.ROTATE_SUPABASE_PUBLISHABLE_KEY?.trim();
const sec = process.env.ROTATE_SUPABASE_SECRET_KEY?.trim();
if (!pub || !sec) {
  console.error('BLOCKED: set ROTATE_SUPABASE_PUBLISHABLE_KEY and ROTATE_SUPABASE_SECRET_KEY');
  process.exit(2);
}

const url =
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://wexjbubhgeldxmnkqvrb.supabase.co';

const oldSec =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const oldPub =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

function sha16(label, v) {
  if (!v) return null;
  return crypto.createHash('sha256').update(`${label}:${v}`).digest('hex').slice(0, 16);
}

async function probe(key) {
  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await sb.from('profiles').select('id').limit(1);
  return !error;
}

const path = '.env';
let text = fs.readFileSync(path, 'utf8');
const set = (k, v) => {
  const line = `${k}=${v}`;
  const re = new RegExp(`^${k}=.*$`, 'm');
  text = re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n${line}\n`;
};
set('EXPO_PUBLIC_SUPABASE_URL', url);
set('NEXT_PUBLIC_SUPABASE_URL', url);
set('SUPABASE_URL', url);
set('EXPO_PUBLIC_SUPABASE_ANON_KEY', pub);
set('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', pub);
set('SUPABASE_PUBLISHABLE_KEY', pub);
set('SUPABASE_SECRET_KEY', sec);
set('SUPABASE_SERVICE_ROLE_KEY', sec);
fs.writeFileSync(path, text);

const oldSecWorks = oldSec ? await probe(oldSec) : null;
const newSecWorks = await probe(sec);
const newPubWorks = await probe(pub);

fs.writeFileSync(
  '.rotation-audit.json',
  JSON.stringify(
    {
      at: new Date().toISOString(),
      previous_secret_sha16: sha16('secret', oldSec),
      new_secret_sha16: sha16('secret', sec),
      previous_publishable_sha16: sha16('publishable', oldPub),
      new_publishable_sha16: sha16('publishable', pub),
      old_secret_still_works: oldSecWorks,
      new_secret_works: newSecWorks,
      new_publishable_works: newPubWorks,
    },
    null,
    2,
  ),
);

console.log(
  JSON.stringify({
    env_updated: true,
    old_secret_still_works: oldSecWorks,
    new_secret_works: newSecWorks,
    new_publishable_works: newPubWorks,
    old_secret_sha16: sha16('secret', oldSec),
    new_secret_sha16: sha16('secret', sec),
  }),
);

const deployEnv = spawnSync(
  'bash',
  ['-c', `set -a; source .env; set +a; bash deploy/sync-env-production.sh`],
  { stdio: 'inherit', cwd: process.cwd() },
);
if (deployEnv.status !== 0) {
  console.log(JSON.stringify({ vps_env_sync: 'failed_or_missing_script' }));
}