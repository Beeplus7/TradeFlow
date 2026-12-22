#!/usr/bin/env node
/**
 * No-owner cleanup tests T1-T9.
 * Never prints tokens, passwords, salt values, or member records.
 *   node server/scripts/tradeflow-cleanup-test.mjs
 *   node server/scripts/tradeflow-cleanup-test.mjs --live
 */
import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { backupAgeStatus } from '../backupProof.mjs';
import { memberSaltState } from '../memberStore.mjs';
import { parseTfcAmount } from '../adminCommand.mjs';
import { classifyStripeSignature, stripeDuplicateCredit } from '../tfcStripe.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const livePhase = process.argv.includes('--live');
const liveBase = 'https://tradflow.online';
const results = [];

function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}

function noSecret(text) {
  return !/sk_live|sk_test|whsec_|service_role|SUPABASE_SERVICE_ROLE|BEGIN [A-Z ]*PRIVATE KEY/.test(text);
}

function headerCounts(rawHeaders, name) {
  const lines = rawHeaders.split(/\r?\n/);
  return lines.filter((line) => line.toLowerCase().startsWith(`${name}:`)).length;
}

async function rawGet(url, extraHeaders = {}) {
  const res = await fetch(url, { headers: extraHeaders, redirect: 'manual' });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf, text: buf.toString('utf8') };
}

async function curlHeaders(url) {
  const child = spawn('curl', ['-sI', url], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (buf) => { out += buf.toString(); });
  const code = await new Promise((resolve) => child.on('close', resolve));
  return { code, out };
}

const nginx = fs.readFileSync(path.join(root, 'deploy/nginx/tradeflow.conf'), 'utf8');
const web = fs.readFileSync(path.join(root, 'server/web.mjs'), 'utf8');
const https = nginx.split('# HTTPS')[1] || '';
const apiLoc = https.split('location /api/')[1]?.split('location / {')[0] || '';
const webLoc = https.split('location / {')[1] || '';
record(
  'T1-source',
  !apiLoc.includes('add_header Strict-Transport-Security')
    && webLoc.includes('add_header Strict-Transport-Security')
    && webLoc.includes('X-Frame-Options "SAMEORIGIN"')
    && webLoc.includes("frame-ancestors 'self'")
    && !web.includes('securityHeaders'),
  'nginx web location owns headers; API location and web.mjs do not add a second copy',
);

record(
  'T2-source',
  nginx.includes('gzip on') && nginx.includes('application/javascript'),
  'tradflow nginx enables gzip for JavaScript',
);

const reportPath = path.join(root, 'docs/evidence/bundle-report.json');
let report = null;
try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch { report = null; }
record(
  'T3',
  Boolean(report?.first_load?.trade_journey_initial_bytes) && Boolean(report?.first_load?.entry_bytes),
  report
    ? `trade-journey ${report.first_load.trade_journey_initial_bytes} entry ${report.first_load.entry_bytes} first_load_raw ${report.first_load.raw_bytes} gzip ${report.first_load.gzip_bytes}`
    : 'bundle report missing',
);

const membersDoc = fs.readFileSync(path.join(root, 'docs/members-file-audit.md'), 'utf8');
record(
  'T4',
  membersDoc.includes('/var/www/tradeflow/data/members.json')
    && membersDoc.includes('Live file account count:')
    && !/@[a-z0-9.-]+\.[a-z]{2,}/i.test(membersDoc)
    && !/passwordHash/.test(membersDoc),
  'members audit report exists and has no emails or password hashes',
);

const stale = backupAgeStatus('2020-01-01T00:00:00Z', Date.parse('2020-01-03T00:00:00Z'));
const fresh = backupAgeStatus('2020-01-02T12:00:00Z', Date.parse('2020-01-03T00:00:00Z'));
const edge = backupAgeStatus('2020-01-02T00:00:00Z', Date.parse('2020-01-03T00:00:00Z'));
record(
  'T5',
  stale.backup_age_alert === true && stale.backup_age_hours === 48
    && fresh.backup_age_alert === false && fresh.backup_age_hours === 12
    && edge.backup_age_alert === false && edge.backup_age_hours === 24,
  `stale ${stale.backup_age_hours}h alert=${stale.backup_age_alert}; fresh ${fresh.backup_age_hours}h alert=${fresh.backup_age_alert}; 24h alert=${edge.backup_age_alert}`,
);

const webhookDoc = fs.readFileSync(path.join(root, 'docs/stripe-webhook-secret.md'), 'utf8');
record(
  'T6-doc',
  webhookDoc.includes('POST /api/stripe/webhook')
    && webhookDoc.includes('STRIPE_WEBHOOK_SECRET')
    && webhookDoc.includes('optional alias')
    && classifyStripeSignature('{}', 't=1,v1=deadbeef', 'whsec_unit') === 'invalid_signature'
    && stripeDuplicateCredit({ id: 'row' }) === true,
  'webhook trace documented; bad signature classified invalid; duplicate short-circuit holds',
);

const saltDoc = fs.readFileSync(path.join(root, 'docs/member-salt-rotation.md'), 'utf8');
const storeSrc = fs.readFileSync(path.join(root, 'server/memberStore.mjs'), 'utf8');
record(
  'T7-doc',
  saltDoc.includes('server/memberStore.mjs') && saltDoc.includes('line 10') && !saltDoc.includes(storeSrc.split('\n')[9].split("'")[1] || '___never___'),
  'salt rotation plan cites file and line and does not repeat the fallback',
);

async function waitHealthHarness() {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    if (hits < 3) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, commit: 'testhash' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [
    'server/scripts/tradeflow-wait-health.mjs',
    '--web', base,
    '--api', base,
    '--commit', 'testhash',
    '--tries', '6',
    '--delay-ms', '50',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (buf) => { out += buf.toString(); });
  child.stderr.on('data', (buf) => { out += buf.toString(); });
  const code = await new Promise((resolve) => child.on('close', resolve));
  server.close();

  const failServer = http.createServer((_req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, commit: 'other' }));
  });
  await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));
  const failPort = failServer.address().port;
  const failBase = `http://127.0.0.1:${failPort}`;
  const failChild = spawn(process.execPath, [
    'server/scripts/tradeflow-wait-health.mjs',
    '--web', failBase,
    '--api', failBase,
    '--commit', 'testhash',
    '--tries', '3',
    '--delay-ms', '30',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let failOut = '';
  failChild.stdout.on('data', (buf) => { failOut += buf.toString(); });
  failChild.stderr.on('data', (buf) => { failOut += buf.toString(); });
  const failCode = await new Promise((resolve) => failChild.on('close', resolve));
  failServer.close();
  return {
    ok: code === 0 && out.includes('"ok":true') && failCode !== 0 && failOut.includes('health_wait_timeout'),
    evidence: `retry_success_exit=${code} timeout_exit=${failCode}`,
  };
}

async function saltHarness() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradeflow-salt-'));
  const child = spawn(process.execPath, ['server/api.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '4299',
      NODE_ENV: 'production',
      TRADEFLOW_DATA_DIR: dataDir,
      TRADEFLOW_MEMBER_SALT: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (buf) => { log += buf.toString(); });
  child.stderr.on('data', (buf) => { log += buf.toString(); });
  const deadline = Date.now() + 20000;
  let ready = null;
  while (Date.now() < deadline) {
    if (child.exitCode != null) break;
    try {
      const res = await fetch('http://127.0.0.1:4299/api/readiness', { signal: AbortSignal.timeout(2000) });
      if (res.status === 200) {
        ready = await res.json();
        break;
      }
    } catch { /* booting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  child.kill();
  const fallback = storeSrc.split('\n')[9].match(/'([^']+)'/)?.[1] || '';
  const leaked = fallback && log.includes(fallback);
  const state = ready?.gates?.member_salt;
  const blocked = (ready?.gates?.blocked_gates || []).includes('member_salt');
  return {
    ok: Boolean(ready) && log.includes('member_salt_not_set') && (state === 'missing' || state === 'default') && blocked && !leaked && noSecret(log),
    evidence: `state=${state || 'none'} blocked=${blocked} warning=${log.includes('member_salt_not_set')} leaked=${Boolean(leaked)}`,
  };
}

const wait = await waitHealthHarness();
record('T8', wait.ok, wait.evidence);

const salt = await saltHarness();
record('T7', salt.ok, salt.evidence);

record('T7-state-fn', memberSaltState() === 'missing' || memberSaltState() === 'default' || memberSaltState() === 'set', `memberSaltState=${memberSaltState()}`);

async function startLocalApi() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradeflow-cleanup-'));
  const child = spawn(process.execPath, ['server/api.mjs'], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '4198', TRADEFLOW_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`local_api_exited_${child.exitCode}`);
    try {
      const res = await fetch('http://127.0.0.1:4198/api/health', { signal: AbortSignal.timeout(4000) });
      if (res.status === 200) return child;
    } catch { /* booting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error('local_api_did_not_boot');
}

let api;
try {
  api = await startLocalApi();
  const igniteRes = await fetch('http://127.0.0.1:4198/api/captain/ignite', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const ignite = { status: igniteRes.status, text: await igniteRes.text() };
  const bank = await rawGet('http://127.0.0.1:4198/api/member/bank');
  const bonus = await fetch('http://127.0.0.1:4198/api/admin/bonuses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"amount_tfc":"10k"}' });
  const bonusText = await bonus.text();
  const health = await rawGet('http://127.0.0.1:4198/api/health');
  const webhook = await fetch('http://127.0.0.1:4198/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=deadbeef' }, body: '{}' });
  const webhookBody = await webhook.json();
  const account = fs.readFileSync(path.join(root, 'app/app/account.tsx'), 'utf8');
  record(
    'T9',
    ignite.status === 401
      && bank.status === 401
      && bonus.status === 401
      && parseTfcAmount('10k') === 10000
      && parseTfcAmount('20k') === 20000
      && !account.includes('Digital passport')
      && !account.includes('Certificates')
      && health.status === 200
      && webhook.status === 400
      && webhookBody.error === 'invalid_signature'
      && noSecret(ignite.text + bank.text + bonusText + health.text),
    `ignite ${ignite.status} bank ${bank.status} bonus ${bonus.status} health ${health.status} webhook ${webhook.status}`,
  );
  record('T6', webhook.status === 400 && webhookBody.error === 'invalid_signature', `bad signature ${webhook.status} ${webhookBody.error}`);
} catch (err) {
  record('T9', false, err instanceof Error ? err.message : 'local_api_failed');
} finally {
  api?.kill();
}

if (livePhase) {
  const routes = ['/', '/api/health', '/app/account', '/app/trade-journey'];
  const names = ['strict-transport-security', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'content-security-policy'];
  let headersOk = true;
  const dumps = [];
  for (const route of routes) {
    const dump = await curlHeaders(`${liveBase}${route}`);
    const counts = names.map((name) => `${name}=${headerCounts(dump.out, name)}`);
    const frame = /x-frame-options:\s*SAMEORIGIN/i.test(dump.out);
    const csp = /content-security-policy:\s*frame-ancestors 'self'/i.test(dump.out);
    const once = names.every((name) => headerCounts(dump.out, name) === 1);
    if (!once || !frame || !csp || dump.code !== 0) headersOk = false;
    dumps.push(`${route} ${counts.join(' ')}`);
  }
  record('T1', headersOk, dumps.join(' | '));

  const index = await rawGet(`${liveBase}/`);
  const entryMatch = index.text.match(/\/_expo\/static\/js\/web\/entry-[^"]+\.js/);
  const entryPath = entryMatch ? entryMatch[0] : null;
  let encoding = null;
  let transferBytes = null;
  if (entryPath) {
    const curl = spawn('curl', ['-sD', '-', '-o', '/tmp/tradeflow-entry-live.bin', '-H', 'Accept-Encoding: gzip', `${liveBase}${entryPath}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    let curlOut = '';
    curl.stdout.on('data', (buf) => { curlOut += buf.toString(); });
    await new Promise((resolve) => curl.on('close', resolve));
    const enc = curlOut.match(/content-encoding:\s*(\S+)/i);
    encoding = enc ? enc[1].trim() : null;
    try { transferBytes = fs.statSync('/tmp/tradeflow-entry-live.bin').size; } catch { transferBytes = null; }
  }
  record('T2', encoding === 'gzip' || encoding === 'br', `entry encoding=${encoding || 'none'} transfer_bytes=${transferBytes}`);

  let journeyBytes = null;
  if (entryPath) {
    const entryJs = await rawGet(`${liveBase}${entryPath}`);
    const journeyMatch = entryJs.text.match(/trade-journey-[a-f0-9]+\.js/);
    if (journeyMatch) {
      const journey = await rawGet(`${liveBase}/_expo/static/js/web/${journeyMatch[0]}`);
      journeyBytes = journey.buf.length;
    }
  }
  record('T3', Boolean(report?.first_load?.trade_journey_initial_bytes) && Number.isFinite(journeyBytes), `live trade-journey bytes=${journeyBytes} report=${report?.first_load?.trade_journey_initial_bytes}`);

  const liveReady = await fetch(`${liveBase}/api/readiness`);
  const liveReadyText = await liveReady.text();
  let liveGates = {};
  try { liveGates = JSON.parse(liveReadyText).gates || {}; } catch { liveGates = {}; }
  record(
    'T4',
    membersDoc.includes('/var/www/tradeflow/data/members.json')
      && !/@[a-z0-9.-]+\.[a-z]{2,}/i.test(liveReadyText)
      && !/passwordHash/.test(liveReadyText),
    'live readiness has no member emails or password hashes',
  );
  const liveAge = backupAgeStatus(liveGates.backup_proof_at || null);
  record(
    'T5',
    liveGates.backup_age_alert === liveAge.backup_age_alert,
    `live backup_age_hours=${liveGates.backup_age_hours} alert=${liveGates.backup_age_alert} expected_alert=${liveAge.backup_age_alert} proof=${liveGates.backup_proof_at || 'none'}`,
  );

  const liveHook = await fetch(`${liveBase}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': 't=1,v1=deadbeef' }, body: '{}' });
  const liveHookBody = await liveHook.json();
  record('T6', liveHook.status === 400 && liveHookBody.error === 'invalid_signature', `live webhook ${liveHook.status} ${liveHookBody.error || ''}`);

  const saltState = liveGates.member_salt;
  const saltBlocked = (liveGates.blocked_gates || []).includes('member_salt');
  record(
    'T7',
    (saltState === 'missing' || saltState === 'default') && saltBlocked && !/TRADEFLOW_MEMBER_SALT=/.test(liveReadyText) && noSecret(liveReadyText),
    `live member_salt=${saltState || 'none'} blocked=${saltBlocked}`,
  );

  const liveHealthz = await fetch(`${liveBase}/healthz`);
  const liveHealthzBody = await liveHealthz.json();
  const liveApiHealth = await fetch(`${liveBase}/api/health`);
  const liveApiHealthBody = await liveApiHealth.json();
  record(
    'T8',
    liveHealthz.status === 200 && liveApiHealth.status === 200 && Boolean(liveHealthzBody.commit) && liveHealthzBody.commit === liveApiHealthBody.commit,
    `healthz ${liveHealthz.status} api ${liveApiHealth.status} commit=${liveApiHealthBody.commit || '-'}`,
  );

  const liveIgnite = await fetch(`${liveBase}/api/captain/ignite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const liveBank = await fetch(`${liveBase}/api/member/bank`);
  const liveBonus = await fetch(`${liveBase}/api/admin/bonuses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"amount_tfc":"10k"}' });
  const account = fs.readFileSync(path.join(root, 'app/app/account.tsx'), 'utf8');
  record(
    'T9',
    liveIgnite.status === 401
      && liveBank.status === 401
      && liveBonus.status === 401
      && parseTfcAmount('10k') === 10000
      && parseTfcAmount('20k') === 20000
      && !account.includes('Digital passport')
      && !account.includes('Certificates')
      && liveApiHealth.status === 200,
    `ignite ${liveIgnite.status} bank ${liveBank.status} bonus ${liveBonus.status} health ${liveApiHealth.status}`,
  );
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
