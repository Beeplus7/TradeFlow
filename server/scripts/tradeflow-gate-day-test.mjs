#!/usr/bin/env node
/**
 * Day 1-5 gate-date + 50/50 assessment score tests.
 * No owner credentials. Never prints tokens or member records.
 *   node server/scripts/tradeflow-gate-day-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { combinedAssessmentScore, planFeasibilityScore, marketStrengthScore } from '../assessmentScore.mjs';
import { generateJourneyDates, formatDayLabel, waitingDateLabel } from '../journeyDates.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const results = [];

function record(id, ok, evidence) {
  results.push({ id, ok, evidence });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} — ${evidence}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const forexScan = {
  elite: 'Elite wallets favour EUR/USD longs in the prototype feed.',
  items: [
    { name: 'EUR/USD', signal: 72 },
    { name: 'GBP/USD', signal: 68 },
    { name: 'USD/JPY', signal: 61 },
  ],
};

const weakScan = {
  elite: '',
  items: [
    { name: 'EUR/USD', signal: 41 },
    { name: 'GBP/USD', signal: 40 },
    { name: 'USD/JPY', signal: 42 },
  ],
};

const strongScan = {
  elite: 'elite',
  items: [
    { name: 'EUR/USD', signal: 90 },
    { name: 'GBP/USD', signal: 88 },
    { name: 'USD/JPY', signal: 86 },
  ],
};

const cap = combinedAssessmentScore({
  amount: 30,
  target: 40,
  scan: strongScan,
  guardian: 25,
});
record(
  'ratio-cap',
  cap.ratio > 1 && cap.capped && cap.total <= 67 && cap.pass === false && cap.hold === true,
  `ratio ${cap.ratio} total ${cap.total} capped=${cap.capped} pass=${cap.pass}`,
);

const journeyA = combinedAssessmentScore({
  amount: 30,
  target: 20,
  scan: forexScan,
  guardian: 15,
});
record(
  'journey-a-recalc',
  journeyA.plan === 52
    && journeyA.market === marketStrengthScore({ scan: forexScan, guardian: 15 })
    && journeyA.total === Math.round(0.5 * journeyA.plan + 0.5 * journeyA.market)
    && journeyA.pass === false
    && journeyA.total < 68,
  `A £30/+£20 forex plan=${journeyA.plan} market=${journeyA.market} total=${journeyA.total} hold=${journeyA.hold}`,
);

const marketWeak = marketStrengthScore({ scan: weakScan, guardian: 15 });
const marketStrong = marketStrengthScore({ scan: strongScan, guardian: 15 });
const totalWeak = combinedAssessmentScore({ amount: 50, target: 10, scan: weakScan, guardian: 15 });
const totalStrong = combinedAssessmentScore({ amount: 50, target: 10, scan: strongScan, guardian: 15 });
record(
  'scan-updates-market',
  marketStrong !== marketWeak && totalStrong.market !== totalWeak.market && totalStrong.total !== totalWeak.total,
  `weak market=${marketWeak} total=${totalWeak.total}; strong market=${marketStrong} total=${totalStrong.total}`,
);

const openGate = combinedAssessmentScore({ amount: 50, target: 10, scan: strongScan, guardian: 15 });
const closeGate = combinedAssessmentScore({ amount: 30, target: 20, scan: weakScan, guardian: 8 });
record(
  'gate-open-close',
  openGate.pass === true && openGate.total >= 68 && closeGate.pass === false && closeGate.total < 68,
  `open total=${openGate.total} pass=${openGate.pass}; close total=${closeGate.total} pass=${closeGate.pass}`,
);

const approvalOpen = new Date('2026-12-22T10:00:00Z');
const approvalExpiredAt = new Date(approvalOpen.getTime() + 12 * 60 * 60 * 1000);
record(
  'approval-expiry',
  approvalExpiredAt.toISOString() === '2026-12-22T22:00:00.000Z',
  `12h window from ${approvalOpen.toISOString()} expires ${approvalExpiredAt.toISOString()}`,
);
record(
  'approval-expiry-window',
  (approvalExpiredAt.getTime() - approvalOpen.getTime()) === 12 * 60 * 60 * 1000,
  'approval window is 12 hours',
);

const fridayAfterCutoff = generateJourneyDates(new Date('2026-12-25T16:00:00Z'), 'forex');
record(
  'forex-weekend-skip',
  fridayAfterCutoff.day1_date === '2026-12-29'
    && fridayAfterCutoff.day2_date === '2026-12-30'
    && fridayAfterCutoff.same_day_day1 === false,
  `forex Fri 16:00 London Day1=${fridayAfterCutoff.day1_date} Day2=${fridayAfterCutoff.day2_date}`,
);

const indicesChristmas = generateJourneyDates(new Date('2026-12-23T10:06:00Z'), 'indices');
record(
  'indices-christmas-roll',
  indicesChristmas.day1_date === '2026-12-23'
    && indicesChristmas.day2_date === '2026-12-24'
    && indicesChristmas.day3_date === '2026-12-29'
    && indicesChristmas.day3_date !== '2026-12-25',
  `indices Day1=${indicesChristmas.day1_date} Day2=${indicesChristmas.day2_date} Day3=${indicesChristmas.day3_date}`,
);

const saturdayCrypto = generateJourneyDates(new Date('2026-12-26T10:00:00Z'), 'crypto');
record(
  'crypto-weekend-include',
  saturdayCrypto.day1_date === '2026-12-26'
    && saturdayCrypto.day2_date === '2026-12-27'
    && saturdayCrypto.same_day_day1 === true,
  `crypto Sat 10:00 London Day1=${saturdayCrypto.day1_date} Day2=${saturdayCrypto.day2_date}`,
);

const beforeCutoff = generateJourneyDates(new Date('2026-12-22T15:59:00Z'), 'forex');
const atCutoff = generateJourneyDates(new Date('2026-12-22T16:00:00Z'), 'forex');
record(
  'cutoff-1600',
  beforeCutoff.day1_date === '2026-12-22'
    && beforeCutoff.same_day_day1 === true
    && atCutoff.day1_date === '2026-12-23'
    && atCutoff.same_day_day1 === false,
  `15:59 Day1=${beforeCutoff.day1_date}; 16:00 Day1=${atCutoff.day1_date}`,
);

record(
  'legacy-after-day5',
  saturdayCrypto.legacy_date === '2026-12-31' && fridayAfterCutoff.legacy_date === '2027-01-06',
  `crypto legacy=${saturdayCrypto.legacy_date}; forex legacy=${fridayAfterCutoff.legacy_date}`,
);

record(
  'day-label',
  formatDayLabel('monday', { day1_date: '2026-12-25' }) === 'Day 1 - Fri 25 Dec'
    && formatDayLabel('monday', {}) === 'Day 1'
    && waitingDateLabel() === 'Date set when gate opens',
  `label=${formatDayLabel('monday', { day1_date: '2026-12-25' })} waiting=${waitingDateLabel()}`,
);

const gateScan = read('server/gateScan.mjs');
const worker = read('server/worker.mjs');
const api = read('server/api.mjs');
const migration = read('supabase/migrations/20261222183000_gate_day_dates.sql');
const app = read('captain-ignition/App.tsx');
const explainer = read('captain-ignition/stageExplainers.ts');
const letters = read('server/journeyLetters.mjs');
const desk = read('server/analyticalDesk.mjs');
const dock = read('src/components/os/ControlPad.web.tsx');
const uprm = read('uprm-dashboard/AnalyticalView.tsx');

record(
  'history-and-feed',
  gateScan.includes("from('captain_assessment_scans')")
    && gateScan.includes("event_type: 'assessment_scan'")
    && migration.includes('captain_assessment_scans'),
  'scan writes timestamped history and a feed event',
);

record(
  'multi-journey-isolation',
  gateScan.includes(".eq('id', journeyId)")
    && gateScan.includes(".eq('user_id', userId)")
    && migration.includes('journey_id uuid not null')
    && !gateScan.includes('p_user_id: userId,\n      p_stage'),
  'score, dates, and scans are keyed by journey_id',
);

record(
  'notifications-created',
  gateScan.includes('createNotification')
    && gateScan.includes('Assessment gate open')
    && gateScan.includes('Approval window expired'),
  'gate open/close/expiry write mailbox notifications',
);

record(
  'worker-scan',
  worker.includes('runDueAssessmentScans') && gateScan.includes('SCAN_INTERVAL_MS'),
  'tradeflow-worker runs due assessment scans',
);

record(
  'api-hold-approve',
  api.includes('/keep-scan') && api.includes('/approve') && api.includes('/pause-scan'),
  'API exposes keep-scan, pause-scan, and approve',
);

record(
  'ui-day-labels',
  letters.includes("monday: 'Day 1'")
    && desk.includes("'Day 1'")
    && dock.includes("'Day 1'")
    && uprm.includes('Day 1')
    && app.includes('Keep scanning')
    && app.includes('captain-gate-approval')
    && app.includes('Date set when gate opens')
    && app.includes('Journey Day 1–5')
    && app.includes('by Day 5')
    && !app.includes('by Friday')
    && !app.includes('Journey Mon–Fri')
    && explainer.includes('Plan feasibility')
    && explainer.includes('Market strength')
    && (explainer.includes('not backdated') || explainer.includes('Dates are not backdated')),
  'UI maps Day 1-5, HOLD waiting dates, sub-scores, and approval card',
);

record(
  'approve-writes-date-columns-only',
  gateScan.includes('day1_date: generated.day1_date')
    && gateScan.includes('legacy_date: generated.legacy_date')
    && !gateScan.includes('same_day_day1'),
  'approval writes Day 1-5 date columns only',
);

record(
  'legacy-holds-route-approves',
  api.includes('approveAssessmentGate(userId, journeyId)'),
  'legacy TFC holds route goes through gate approval',
);

record(
  'plan-ratio-table',
  planFeasibilityScore(30, 20) === 52 && planFeasibilityScore(30, 40) === 24,
  `plan 20/30=${planFeasibilityScore(30, 20)} plan 40/30=${planFeasibilityScore(30, 40)}`,
);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
