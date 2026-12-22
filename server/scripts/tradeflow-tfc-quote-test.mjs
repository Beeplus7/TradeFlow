#!/usr/bin/env node
/** Quote maths unit checks — no network. */
import { quoteJourneyFee } from '../tfcModel.mjs';

const cases = [
  { name: '£50 Starter', amount: 50, tier: 'starter', fee: 500, required: 1000 },
  { name: '£100 Pro', amount: 100, tier: 'pro', fee: 750, required: 1250 },
  { name: '£100 Elite', amount: 100, tier: 'elite', fee: 500, required: 1000 },
  { name: '£500 Elite', amount: 500, tier: 'elite', fee: 2500, required: 3000 },
];

let failed = 0;
for (const c of cases) {
  const q = quoteJourneyFee(c.amount, c.tier);
  const feeOk = q.fee_tfc === c.fee;
  const reqOk = q.required_tfc === c.required;
  const pass = q.ok && feeOk && reqOk;
  if (!pass) failed += 1;
  console.log(
    `${pass ? 'PASS' : 'FAIL'} ${c.name}: fee=${q.fee_tfc} (want ${c.fee}) required=${q.required_tfc} (want ${c.required})`,
  );
}

if (failed) {
  console.log(`FAIL quote_maths ${failed} case(s)`);
  process.exit(1);
}
console.log('PASS quote_maths_all');
