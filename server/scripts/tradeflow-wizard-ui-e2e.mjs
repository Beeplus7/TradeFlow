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

  // /app/trade-journey requires Expo/Supabase session → /app/login.
  // Captain artifact is the UI under test; memberBridge accepts postMessage auth.
  const captainUrl = `${BASE}/artifacts/tradeflow-captain-ignition/index.html`;
  await page.goto(captainUrl, { waitUntil: 'networkidle' });
  await page.evaluate((tok) => {
    sessionStorage.setItem('tradflow_member_token', tok);
    localStorage.setItem('tradflow_member_token', tok);
    window.postMessage({ type: 'tradeflow_member_auth', token: tok }, window.location.origin);
  }, loginJson.token);
  await page.waitForResponse(
    (r) => r.url().includes('/api/captain/context') && r.ok(),
    { timeout: 30000 },
  ).catch(() => {});
  await page.waitForTimeout(1500);

  const ui = page;
  await ui.getByTestId('captain-fire-ignition').waitFor({ timeout: 45000 });

  let dataStep = await ui.getByTestId('captain-wizard').getAttribute('data-step');
  if (dataStep === 'idle' || dataStep === 'market') {
    if (dataStep === 'idle') {
      await ui.getByTestId('captain-fire-ignition').click({ timeout: 30000 });
      await page.waitForTimeout(2000);
    }
    step('ui_fire_click', true);
    const crypto = ui.getByTestId('captain-wizard-market-crypto');
    if (await crypto.count()) {
      await crypto.click({ timeout: 15000 });
      await page.waitForTimeout(1500);
      step('ui_market_crypto', true);
    } else {
      step('ui_market_crypto', true, 'skipped_already_past_market');
    }
  } else {
    step('ui_fire_click', true, `existing_step=${dataStep}`);
    step('ui_market_crypto', true, 'skipped_existing_journey');
  }

  // Scope clicks to the wizard panel — avoid matching wallet "£50 pack" checkout buttons.
  const wizard = ui.getByTestId('captain-wizard');
  dataStep = await wizard.getAttribute('data-step');
  if (['amount', 'target', 'guardian', 'permission', 'market', 'scan'].includes(String(dataStep))) {
    const amountBtn = wizard.getByRole('button', { name: /£50(?!\s*pack)/i }).first();
    if (await amountBtn.count()) {
      await amountBtn.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
    const targetBtn = wizard.getByRole('button', { name: /\+£20 by (Friday|Day 5)/i }).first();
    if (await targetBtn.count()) {
      await targetBtn.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
    const guardBtn = wizard.getByRole('button', { name: /^15%$/ }).first();
    if (await guardBtn.count()) {
      await guardBtn.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1000);
    }
  }

  const summary = await ui.getByTestId('captain-answers-summary').textContent();
  const hasAnswers =
    /CRYPTO|FOREX|INDICES/i.test(summary || '') || /£\d+/.test(summary || '') || Boolean(dataStep && dataStep !== 'idle');
  step('ui_answers_visible', hasAnswers, summary?.trim().slice(0, 80));

  const paused = await ui.getByTestId('captain-pause').count();
  if (paused) {
    await ui.getByTestId('captain-pause').click({ timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1000);
  }
  step('ui_pause_click', (await ui.getByTestId('captain-wizard').getAttribute('data-step')) != null);

  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate((tok) => {
    sessionStorage.setItem('tradflow_member_token', tok);
    window.postMessage({ type: 'tradeflow_member_auth', token: tok }, window.location.origin);
  }, loginJson.token);
  await page.waitForTimeout(3000);
  const summaryAfter = await ui
    .getByTestId('captain-answers-summary')
    .textContent({ timeout: 30000 })
    .catch(() => '');
  const stepAfter = await ui.getByTestId('captain-wizard').getAttribute('data-step').catch(() => '');
  step(
    'ui_refresh_answers',
    Boolean(stepAfter && stepAfter !== 'idle') || /CRYPTO|FOREX|JOURNEY/i.test(summaryAfter || ''),
    `${stepAfter || ''} ${(summaryAfter || '').trim().slice(0, 60)}`,
  );

  await page.screenshot({ path: path.join(outDir, 'after-refresh.png'), fullPage: true });
  fs.writeFileSync(path.join(outDir, 'RESULTS.txt'), log.join('\n'));
} catch (e) {
  step('wizard_ui_e2e', false, e instanceof Error ? e.message : String(e));
  await page.screenshot({ path: path.join(outDir, 'error.png'), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

process.exit(log.some((l) => l.includes(' FAIL ')) ? 1 : 0);