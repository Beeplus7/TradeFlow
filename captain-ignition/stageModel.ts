export const STAGE_DB = [
  'ignition',
  'market_scan',
  'simulation',
  'assessment',
  'tfc_holds',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'legacy_uprm',
] as const;

export const STAGE_LABELS = [
  'Ignition',
  'Market Scan',
  'Simulation',
  'Assessment',
  'TFC Holds',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Legacy/UPRM',
] as const;

export const ASSESSMENT_GATE = 68;
export const GUARDIAN_TRIPS = [8, 15, 25] as const;

export type StageKey = (typeof STAGE_DB)[number];

export function stageIndex(stage: string | null | undefined): number {
  const i = STAGE_DB.indexOf(String(stage || 'ignition') as StageKey);
  return i >= 0 ? i : 0;
}

export function stageLabel(stage: string | null | undefined): string {
  return STAGE_LABELS[stageIndex(stage)] || 'Ignition';
}

export function dailyCapGbp(amount: number): number {
  if (!(amount > 0)) return 0;
  return Math.round(((amount * 0.7) / 5) * 100) / 100;
}

export function journeySplit(amount: number) {
  const simulator = Math.round(amount * 0.1 * 100) / 100;
  const journey = Math.round(amount * 0.7 * 100) / 100;
  const safety = Math.round((amount - simulator - journey) * 100) / 100;
  return { simulator, journey, safety, dailyCap: dailyCapGbp(amount) };
}

export function feasibilityScore(amount: number, target: number) {
  const r = amount > 0 ? target / amount : 1;
  if (r <= 0.25) return { label: 'Possible', score: 82, decision: 'GO' as const };
  if (r <= 0.6) return { label: 'Tight', score: 68, decision: 'GO' as const };
  return { label: 'Unrealistic', score: 31, decision: 'NO_GO' as const };
}

export function assessmentGate(score: number) {
  const n = Number(score);
  const pass = Number.isFinite(n) && n >= ASSESSMENT_GATE;
  return {
    score: Number.isFinite(n) ? n : 0,
    gate: ASSESSMENT_GATE,
    pass,
    hold: !pass,
    reason: pass
      ? `Score ${n}% meets the ${ASSESSMENT_GATE}% paper gate.`
      : `Score ${Number.isFinite(n) ? n : 0}% is below the ${ASSESSMENT_GATE}% gate. Hold. Advance stays blocked.`,
  };
}

export function dockMoneyLabels(amount: number, target: number) {
  const a = Number(amount) || 0;
  const t = Number(target) || 0;
  return {
    amountLabel: `£${a.toFixed(2)}`,
    targetLabel: `+£${t.toFixed(2)}`,
  };
}
