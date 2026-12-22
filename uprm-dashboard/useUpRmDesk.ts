import { useCallback, useEffect, useState } from 'react';

export type UpRmDesk = {
  ok: boolean;
  profile?: {
    display_name?: string | null;
    avatar_initials?: string;
    onboarding_complete?: boolean;
  };
  welcome?: { message?: string; task?: string; next_task?: string }[];
  timeline?: { event_type: string; message: string; created_at: string }[];
  journey?: {
    chainDone: number;
    days?: { day: string; status: string; task?: string }[];
    progress?: { days_complete?: number; days_total?: number };
  };
  finance?: {
    dish?: {
      total_gbp: number;
      simulator_gbp: number;
      live_gbp: number;
      daily_cap_gbp: number;
      safety_gbp: number;
    };
    cap?: { cap_used_gbp?: number | null };
  };
  guardian?: {
    settings?: { armed?: boolean; threshold_pct?: number; safety_vault_gbp?: number };
    events?: { event_type: string; action: string }[];
  };
  bots?: {
    slug: string;
    name: string;
    status: string;
    fired_count: number;
    last_action?: string;
  }[];
  botEvents?: { event_type: string; source: string; created_at: string }[];
  assessment?: {
    score_pct: number;
    decision: string;
    threshold_pct: number;
  };
  legacy?: {
    gross_gbp: number;
    reinvest_gbp: number;
    smile_gbp: number;
    hmrc_gbp: number;
    vault_gbp: number;
    vault_unlock_at: string;
  };
  paper_mode?: boolean;
  captain?: {
    id?: string;
    current_stage?: string;
    status?: string;
    schema_pending?: boolean;
  } | null;
  tfc?: {
    available_tfc: number;
    held_tfc: number;
    currency?: string;
    schema_pending?: boolean;
  } | null;
  error?: string;
};

async function apiGet<T>(path: string, token: string | null): Promise<T | null> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(path, { headers, credentials: 'same-origin' });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error ?? `HTTP ${r.status}`);
  }
  return (await r.json()) as T;
}

export function useUpRmDesk(token: string | null, origin: string) {
  const [desk, setDesk] = useState<UpRmDesk | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setDesk(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<UpRmDesk>(`${origin}/api/uprm/desk`, token);
      setDesk(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'load_failed');
      setDesk(null);
    } finally {
      setLoading(false);
    }
  }, [token, origin]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!token) return;
    const iv = setInterval(() => {
      load();
    }, 4000);
    return () => clearInterval(iv);
  }, [token, load]);

  return { desk, loading, error, retry: load };
}

export async function fireBotApi(
  origin: string,
  token: string,
  botId: string,
): Promise<void> {
  const r = await fetch(`${origin}/api/bots/${botId}/fire`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error ?? 'fire_failed');
  }
}

export async function killSwitchApi(origin: string, token: string): Promise<void> {
  const r = await fetch(`${origin}/api/station/kill-switch`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error('kill_switch_failed');
}