import type { LedgerEntry } from './types';
import { stageIndex } from './stageModel';

export type UiStep =
  | 'idle'
  | 'market'
  | 'scan'
  | 'amount'
  | 'target'
  | 'guardian'
  | 'permission'
  | 'declined'
  | 'fleet'
  | 'result';

export type ApiJourney = {
  id: string;
  status: string;
  market?: string | null;
  amount_gbp?: number | null;
  target_return_gbp?: number | null;
  guardian_threshold?: number | null;
  assessment_score?: number | null;
  plan_score?: number | null;
  market_score?: number | null;
  gate_status?: string | null;
  scan_keep?: boolean | null;
  score_expires_at?: string | null;
  approval_expires_at?: string | null;
  day1_date?: string | null;
  day2_date?: string | null;
  day3_date?: string | null;
  day4_date?: string | null;
  day5_date?: string | null;
  legacy_date?: string | null;
  current_stage: string;
  scan_result?: Record<string, unknown>;
  simulation_result?: Record<string, unknown>;
  deployment?: Record<string, unknown>;
  answers?: Record<string, unknown>;
  paused_at?: string | null;
};

export type WalletPayload = {
  available: number;
  held: number;
  ledger?: {
    id: string;
    type: string;
    amount_tfc: number;
    balance_after: number;
    created_at: string;
    metadata?: { label?: string; simulator?: number; journey?: number; safety?: number };
  }[];
};

const DAY_STAGES = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'legacy_uprm']);

export function mapLedger(rows: WalletPayload['ledger']): LedgerEntry[] {
  return (rows ?? []).map((r) => ({
    id: r.id,
    type: String(r.type),
    label:
      (r.metadata?.label as string) ||
      (r.type === 'hold' && r.metadata?.simulator != null
        ? `hold · ${r.metadata.simulator} simulator / ${r.metadata.journey} journey / ${r.metadata.safety} safety`
        : String(r.type).replace(/_/g, ' ')),
    amount: Number(r.amount_tfc),
    time: new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  }));
}

/** Map persisted journey row → wizard UI step (refresh-safe). Stage label comes from current_stage. */
export function journeyToUiStep(j: ApiJourney | null | undefined): UiStep {
  if (!j) return 'idle';
  const stage = String(j.current_stage || 'ignition');

  if (stage === 'ignition') return 'market';
  if (stage === 'market_scan') {
    // Stay on Market Scan so resume shows the scan explainer and Continue,
    // even if amount/target were saved later on the same stage.
    return 'scan';
  }
  if (stage === 'simulation') {
    if (j.gate_status === 'awaiting_approval' || Number(j.assessment_score) > 0) return 'result';
    return 'fleet';
  }
  if (stage === 'assessment') return 'result';
  if (stage === 'tfc_holds') {
    if (j.status === 'paused' && !holdsPlacedFromJourney(j)) return 'result';
    return 'result';
  }
  if (DAY_STAGES.has(stage)) return 'result';
  return 'market';
}

export function journeyToAnswers(j: ApiJourney | null | undefined) {
  const a = (j?.answers ?? {}) as Record<string, number | string>;
  const marketRaw = String(j?.market || a.market || '');
  return {
    market: marketRaw ? marketRaw.replace(/^./, (c) => c.toUpperCase()) : '',
    amount: Number(j?.amount_gbp ?? a.amount ?? 0),
    target: Number(j?.target_return_gbp ?? a.target ?? 0),
    guardian: Number(j?.guardian_threshold ?? a.guardian ?? 15),
    score: Number(j?.assessment_score ?? 0),
    stageIndex: stageIndex(j?.current_stage),
  };
}

export function holdsPlacedFromJourney(j: ApiJourney | null | undefined): boolean {
  if (!j) return false;
  return (
    (j.current_stage === 'tfc_holds' || DAY_STAGES.has(j.current_stage)) &&
    Boolean((j.deployment as { journey?: number })?.journey)
  );
}

export function explainerStageForJourney(j: ApiJourney | null | undefined, step: UiStep): string {
  if (j?.current_stage) return String(j.current_stage);
  if (step === 'scan' || step === 'amount') return 'market_scan';
  if (step === 'fleet') return 'simulation';
  if (step === 'permission' || step === 'result') return 'assessment';
  return 'ignition';
}
