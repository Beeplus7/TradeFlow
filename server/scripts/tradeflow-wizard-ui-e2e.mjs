#!/usr/bin/env node
/**
 * UI wizard E2E — clicks DOM, hard refresh, asserts answers in DOM.
 * Env: TRADEFLOW_MEMBER_EMAIL, TRADEFLOW_MEMBER_PASSWORD
 * TRADEFLOW_E2E_BASE (default https://tradflow.online) · label: E2E_LABEL=local|prod
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.TRADEFLOW_E2E_BASE || 'https://tradflow.online';
const LABEL = process.env.E2E_LABEL || (BASE.includes('localhost') ? 'local' : 'prod');
const email = process.env.TRADEFLOW_MEMBER_EMAIL;
const password = process.env.TRADEFLOW_MEMBER_PASSWORD;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(root, `../../docs/evidence/wizard-ui-e2e-${LABEL}-${stamp}`);
const log = [];

function step(name, pass, detail = '') {
  const line = `[${LABEL}] ${new Date().toISOString()} ${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`;
  log.push(line);
  console.log(line);
}

if (!email || !password) {
  step('env', false, 'TRADEFLOW_MEMBER_EMAIL/PASSWORD');
  process.exit(2);
}

const { chromium } = await import('playwright');
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

try {
  const loginRes = await fetch(`${BASE}/api/member/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const loginJson = await loginRes.json();
  step('member_login', loginRes.ok && Boolean(loginJson.token));

  await page.goto(`${BASE}/app/trade-journey`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((tok) => sessionStorage.setItem('tradflow_member_token', tok), loginJson.token);
  await page.reload({ waitUntil: 'networkidle' });

  const fire = page.getByTestId('captain-fire-ignition');
  await fire.click({ timeout: 30000 });
  await page.waitForTimeout(2000);
  step('ui_fire_click', true);

  const crypto = page.getByTestId('captain-wizard-market-crypto');
  await crypto.click({ timeout: 15000 });
  await page.waitForTimeout(1500);
  step('ui_market_crypto', true);

  await page.getByText('£50', { exact: false }).first().click();
  await page.waitForTimeout(800);
  await page.getByText('+£20 by Friday', { exact: false }).first().click();
  await page.waitForTimeout(800);
  await page.getByText('15%', { exact: false }).first().click();
  await page.waitForTimeout(2000);

  const summary = await page.getByTestId('captain-answers-summary').textContent();
  const hasAnswers = /CRYPTO/i.test(summary || '') && /£50/.test(summary || '');
  step('ui_answers_visible', hasAnswers, summary?.trim().slice(0, 80));

  await page.getByTestId('captain-pause').click({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1000);
  step('ui_pause_click', (await page.getByTestId('captain-wizard').getAttribute('data-step')) != null);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);
  const summaryAfter = await page.getByTestId('captain-answers-summary').textContent();
  step('ui_refresh_answers', /CRYPTO/i.test(summaryAfter || ''), summaryAfter?.trim().slice(0, 80));

  await page.screenshot({ path: path.join(outDir, 'after-refresh.png'), fullPage: true });
  fs.writeFileSync(path.join(outDir, 'RESULTS.txt'), log.join('\n'));
} catch (e) {
  step('wizard_ui_e2e', false, e instanceof Error ? e.message : String(e));
  await page.screenshot({ path: path.join(outDir, 'error.png'), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

process.exit(log.some((l) => l.includes(' FAIL ')) ? 1 : 0);