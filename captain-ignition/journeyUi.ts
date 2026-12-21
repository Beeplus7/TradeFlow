import type { LedgerEntry } from './types';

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
    metadata?: { label?: string };
  }[];
};

const DAY_STAGES = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'legacy_uprm']);

export function mapLedger(rows: WalletPayload['ledger']): LedgerEntry[] {
  return (rows ?? []).map((r) => ({
    id: r.id,
    type: String(r.type),
    label:
      (r.metadata?.label as string) ||
      String(r.type).replace(/_/g, ' '),
    amount: Number(r.amount_tfc),
    time: new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  }));
}

/** Map persisted journey row → wizard UI step (refresh-safe). */
export function journeyToUiStep(j: ApiJourney | null | undefined): UiStep {
  if (!j) return 'idle';
  const stage = String(j.current_stage || 'ignition');
  const scanReady = Boolean((j.scan_result as { items?: unknown[] })?.items?.length);
  const deployed = Boolean((j.deployment as { journey?: number })?.journey);
  const answers = (j.answers ?? {}) as Record<string, unknown>;

  if (stage === 'ignition') return 'market';
  if (stage === 'market_scan') return scanReady ? 'amount' : 'scan';
  if (stage === 'simulation') return 'fleet';
  if (stage === 'assessment') return 'permission';
  if (stage === 'tfc_holds') {
    if (j.status === 'paused' && !deployed) return 'result';
    return deployed ? 'result' : 'permission';
  }
  if (DAY_STAGES.has(stage)) return 'result';
  if (answers.amount != null && answers.target != null && answers.guardian != null) return 'permission';
  if (j.amount_gbp != null && j.target_return_gbp != null && !j.guardian_threshold) return 'guardian';
  if (j.amount_gbp != null && !j.target_return_gbp) return 'target';
  if (j.market && !j.amount_gbp) return 'amount';
  return 'market';
}

export function journeyToAnswers(j: ApiJourney | null | undefined) {
  const a = (j?.answers ?? {}) as Record<string, number | string>;
  return {
    market: String(j?.market || a.market || '').replace(/^./, (c) => c.toUpperCase()),
    amount: Number(j?.amount_gbp ?? a.amount ?? 50),
    target: Number(j?.target_return_gbp ?? a.target ?? 20),
    guardian: Number(j?.guardian_threshold ?? a.guardian ?? 15),
  };
}

export function holdsPlacedFromJourney(j: ApiJourney | null | undefined): boolean {
  if (!j) return false;
  return (
    j.current_stage === 'tfc_holds' &&
    Boolean((j.deployment as { journey?: number })?.journey)
  );
}