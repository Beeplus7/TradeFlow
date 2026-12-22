#!/usr/bin/env node
/**
 * Gap-close tests that do not need an owner session.
 * Default: local proof + unauthenticated live checks.
 * After deploy: node server/scripts/tradeflow-gap-close-test.mjs --live
 * Never prints tokens, passwords, or secret values.
 */
import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseTfcAmount } from '../adminCommand.mjs';
import { parseIgniteRequestBody } from '../igniteRequest.mjs';
import { framesAfterSignOut } from '../../src/lib/auth/memberSession.mjs';
import { classifyStripeSignature, stripeCreditIdempotencyKey, stripeDuplicateCredit } from '../tfcStripe.mjs';
import { staticMissKind } from '../staticFiles.mjs';
import { loadProductionGates } from '../productionGates.mjs';
import { stripeMode } from '../stripeReadiness.mjs';
import { issueMemberToken } from '../memberStore.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const liveBase = 'https://tradflow.online';
const localBase = 'http://127.0.0.1:4199';
const livePhase = process.argv.includes('--live');
const results = [];

function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}

function memoryStore(seed) {
  const data = new Map(Object.entries(seed || {}));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

async function readJson(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 180) }; }
  return { status: res.status, body, text, headers: res.headers };
}

function noSecret(text) {
  return !/sk_live|sk_test|whsec_|service_role|SUPABASE_SERVICE_ROLE|BEGIN [A-Z ]*PRIVATE KEY/.test(text);
}

async function startLocalApi() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradeflow-gap-'));
  const child = spawn(process.execPath, ['server/api.mjs'], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '4199', TRADEFLOW_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let leaked = false;
  let errText = '';
  const watch = (buf) => {
    const line = buf.toString();
    if (!noSecret(line)) leaked = true;
    else errText = (errText + line).slice(-400);
  };
  child.stdout.on('data', watch);
  child.stderr.on('data', watch);
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) {
      throw new Error(`local_api_exited_${child.exitCode} ${errText.replace(/\s+/g, ' ').slice(0, 180)}`);
    }
    try {
      const res = await fetch(`${localBase}/api/health`, { signal: AbortSignal.timeout(4000) });
      if (res.status === 200) return { child, leaked };
    } catch { /* booting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`local_api_did_not_boot ${errText.replace(/\s+/g, ' ').slice(0, 180)}`);
}

function chromeBin() {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  return candidates.find((item) => fs.existsSync(item)) || null;
}

async function measureBar(width) {
  const bin = chromeBin();
  if (!bin) return { ok: false, evidence: 'chrome_not_installed' };
  const file = path.join(root, 'server/scripts/fixtures/control-bar.html');
  const child = spawn(bin, [
    '--headless=new',
    '--disable-gpu',
    `--window-size=${width},900`,
    '--dump-dom',
    `file://${file}`,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (buf) => { out += buf.toString(); });
  const code = await new Promise((resolve) => child.on('close', resolve));
  const match = out.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (code !== 0 || !match) return { ok: false, evidence: `chrome_exit_${code}` };
  const data = JSON.parse(match[1]);
  const need = ['journey', 'tfc', 'fire', 'pause', 'kill', 'guardian'];
  const missing = need.filter((id) => !data.parts.includes(id));
  const ok = !data.overlap && data.count >= 13 && data.noticeAboveDock && missing.length === 0 && data.scrollbar === 'none';
  return { ok, evidence: `w=${width} overlap=${data.overlap} noticeAboveDock=${data.noticeAboveDock} scrollbar=${data.scrollbar} missing=${missing.join(',') || '-'}` };
}

function scanClientSecrets() {
  const roots = [
    path.join(root, 'app'),
    path.join(root, 'src'),
    path.join(root, 'captain-ignition'),
    path.join(root, 'admin-command-os'),
    path.join(root, 'public', 'artifacts'),
    path.join(root, 'dist'),
  ];
  const hits = [];
  const pattern = /sk_live|sk_test|whsec_|service_role|SUPABASE_SERVICE_ROLE/;
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs|cjs|html|tsx|ts|json)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        if (pattern.test(text)) hits.push(path.relative(root, full));
      }
    }
  }
  for (const dir of roots) walk(dir);
  return hits.slice(0, 8);
}

async function readWallets() {
  const { getServiceSupabase } = await import('../supabaseAdmin.mjs');
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, evidence: 'supabase_not_configured' };
  const want = {
    'inclusivecleaning00@gmail.com': null,
    'rls-b-1797665511346@tradflow.test': null,
  };
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) return { ok: false, evidence: 'user_list_failed' };
    const users = data?.users || [];
    for (const user of users) {
      const email = String(user.email || '').toLowerCase();
      if (Object.prototype.hasOwnProperty.call(want, email)) want[email] = user.id;
    }
    if (Object.values(want).every(Boolean) || users.length < 200) break;
  }
  const lines = [];
  let ok = true;
  for (const [email, id] of Object.entries(want)) {
    if (!id) {
      ok = false;
      lines.push(`${email}=missing`);
      continue;
    }
    const { data, error } = await sb.from('v_tfc_wallet').select('available_tfc').eq('user_id', id).maybeSingle();
    if (error) {
      ok = false;
      lines.push(`${email}=read_failed`);
      continue;
    }
    const available = Number(data?.available_tfc ?? 0);
    lines.push(`${email}=${available}`);
    if (email.startsWith('inclusive') && available !== 10400) ok = false;
    if (email.endsWith('@tradflow.test') && available !== 0) ok = false;
  }
  return { ok, evidence: lines.join(' ') };
}

const pad = fs.readFileSync(path.join(root, 'src/components/os/ControlPad.web.tsx'), 'utf8');
const account = fs.readFileSync(path.join(root, 'app/app/account.tsx'), 'utf8');
const captain = fs.readFileSync(path.join(root, 'captain-ignition/App.tsx'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'captain-ignition/memberBridge.ts'), 'utf8');
const adminUi = fs.readFileSync(path.join(root, 'admin-command-os/App.tsx'), 'utf8');

record('T4', [
  parseTfcAmount('500') === 500,
  parseTfcAmount('5000') === 5000,
  parseTfcAmount('10000') === 10000,
  parseTfcAmount('20000') === 20000,
  parseTfcAmount('10k') === 10000,
  parseTfcAmount('20k') === 20000,
  parseTfcAmount('1k') === 1000,
  !Number.isFinite(parseTfcAmount('')),
  !Number.isFinite(parseTfcAmount('nope')),
  !Number.isFinite(parseTfcAmount('-5')),
  !Number.isFinite(parseTfcAmount('0')),
  !Number.isFinite(parseTfcAmount('10kk')),
].every(Boolean) && adminUi.includes('Confirm credit') && adminUi.includes('type="text"'), 'parser 10k=10000 20k=20000 1k=1000; 0, negative, blank, text, and 10kk rejected; confirm step present');

record('T4b-ignite-body', parseIgniteRequestBody('{').ok === false && parseIgniteRequestBody('').ok === true && parseIgniteRequestBody('[]').ok === false, 'malformed JSON rejected; empty body allowed');

const parent = memoryStore({ tradeflow_member_token: 'parent-token' });
const frame = { store: memoryStore({ tradeflow_member_token: 'frame-token' }) };
const signedOut = framesAfterSignOut(parent, [frame]);
record(
  'T9',
  signedOut.parentToken == null && signedOut.frameTokens[0] == null && signedOut.messages[0].type === 'tradflow_member_signout' && bridge.includes('tradflow_member_signout'),
  'harness cleared parent and frame token; Captain listener has the sign-out message',
);

record(
  'T5-source',
  account.includes('Profile') && account.includes('Account / bank details') && account.includes('System settings') && account.includes('Sign out') && !account.includes('Digital passport') && !account.includes('Certificates') && account.includes('Display name is required.') && account.includes('Sort code needs 6 digits.'),
  'account source has the four sections, rejects empty name and bad bank, and has no passport or certificates',
);

record(
  'T6-source',
  (pad.match(/testID="control-dock"/g) || []).length === 1
    && pad.includes("journey?.paused ? 'Paused' : 'Live'")
    && pad.includes('scrollbar-width:none')
    && pad.includes('Engage Kill-Switch?')
    && pad.includes('disabled={busy}')
    && pad.includes('control-tfc')
    && pad.includes('control-fire')
    && pad.includes('control-pause')
    && pad.includes('control-kill')
    && !pad.includes('held ·'),
  'one dock, Paused label, hidden scrollbar, Kill-Switch and Pause confirm, disabled while busy',
);

record(
  'FIRE-source',
  captain.includes('data-testid="captain-fire-notice"')
    && captain.includes('member session was not received')
    && captain.includes('pb-36')
    && !captain.includes('Bot fired')
    && bridge.includes('waitForMemberToken'),
  'FIRE error is under the button, page clears the dock, old bot-fired copy is not in the Captain screen',
);

record('T8-unit', classifyStripeSignature('{}', 't=1,v1=deadbeef', 'whsec_unit') === 'invalid_signature' && stripeCreditIdempotencyKey('evt_1') === 'stripe:evt_1' && stripeDuplicateCredit({ id: 'row' }) === true && stripeDuplicateCredit(null) === false, 'bad signature rejected; duplicate event id short-circuits');

record('static-404', staticMissKind('/assets/missing.js') === 'asset-404' && staticMissKind('/privacy') === 'spa', 'missing JS 404s; privacy route stays on the SPA shell');

const mode = stripeMode();
record('stripe-mode', mode === 'test', `stripe secret mode is ${mode}. Checkout session creation is not called because it would write a purchase row.`);

const savedBackup = process.env.TRADEFLOW_GATE_BACKUP;
const savedProof = process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT;
const savedProofFile = process.env.TRADEFLOW_BACKUP_PROOF_FILE;
process.env.TRADEFLOW_BACKUP_PROOF_FILE = path.join(os.tmpdir(), 'tradeflow-missing-proof.json');
process.env.TRADEFLOW_GATE_BACKUP = 'PASS';
process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT = '2020-01-01T00:00:00Z';
const stale = await loadProductionGates(null);
process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT = new Date().toISOString();
const fresh = await loadProductionGates(null);
if (savedBackup == null) delete process.env.TRADEFLOW_GATE_BACKUP;
else process.env.TRADEFLOW_GATE_BACKUP = savedBackup;
if (savedProof == null) delete process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT;
else process.env.TRADEFLOW_GATE_BACKUP_PROOF_AT = savedProof;
if (savedProofFile == null) delete process.env.TRADEFLOW_BACKUP_PROOF_FILE;
else process.env.TRADEFLOW_BACKUP_PROOF_FILE = savedProofFile;
record('backup-age', stale.backup_age_alert === true && fresh.backup_age_alert === false, `stale alert=${stale.backup_age_alert} fresh alert=${fresh.backup_age_alert}`);

let api;
try {
  api = await startLocalApi();
  const token = issueMemberToken('gap-check@tradflow.test');
  const igniteUnauth = await readJson(`${localBase}/api/captain/ignite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const igniteBad = await readJson(`${localBase}/api/captain/ignite`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer not-a-token' }, body: '{}' });
  const igniteMalformed = await readJson(`${localBase}/api/captain/ignite`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{' });
  const bank = await readJson(`${localBase}/api/member/bank`);
  const profile = await readJson(`${localBase}/api/member/profile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"display_name":""}' });
  const settings = await readJson(`${localBase}/api/member/settings`);
  const bonus = await readJson(`${localBase}/api/admin/bonuses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":"x@y.z","amount_tfc":"10k"}' });
  const bonusRole = await readJson(`${localBase}/api/admin/bonuses`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{"email":"x@y.z","amount_tfc":"0","reason":"gap"}' });
  const health = await readJson(`${localBase}/api/health`);
  const webhook = await readJson(`${localBase}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': 't=1,v1=deadbeef' }, body: '{}' });
  const missing = await readJson(`${localBase}/api/no-such-route`);
  record('T1', igniteUnauth.status === 401 && igniteBad.status === 401 && igniteMalformed.status === 400 && noSecret(igniteUnauth.text), `unauth ${igniteUnauth.status} bad-token ${igniteBad.status} malformed ${igniteMalformed.status} ${igniteMalformed.body.error || ''}`);
  record('T2', bank.status === 401 && profile.status === 401 && settings.status === 401 && noSecret(bank.text + profile.text + settings.text), `bank ${bank.status} profile ${profile.status} settings ${settings.status}`);
  record('T3', bonus.status === 401 && bonusRole.status === 403, `unauth ${bonus.status} non-admin ${bonusRole.status}`);
  record('T7', health.status === 200 && health.body.version && health.body.timestamp && Object.prototype.hasOwnProperty.call(health.body, 'supabase') && noSecret(health.text), `version=${health.body.version} commit=${health.body.commit || '-'} supabase=${health.body.supabase}`);
  record('T8', webhook.status === 400 && webhook.body.error === 'invalid_signature', `webhook ${webhook.status} ${webhook.body.error || ''}`);
  record('error-page', missing.status === 404 && missing.body.error === 'not_found' && !/at |\.mjs:/.test(missing.text), `unknown route ${missing.status}`);
  record('api-log-clean', api.leaked === false, api.leaked ? 'local api log contained a secret' : 'local api log had no secret material');
} catch (err) {
  record('local-api', false, err instanceof Error ? err.message : 'local_api_failed');
} finally {
  api?.child.kill();
}

const widths = [390, 768, 1280];
for (const width of widths) {
  const measured = await measureBar(width);
  record(`T6-${width}`, measured.ok, measured.evidence);
}

const leaks = scanClientSecrets();
record('T10', leaks.length === 0, leaks.length ? `secret-like strings in ${leaks.join(', ')}` : 'no service-role or stripe secret strings in client trees');

try {
  const ignite = await readJson(`${liveBase}/api/captain/ignite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const bank = await readJson(`${liveBase}/api/member/bank`);
  const bonus = await readJson(`${liveBase}/api/admin/bonuses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"amount_tfc":"10k"}' });
  const health = await readJson(`${liveBase}/api/health`);
  const home = await readJson(`${liveBase}/`);
  record('live-unauth', ignite.status === 401 && bank.status === 401 && bonus.status === 401 && health.status === 200 && home.status === 200 && noSecret(ignite.text + bank.text + bonus.text + health.text), `ignite ${ignite.status} bank ${bank.status} bonus ${bonus.status} health ${health.status} home ${home.status}`);
} catch (err) {
  record('live-unauth', false, err instanceof Error ? err.message : 'live_fetch_failed');
}

const wallets = await readWallets();
record('wallet-readonly', wallets.ok, wallets.evidence);

if (livePhase) {
  const health = await readJson(`${liveBase}/api/health`);
  const headers = await fetch(`${liveBase}/`);
  const headerDump = ['strict-transport-security', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'content-security-policy']
    .map((name) => `${name}=${headers.headers.get(name) || 'MISSING'}`)
    .join(' ');
  const asset = await fetch(`${liveBase}/this-file-should-404.js`);
  const privacy = await fetch(`${liveBase}/privacy`);
  const terms = await fetch(`${liveBase}/terms`);
  record('live-health-fields', health.status === 200 && Boolean(health.body.version) && Boolean(health.body.timestamp) && noSecret(health.text), `version=${health.body.version || '-'} commit=${health.body.commit || '-'}`);
  record('live-headers', headerDump.includes('nosniff') && /SAMEORIGIN|self/.test(headerDump) && headerDump.includes('strict-origin'), headerDump);
  record('live-asset-404', asset.status === 404 && !(await asset.text()).includes('at '), `missing js ${asset.status}`);
  const privacyText = await privacy.text();
  const termsText = await terms.text();
  record('live-privacy-terms', privacy.status === 200 && terms.status === 200, `privacy ${privacy.status} terms ${terms.status} shell=${privacyText.includes('<html')}`);
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
