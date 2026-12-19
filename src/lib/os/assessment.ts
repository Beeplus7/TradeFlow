import { assertSupabase } from '../supabase';
import { GO_THRESHOLD } from '../../types/db';
import type { Journey } from '../../types/db';
import { ensureWeekJourney, markDayDone } from './journey';

export type Regime = 'calm' | 'normal' | 'volatile' | 'extreme';

export type AssessmentResult = {
  score: number;
  regime: Regime;
  go: boolean;
  source: 'coingecko' | 'local';
};

function regimeFromScore(score: number): Regime {
  if (score >= 80) return 'extreme';
  if (score >= 68) return 'volatile';
  if (score >= 45) return 'normal';
  return 'calm';
}

function localScore(): number {
  const day = new Date().toISOString().slice(0, 10);
  let hash = 0;
  for (let i = 0; i < day.length; i += 1) {
    hash = (hash * 31 + day.charCodeAt(i)) % 1000;
  }
  return Math.round(55 + (hash % 30) + (hash % 7) * 0.3);
}

async function coinGeckoScore(): Promise<number | null> {
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=1',
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { prices?: [number, number][] };
    const prices = json.prices?.map((p) => p[1]) ?? [];
    if (prices.length < 8) return null;
    const returns: number[] = [];
    for (let i = 1; i < prices.length; i += 1) {
      returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
    }
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance =
      returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
    const vol = Math.sqrt(variance) * 1000;
    return Math.max(40, Math.min(92, Math.round(48 + vol * 18)));
  } catch {
    return null;
  }
}

export async function runAssessment(): Promise<AssessmentResult> {
  const cg = await coinGeckoScore();
  const score = cg ?? localScore();
  return {
    score,
    regime: regimeFromScore(score),
    go: score >= GO_THRESHOLD,
    source: cg != null ? 'coingecko' : 'local',
  };
}

export async function fetchWeekJourney(userId: string): Promise<Journey | null> {
  return ensureWeekJourney(userId);
}

export async function saveAssessment(
  userId: string,
  result: AssessmentResult,
): Promise<Journey> {
  const supabase = assertSupabase();
  const decision = result.go ? 'go' : 'no_go';
  const { error } = await supabase.from('assessment_runs').insert({
    user_id: userId,
    score_pct: result.score,
    threshold_pct: GO_THRESHOLD,
    decision,
    answers: {},
    regime: { label: result.regime, source: result.source },
  });
  if (error) throw error;

  await supabase.from('uprm_timeline').insert({
    user_id: userId,
    event_type: result.go ? 'assessment_go' : 'assessment_nogo',
    message: `Assessment ${result.score}% ${result.go ? 'GO' : 'NO-GO'} (PAPER check)`,
    metadata: {
      score: result.score,
      regime: result.regime,
      source: result.source,
      threshold: GO_THRESHOLD,
    },
  });

  if (result.go) {
    await markDayDone(userId, 'mon');
  }
  return ensureWeekJourney(userId);
}