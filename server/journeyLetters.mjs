export function letterForIndex(i) {
  return String.fromCharCode(65 + Math.min(Math.max(Number(i) || 0, 0), 25));
}

export function journeyNameForIndex(i) {
  return `Journey ${letterForIndex(i)}`;
}

export const GUARDIAN_TRIPS = [8, 15, 25];

const STAGE_LABELS = {
  ignition: 'Ignition',
  market_scan: 'Market Scan',
  simulation: 'Simulation',
  assessment: 'Assessment',
  tfc_holds: 'TFC Holds',
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  legacy_uprm: 'Legacy/UPRM',
};

export function stageLabel(stage) {
  return STAGE_LABELS[String(stage || 'ignition')] || 'Ignition';
}

export function journeyMoney(amountGbp) {
  const amount = Number(amountGbp) || 0;
  const simulator = Math.round(amount * 0.1 * 100) / 100;
  const journey = Math.round(amount * 0.7 * 100) / 100;
  const safety = Math.round((amount - simulator - journey) * 100) / 100;
  const dailyCap = amount > 0 ? Math.round((journey / 5) * 100) / 100 : 0;
  return { amount, simulator, journey, safety, dailyCap };
}
