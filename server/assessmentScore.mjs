/** Assessment gate 68%. Total = 50% plan feasibility + 50% market strength. */

export const ASSESSMENT_GATE = 68;
export const SCORE_TTL_MS = 6 * 60 * 60 * 1000;
export const APPROVAL_TTL_MS = 12 * 60 * 60 * 1000;
export const SCAN_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function planFeasibilityScore(amountGbp, targetGbp) {
  const amount = Number(amountGbp) || 0;
  const target = Number(targetGbp) || 0;
  if (!(amount > 0) || !(target > 0)) return 0;
  const ratio = target / amount;
  if (ratio <= 0.25) return 88;
  if (ratio <= 0.4) return 78;
  if (ratio <= 0.6) return 68;
  if (ratio <= 0.8) return 52;
  if (ratio <= 1) return 40;
  return 24;
}

export function marketStrengthScore({ scan, guardian } = {}) {
  const items = Array.isArray(scan?.items) ? scan.items : [];
  const signals = items.map((item) => Number(item.signal) || 0).filter((n) => n > 0);
  const signalAvg = signals.length
    ? signals.reduce((sum, n) => sum + n, 0) / signals.length
    : 50;
  const elite = scan?.elite ? 72 : 50;
  let volatility = 60;
  if (signals.length >= 2) {
    const variance =
      signals.reduce((sum, n) => sum + (n - signalAvg) ** 2, 0) / signals.length;
    volatility = Math.max(0, Math.min(100, 100 - Math.sqrt(variance) * 2));
  }
  const g = Number(guardian) || 15;
  const guardianScore = g === 8 ? 62 : g === 25 ? 84 : 74;
  return Math.round((signalAvg + elite + volatility + guardianScore) / 4);
}

export function combinedAssessmentScore({ amount, target, scan, guardian } = {}) {
  const plan = planFeasibilityScore(amount, target);
  const market = marketStrengthScore({ scan, guardian });
  let total = Math.round(0.5 * plan + 0.5 * market);
  const ratio = Number(amount) > 0 ? Number(target) / Number(amount) : 1;
  const capped = ratio > 1;
  if (capped) total = Math.min(total, ASSESSMENT_GATE - 1);
  const pass = total >= ASSESSMENT_GATE && !capped;
  return {
    plan,
    market,
    total,
    ratio: Math.round(ratio * 1000) / 1000,
    capped,
    pass,
    hold: !pass,
    gate: ASSESSMENT_GATE,
    decision: pass ? 'GO' : 'NO_GO',
    feasibility: capped ? 'Unrealistic' : pass ? (total >= 74 ? 'Possible' : 'Tight') : 'Unrealistic',
  };
}

export function scoreIsExpired(expiresAt, now = new Date()) {
  if (!expiresAt) return true;
  return new Date(expiresAt).getTime() <= now.getTime();
}
