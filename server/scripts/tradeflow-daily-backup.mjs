#!/usr/bin/env node
/**
 * Daily custom-format dump + proof. Never prints connection strings or secrets.
 * Does not restore. Does not touch the live database except a read-only dump.
 *
 * Needs one of: SUPABASE_DB_URL, DATABASE_URL.
 * If those are absent, logs failure and exits 1. Owner must supply the credential.
 */
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendBackupLog, backupDir, backupProofPath } from '../backupProof.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function dbUrl() {
  return String(process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
}

function fail(error) {
  appendBackupLog({ ok: false, error });
  console.log(JSON.stringify({ ok: false, error, at: new Date().toISOString() }));
  process.exit(1);
}

const url = dbUrl();
if (!url) fail('db_url_missing');

const dir = backupDir();
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const dumpName = `tradeflow-${stamp}.dump`;
const dumpPath = path.join(dir, dumpName);

const dump = spawnSync(
  'pg_dump',
  ['--format=custom', '--no-owner', '--no-privileges', '--file', dumpPath, url],
  { encoding: 'utf8' },
);
if (dump.status !== 0) {
  try { fs.unlinkSync(dumpPath); } catch { /* partial dump */ }
  fail('pg_dump_failed');
}

const list = spawnSync('pg_restore', ['--list', dumpPath], { encoding: 'utf8' });
if (list.status !== 0) fail('pg_restore_list_failed');

const proof = {
  ok: true,
  proof_at: new Date().toISOString(),
  dump_name: dumpName,
  method: 'pg_dump_custom_daily',
  bytes: fs.statSync(dumpPath).size,
};
fs.writeFileSync(backupProofPath(), `${JSON.stringify(proof, null, 2)}\n`);
appendBackupLog({ ok: true, dump_name: dumpName });
console.log(JSON.stringify({ ok: true, proof_at: proof.proof_at, dump_name: dumpName, bytes: proof.bytes }));
void root;
