#!/usr/bin/env node
/**
 * Captain stage explainer + stage/amount/target sync tests T1-T6.
 * No owner credentials. Never prints tokens or member records.
 *   node server/scripts/tradeflow-captain-explainer-test.mjs
 *   node server/scripts/tradeflow-captain-explainer-test.mjs --live
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const livePhase = process.argv.includes('--live');
const liveBase = 'https://tradflow.online';
const results = [];
const evidenceDir = path.join(root, 'docs/evidence/captain-explainer-2026-12-22');

function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

async function loadCaptainModules() {
  const require = createRequire(path.join(root, 'captain-ignition/package.json'));
  const esbuild = require('esbuild');
  const outfile = path.join(root, 'docs/evidence/captain-explainer-2026-12-22/captain-logic.mjs');
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `
        export { journeyToUiStep, journeyToAnswers } from './journeyUi.ts';
        export { stageLabel, dockMoneyLabels, assessmentGate, dailyCapGbp, ASSESSMENT_GATE } from './stageModel.ts';
        export { buildStageExplainer, buildGuardianExplainer, explainerPlainText, EXPLAINER_STAGES } from './stageExplainers.ts';
      `,
      resolveDir: path.join(root, 'captain-ignition'),
      sourcefile: 'captain-explainer-entry.ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
  });
  return import(pathToFileURL(outfile).href + `?t=${Date.now()}`);
}

const journeyA = {
  id: 'journey-a-fixture',
  status: 'paused',
  market: 'crypto',
  amount_gbp: 10,
  target_return_gbp: 20,
  guardian_threshold: 15,
  assessment_score: 31,
  current_stage: 'market_scan',
  scan_result: { items: [{ name: 'BTC' }, { name: 'ETH' }, { name: 'SOL' }] },
  answers: { market: 'crypto', amount: 10, target: 20, guardian: 15 },
};

const app = read('captain-ignition/App.tsx');
const journeyUi = read('captain-ignition/journeyUi.ts');
const dock = read('src/components/os/ControlPad.web.tsx');
const uprm = read('uprm-dashboard/AnalyticalView.tsx');
const desk = read('server/analyticalDesk.mjs');
const explainerUi = read('captain-ignition/StageExplainer.tsx');

const explainerAt = app.indexOf('<StageExplainer');
const resumeAt = app.indexOf('data-testid="captain-resume"');
const scanContinueAt = app.indexOf('captain-scan-continue');
const scanResultAt = app.indexOf('data-testid="captain-scan-result"');
const gateHoldAt = app.indexOf('data-testid="captain-gate-hold"');

record(
  'T1-source',
  explainerAt > 0
    && resumeAt > explainerAt
    && scanContinueAt > explainerAt
    && scanResultAt > explainerAt
    && journeyUi.includes("if (stage === 'market_scan')")
    && journeyUi.includes("return 'scan'")
    && app.includes('stageLabel(currentStage)'),
  'Resume UI keeps StageExplainer before Continue, scan result, and Market Scan label from current_stage',
);

record(
  'T2-source',
  app.includes('step !== "idle"')
    && app.includes('<StageExplainer copy={stageCopy}')
    && app.includes('step === "guardian" ? <StageExplainer copy={guardianCopy}')
    && app.includes('setCurrentStage("assessment")')
    && app.includes('setCurrentStage("market_scan")'),
  'Every active Captain step renders a stage explainer before later questions',
);

record(
  'T3-source',
  explainerUi.includes('captain-stage-recap')
    && explainerUi.includes('Why this stage?')
    && explainerUi.includes('captain-why-stage')
    && app.includes('j.status === "paused"')
    && app.includes('setExplainerRepeat'),
  'Repeat/resume keeps a one-line recap and Why this stage? expandable',
);

record(
  'T4-source',
  gateHoldAt > 0
    && app.includes('Advance blocked')
    && app.includes('ASSESSMENT_GATE')
    && app.includes('gate.pass')
    && !app.includes('score >= 50'),
  'Assessment Advance stays blocked under the 68% gate with a hold reason',
);

record(
  'T5-source',
  dock.includes('amount_gbp')
    && dock.includes('target_return_gbp')
    && dock.includes('amount £')
    && dock.includes('target +£')
    && uprm.includes('Number(j.amount_gbp ?? 0)')
    && uprm.includes('Number(j.target_return_gbp ?? 0)')
    && !uprm.includes('Number(j.amount_gbp) || 50')
    && desk.includes('amount_gbp: amount')
    && desk.includes('target_return_gbp: target')
    && app.includes('captain-amount-target')
    && !app.includes('amount: 50')
    && !journeyUi.includes('?? 50')
    && !journeyUi.includes('?? 20'),
  'Dock, UPRM, and Captain read amount/target from journey state with no £50/£20 defaults',
);

const mods = await loadCaptainModules();
const step = mods.journeyToUiStep(journeyA);
const answers = mods.journeyToAnswers(journeyA);
const scanCopy = mods.buildStageExplainer({
  stage: 'market_scan',
  amount: answers.amount,
  target: answers.target,
  guardian: answers.guardian,
  score: answers.score,
  market: answers.market,
});
const assessHold = mods.buildStageExplainer({
  stage: 'assessment',
  amount: answers.amount,
  target: answers.target,
  guardian: answers.guardian,
  score: 31,
  market: answers.market,
});
const assessPass = mods.buildStageExplainer({
  stage: 'assessment',
  amount: 10,
  target: 2,
  guardian: 15,
  score: 82,
});
const simCopy = mods.buildStageExplainer({
  stage: 'simulation',
  amount: 10,
  target: 20,
  guardian: 15,
  score: 31,
});
const labels = mods.dockMoneyLabels(answers.amount, answers.target);
const gate = mods.assessmentGate(31);

record(
  'T1',
  step === 'scan'
    && mods.stageLabel(journeyA.current_stage) === 'Market Scan'
    && answers.amount === 10
    && answers.target === 20
    && scanCopy.title.includes('Market Scan')
    && scanCopy.next.toLowerCase().includes('continue'),
  `Journey A resume step=${step} stage=${mods.stageLabel(journeyA.current_stage)} amount=${answers.amount} target=${answers.target}`,
);

const stageCopies = mods.EXPLAINER_STAGES.map((stage) =>
  mods.buildStageExplainer({
    stage,
    amount: 10,
    target: 20,
    guardian: 15,
    score: stage === 'assessment' ? 31 : 82,
  }),
);
record(
  'T2',
  stageCopies.every((copy, i) => copy.title.startsWith(`Stage ${i + 1} of 11:`) && copy.does && copy.why && copy.gate && copy.next)
    && mods.buildGuardianExplainer({ stage: 'market_scan', amount: 10, target: 20, guardian: 15, score: 31 }).title === 'Guardian thresholds',
  `explainers written for ${stageCopies.length} stages plus Guardian`,
);

record(
  'T3',
  Boolean(scanCopy.recap) && scanCopy.recap.includes('Market Scan') && explainerUi.includes('repeat ?'),
  `repeat recap="${scanCopy.recap}"`,
);

record(
  'T4',
  gate.pass === false
    && gate.hold === true
    && /hold/i.test(assessHold.gate)
    && /hold/i.test(assessHold.next)
    && assessHold.hold === true
    && assessPass.hold === false
    && mods.dailyCapGbp(10) === 1.4
    && simCopy.does.includes('£1.40'),
  `gate 31% hold=${gate.hold} reason="${gate.reason}" dailyCap=${mods.dailyCapGbp(10)}`,
);

record(
  'T5',
  labels.amountLabel === '£10.00'
    && labels.targetLabel === '+£20.00'
    && answers.amount === 10
    && answers.target === 20,
  `dock labels ${labels.amountLabel} / ${labels.targetLabel} match Journey A`,
);

const allCopy = [
  ...stageCopies.map((c) => mods.explainerPlainText(c) + ' ' + c.recap),
  mods.explainerPlainText(mods.buildGuardianExplainer({ stage: 'assessment', amount: 10, target: 20, guardian: 15, score: 31 })),
  mods.explainerPlainText(assessPass),
].join('\n');
const banned = allCopy.match(/\b(guaranteed returns?|you will win|sure win|risk[- ]free profit|cannot lose)\b/gi) || [];
record(
  'T6',
  banned.length === 0
    && !/\bguaranteed\b/i.test(allCopy)
    && /possibility|paper|not a promise|range/i.test(allCopy),
  banned.length ? `banned language: ${banned.join(', ')}` : 'explainers use paper/possibility language only',
);

fs.mkdirSync(evidenceDir, { recursive: true });
const marketText = [
  scanCopy.title,
  scanCopy.does,
  scanCopy.why,
  scanCopy.gate,
  scanCopy.next,
  `Journey A amount £${answers.amount} target +£${answers.target} score ${answers.score}%`,
].join('\n');
const assessText = [
  assessHold.title,
  assessHold.does,
  assessHold.why,
  assessHold.gate,
  assessHold.next,
].join('\n');
fs.writeFileSync(path.join(evidenceDir, 'market-scan-explainer.txt'), marketText + '\n');
fs.writeFileSync(path.join(evidenceDir, 'assessment-explainer.txt'), assessText + '\n');

function page(title, copy, extra) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>
  body{margin:0;background:#071428;color:#f4efe2;font:16px/1.45 Georgia,serif}
  main{max-width:720px;margin:32px auto;padding:24px;border:1px solid #c9a227;border-radius:24px;background:#0b1d38}
  .kicker{letter-spacing:.16em;font:700 11px/1 sans-serif;color:#e0c36a}
  h1{font:700 22px/1.2 sans-serif;margin:8px 0 16px}
  p{margin:0 0 12px;color:#d7d0c2}
  strong{color:#f4efe2}
  .meta{margin-top:18px;font:600 13px/1.4 sans-serif;color:#e0c36a}
</style></head>
<body><main>
  <div class="kicker">STAGE EXPLAINER</div>
  <h1>${copy.title}</h1>
  <p><strong>What this stage does. </strong>${copy.does}</p>
  <p><strong>Why it matters. </strong>${copy.why}</p>
  <p><strong>Gate. </strong>${copy.gate}</p>
  <p><strong>Next. </strong>${copy.next}</p>
  <div class="meta">${extra}</div>
</main></body></html>`;
}
fs.writeFileSync(path.join(evidenceDir, 'market-scan-explainer.html'), page('Market Scan explainer', scanCopy, 'Journey A · £10.00 · target +£20.00 · Market Scan'));
fs.writeFileSync(path.join(evidenceDir, 'assessment-explainer.html'), page('Assessment explainer', assessHold, 'Journey A · score 31% · gate 68% · HOLD'));

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (fs.existsSync(chrome)) {
  for (const name of ['market-scan-explainer', 'assessment-explainer']) {
    const html = path.join(evidenceDir, `${name}.html`);
    const png = path.join(evidenceDir, `${name}.png`);
    spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--screenshot=${png}`, '--window-size=900,900', `file://${html}`], { stdio: 'ignore', timeout: 15000 });
  }
}

if (livePhase) {
  const health = await fetch(`${liveBase}/api/health`).then((r) => r.json()).catch(() => ({}));
  const captainHtml = await fetch(`${liveBase}/artifacts/tradeflow-captain-ignition/`).then((r) => r.text());
  const asset = captainHtml.match(/assets\/index(?:-[^"]+)?\.js/)?.[0];
  let bundle = '';
  if (asset) bundle = await fetch(`${liveBase}/artifacts/tradeflow-captain-ignition/${asset}`).then((r) => r.text());
  record(
    'T1-live',
    bundle.includes('STAGE EXPLAINER') && bundle.includes('of 11:') && bundle.includes('Market Scan') && bundle.includes('captain-scan-continue'),
    `live commit=${health.commit || '-'} captain bundle has Market Scan explainer and Continue test id`,
  );
  record(
    'T2-live',
    bundle.includes('of 11:')
      && bundle.includes('Ignition')
      && bundle.includes('Assessment')
      && bundle.includes('Guardian thresholds')
      && bundle.includes('Why this stage?'),
    'live Captain bundle contains ignition, assessment, Guardian, and Why this stage copy',
  );
  record(
    'T4-live',
    bundle.includes('Advance blocked') && bundle.includes('68'),
    'live Captain bundle blocks Advance under the 68% gate',
  );
  record(
    'T5-live',
    bundle.includes('captain-amount-target') && bundle.includes('amount £'),
    'live Captain bundle exposes amount/target labels from journey state',
  );
  record(
    'T6-live',
    bundle.length > 1000
      && bundle.includes('Trading without a scan is guessing')
      && bundle.includes('paper feasibility mark')
      && !/you will win|sure win|guaranteed profit/i.test(bundle),
    'live Captain explainer copy stays on paper/possibility language',
  );
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length === 0 ? 0 : 1);
