#!/usr/bin/env node
/** Run ON VPS only — never prints secret values */
import fs from 'node:fs';
import crypto from 'node:crypto';

const envPath = process.env.ENV_PATH || '/var/www/tradeflow/.env.production';
const oldPath =
  process.env.OLD_ENV_PATH || '/var/www/tradeflow/.env.production.bak-20261221-041829';

function parseEnv(path, key) {
  const text = fs.readFileSync(path, 'utf8');
  for (const line of text.split('\n')) {
    if (line.startsWith(`${key}=`)) {
      return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return null;
}

function hashPrefix(v) {
  if (!v) return 'none';
  return crypto.createHash('sha256').update(v).digest('hex').slice(0, 12);
}

function supabaseUrl(path) {
  for (const k of ['SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']) {
    const v = parseEnv(path, k);
    if (v) return v.replace(/\/$/, '');
  }
  return null;
}

async function testKey(url, key) {
  if (!url || !key) return 'ERR';
  const endpoint = `${url}/auth/v1/admin/users?per_page=1`;
  try {
    const r = await fetch(endpoint, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    return String(r.status);
  } catch {
    return 'ERR';
  }
}

const oldKey = parseEnv(oldPath, 'SUPABASE_SECRET_KEY');
const newKey = parseEnv(envPath, 'SUPABASE_SECRET_KEY');
const url = supabaseUrl(envPath);

const oh = hashPrefix(oldKey);
const nh = hashPrefix(newKey);
console.log('STEP1 old_hash_prefix', oh);
console.log('STEP1 new_hash_prefix', nh);
console.log('STEP1 hashes_differ', oh !== nh && oh !== 'none' && nh !== 'none' ? 'PASS' : 'FAIL');

const oldHttp = await testKey(url, oldKey);
const newHttp = await testKey(url, newKey);
console.log('STEP2 old_key_http', oldHttp);
console.log('STEP2 new_key_http', newHttp);

const oldRejected = ['401', '403'].includes(oldHttp);
const newAccepted = newHttp === '200';
console.log('STEP2 old_rejected', oldRejected ? 'PASS' : 'FAIL');
console.log('STEP2 new_accepted', newAccepted ? 'PASS' : 'FAIL');
console.log('GATE_READY', oldRejected && newAccepted ? 'yes' : 'no');