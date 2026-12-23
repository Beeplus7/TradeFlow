export type DeskPayload = {
  ok: boolean;
  profile?: { display_name?: string; avatar_initials?: string };
  header?: {
    display_name: string;
    avatar_initials: string;
    status_line: string;
    elite_code: string;
  };
  tfc?: { available_tfc: number; held_tfc: number; total_tfc?: number; schema_pending?: boolean };
  guardian?: { settings?: { armed?: boolean; threshold_pct?: number } };
  bots?: { slug: string; name: string; status: string; fired_count: number }[];
  analytical?: {
    journeys: ApiJourney[];
    abandoned_journeys?: AbandonedJourney[];
    selected_journey: ApiJourney | null;
    journey_feed: ApiFeedRow[];
    elite: {
      signals: ApiSignal[];
      source: string;
      scanned_at: string | null;
      label: string;
    };
    paper_mode: boolean;
    holds_breakdown?: { simulator: number; journey: number; safety: number; total: number };
    journey_holds_breakdown?: { simulator: number; journey: number; safety: number; total: number };
  };
  gates?: Record<string, string>;
  error?: string;
};

export type AbandonedJourney = {
  id: string;
  status: string;
  market: string | null;
  amount_gbp: number | null;
  target_return_gbp: number | null;
  current_stage: string;
  stage_label: string;
  abandoned_at: string | null;
  label: string;
};

export type ApiJourney = {
  id: string;
  letter: string;
  name: string;
  market: string;
  status: string;
  paused: boolean;
  stage_index: number;
  stage_label: string;
  status_line: string;
  amount_gbp: number;
  target_return_gbp: number;
  paper_pl_gbp: number;
  pl_history: number[];
  daily_cap_gbp: number;
  daily_cap_used_pct: number;
  assessment_score: number;
  plan_score?: number | null;
  market_score?: number | null;
  gate_status?: string | null;
  day_dates?: Array<string | null>;
  legacy_date?: string | null;
  guardian_threshold: number;
  deployment: { simulator: number; journey: number; safety: number };
  held_tfc?: number;
  holds_breakdown?: { simulator: number; journey: number; safety: number; total: number };
  win_low: number;
  win_high: number;
};

export type ApiFeedRow = {
  id: string;
  journey_id: string;
  bot: string;
  kind: string;
  text: string;
  at: string;
};

export type ApiSignal = {
  id: string;
  wallet_id?: string;
  code: string;
  market: string;
  asset: string;
  action: string;
  strength: number;
  win_rate: number;
  risk: string;
  watched?: boolean;
  source_timestamp?: string;
};