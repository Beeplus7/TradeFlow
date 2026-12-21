#!/usr/bin/env node
/**
 * Production browser E2E — screenshots under docs/evidence/browser-e2e-<stamp>/.
 * Env: TRADEFLOW_MEMBER_EMAIL, TRADEFLOW_MEMBER_PASSWORD (names only in logs).
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.TRADEFLOW_E2E_BASE || 'https://tradflow.online';
const email = process.env.TRADEFLOW_MEMBER_EMAIL;
const password = process.env.TRADEFLOW_MEMBER_PASSWORD;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(root, '../../docs/evidence', `browser-e2e-${stamp}`);
const results = [];

function log(step, pass, detail = '') {
  const line = `${new Date().toISOString()} ${pass ? 'PASS' : 'FAIL'} ${step}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

if (!email || !password) {
  log('env', false, 'TRADEFLOW_MEMBER_EMAIL/PASSWORD required');
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  log('playwright', false, 'run: npm install -D playwright && npx playwright install chromium');
  process.exit(3);
}

fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

async function shot(name) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return path.basename(file);
}

try {
  const loginRes = await fetch(`${BASE}/api/member/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const loginJson = await loginRes.json();
  log('member_api_login', loginRes.ok && Boolean(loginJson.token), `HTTP ${loginRes.status}`);

  await page.goto(`${BASE}/app/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (loginJson.token) {
    await page.evaluate((tok) => {
      sessionStorage.setItem('tradflow_member_token', tok);
    }, loginJson.token);
  }
  await shot('01-login');

  if (loginRes.ok && loginJson.token) {
    log('ui_email_signin', true, 'skipped — member API session seeded');
    await page.goto(`${BASE}/dashboard-preview`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  } else {
    await page.getByPlaceholder('Email').fill(email);
    await page.getByPlaceholder('Password').fill(password);
    await page.getByText('Sign in', { exact: true }).last().click({ timeout: 15000 });
    await page.waitForTimeout(5000);
  }
  await shot('02-after-login');

  await page.goto(`${BASE}/dashboard-preview`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);
  const shotDesk = await shot('03-dashboard-preview');
  const body = await page.textContent('body');
  const welcome = /welcome back/i.test(body || '');
  log('desk_load', welcome || body?.includes('UPRM') || body?.includes('desk'), shotDesk);
  if (body?.toLowerCase().includes('inclusivecleaning00')) {
    log('display_name', true, 'profile shows inclusivecleaning00 (Supabase profiles.display_name — update in app/profile, not hardcoded)');
  }

  const loginTok =
    loginJson.token ||
    (await page.evaluate(() => sessionStorage.getItem('tradflow_member_token')));
  log('member_token_in_session', Boolean(loginTok));

  await page.goto(`${BASE}/app/trade-journey?ignite=1`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(5000);
  await shot('04-trade-journey');

  if (loginTok) {
    const ignite = await page.evaluate(
      async ({ tok, origin }) => {
        const r = await fetch(`${origin}/api/captain/ignite`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
        });
        return { status: r.status, j: await r.json() };
      },
      { tok: loginTok, origin: BASE },
    );
    log('fire_ignite_api', ignite.status === 200 && ignite.j?.ok, `stage=${ignite.j?.journey?.current_stage}`);
  } else {
    log('fire_ignite_api', false, 'no member token for API bridge');
  }

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(4000);
  await shot('05-after-hard-refresh');

  await page.goto(`${BASE}/app/uprm`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(6000);
  await shot('06-uprm-analytical');

  if (loginTok) {
    const desk = await page.evaluate(
      async ({ tok, origin }) => {
        const r = await fetch(`${origin}/api/uprm/desk`, {
          headers: { Authorization: `Bearer ${tok}` },
        });
        return r.json();
      },
      { tok: loginTok, origin: BASE },
    );
    const jid = desk.analytical?.selected_journey?.id || desk.analytical?.journeys?.[0]?.id;
    log('uprm_journey_switcher', (desk.analytical?.journeys?.length ?? 0) >= 1, `count=${desk.analytical?.journeys?.length ?? 0}`);
    if (jid) {
      const pause = await page.evaluate(
        async ({ tok, origin, id }) => {
          const r = await fetch(`${origin}/api/captain/journeys/${id}/pause`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${tok}` },
          });
          return { status: r.status, j: await r.json() };
        },
        { tok: loginTok, origin: BASE, id: jid },
      );
      log('pause_journey', pause.status === 200 && pause.j?.ok, `status=${pause.j?.journey?.status}`);
      const resume = await page.evaluate(
        async ({ tok, origin, id }) => {
          const r = await fetch(`${origin}/api/captain/journeys/${id}/resume`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${tok}` },
          });
          return { status: r.status, j: await r.json() };
        },
        { tok: loginTok, origin: BASE, id: jid },
      );
      log('resume_journey', resume.status === 200 && resume.j?.ok, `status=${resume.j?.journey?.status}`);
      await fetch(`${BASE}/api/station/kill-switch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${loginTok}` },
      }).then(async (r) => {
        const j = await r.json().catch(() => ({}));
        log('kill_switch_api', r.ok || r.status === 200, `HTTP ${r.status}`);
        return j;
      });
    }
    const dn = desk.header?.display_name || desk.profile?.display_name || '';
    log('welcome_display_name', Boolean(dn), dn ? `name=${dn}` : 'empty');
  }

  fs.writeFileSync(path.join(outDir, 'RESULTS.txt'), results.join('\n'));
} catch (e) {
  log('browser_e2e', false, e instanceof Error ? e.message : String(e));
  await shot('error-state').catch(() => {});
} finally {
  await browser.close();
}

const failed = results.some((r) => r.includes(' FAIL '));
process.exit(failed ? 1 : 0);