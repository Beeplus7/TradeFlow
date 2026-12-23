import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskPayload, ApiFeedRow, ApiJourney, ApiSignal } from './deskTypes';
import {
  fireBotApi,
  killSwitchApi,
} from './useUpRmDesk';

const origin = typeof window !== 'undefined' ? window.location.origin : '';

async function apiGet<T>(path: string, token: string): Promise<T> {
  const r = await fetch(`${origin}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'same-origin',
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
  return j as T;
}

async function apiPost(path: string, token: string, body?: unknown) {
  const r = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    credentials: 'same-origin',
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.error || `HTTP ${r.status}`);
  return j;
}

export function useAnalyticalDesk(token: string | null) {
  const [desk, setDesk] = useState<DeskPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [killed, setKilled] = useState(false);

  const load = useCallback(async () => {
    if (!token) {
      setDesk(null);
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const params = new URLSearchParams(window.location.search);
      const j = params.get('journey');
      const path = j ? `/api/uprm/desk?journey=${encodeURIComponent(j)}` : '/api/uprm/desk';
      const data = await apiGet<DeskPayload>(path, token);
      setDesk(data);
      const sel = data.analytical?.selected_journey?.id ?? data.analytical?.journeys?.[0]?.id;
      if (sel) setSelectedId(sel);
      const stationKill = data.bots?.every(
        (b) => b.slug !== 'guardian' && /paused|standby/i.test(String(b.status)),
      );
      if (stationKill && data.bots?.some((b) => b.slug === 'guardian')) setKilled(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'desk_load_failed');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!token) return;
    const iv = setInterval(load, 5000);
    return () => clearInterval(iv);
  }, [token, load]);

  const journeys = desk?.analytical?.journeys ?? [];
  const abandonedJourneys = desk?.analytical?.abandoned_journeys ?? [];
  const selected = useMemo(
    () => journeys.find((j) => j.id === selectedId) ?? desk?.analytical?.selected_journey ?? journeys[0],
    [journeys, selectedId, desk],
  );

  const feed: ApiFeedRow[] = useMemo(() => {
    if (!selected?.id || !desk?.analytical?.journey_feed) return [];
    return desk.analytical.journey_feed.filter((e) => e.journey_id === selected.id);
  }, [desk, selected?.id]);

  const signals: ApiSignal[] = desk?.analytical?.elite?.signals ?? [];

  const selectJourney = useCallback(
    (id: string) => {
      setSelectedId(id);
      const url = new URL(window.location.href);
      url.searchParams.set('journey', id);
      window.history.replaceState({}, '', url.toString());
      try { window.localStorage.setItem('tradeflow_selected_journey', id); } catch { /* ignore */ }
      try {
        window.parent.postMessage({ type: 'tradeflow_pad_refresh' }, window.location.origin);
        window.dispatchEvent(new CustomEvent('tradeflow-pad-refresh'));
      } catch { /* ignore */ }
      void load();
    },
    [load],
  );

  const ignite = useCallback(async () => {
    if (!token) return;
    await apiPost('/api/captain/ignite', token);
    await load();
  }, [token, load]);

  const pauseJourney = useCallback(async (journeyId: string) => {
    if (!token) return;
    await apiPost(`/api/captain/journeys/${journeyId}/pause`, token);
    await load();
  }, [token, load]);

  const resumeJourney = useCallback(async (journeyId: string) => {
    if (!token) return;
    await apiPost(`/api/captain/journeys/${journeyId}/resume`, token);
    await load();
  }, [token, load]);

  const abandonJourney = useCallback(async (journeyId: string) => {
    if (!token) return;
    await apiPost(`/api/captain/journeys/${journeyId}/abandon`, token);
    try {
      if (window.localStorage.getItem('tradeflow_selected_journey') === journeyId) {
        window.localStorage.removeItem('tradeflow_selected_journey');
      }
    } catch { /* ignore */ }
    const url = new URL(window.location.href);
    if (url.searchParams.get('journey') === journeyId) {
      url.searchParams.delete('journey');
      window.history.replaceState({}, '', url.toString());
    }
    await load();
  }, [token, load]);

  const deleteAbandonedJourney = useCallback(async (journeyId: string, confirm: string) => {
    if (!token) return;
    await apiPost(`/api/captain/journeys/${journeyId}/delete`, token, { confirm });
    await load();
  }, [token, load]);

  const approveGate = useCallback(async (journeyId: string) => {
    if (!token) throw new Error('Sign in on TradeFlow OS, then retry Approve gate / lock holds.');
    await apiPost(`/api/captain/journeys/${journeyId}/approve`, token);
    await load();
    try {
      window.parent.postMessage({ type: 'tradeflow_pad_refresh' }, window.location.origin);
    } catch { /* ignore */ }
  }, [token, load]);

  const advanceLiveDay = useCallback(async (journeyId: string, stage: string) => {
    if (!token) throw new Error('Sign in on TradeFlow OS, then retry Advance.');
    await apiPost('/api/captain/advance', token, {
      action: 'advance_day',
      stage,
      journey_id: journeyId,
    });
    await load();
  }, [token, load]);

  const killSwitch = useCallback(async () => {
    if (!token) return;
    await killSwitchApi(origin, token);
    setKilled(true);
    await load();
  }, [token, load]);

  const fireBot = useCallback(
    async (slug: string) => {
      if (!token) return;
      await fireBotApi(origin, token, slug);
      await load();
    },
    [token, load],
  );

  const useSignal = useCallback(
    async (signalId: string, journeyId: string) => {
      if (!token) return;
      await apiPost(`/api/elite/signals/${signalId}/use`, token, { journey_id: journeyId });
      await load();
    },
    [token, load],
  );

  const watchSignal = useCallback(
    async (walletId: string) => {
      if (!token) return;
      await apiPost(`/api/elite/signals/${walletId}/watch`, token, {});
      await load();
    },
    [token, load],
  );

  return {
    desk,
    loading,
    error,
    retry: load,
    journeys,
    abandonedJourneys,
    selected,
    feed,
    signals,
    eliteLabel: desk?.analytical?.elite?.label ?? '',
    selectedId: selected?.id ?? null,
    selectJourney,
    ignite,
    pauseJourney,
    resumeJourney,
    abandonJourney,
    deleteAbandonedJourney,
    approveGate,
    advanceLiveDay,
    killSwitch,
    killed,
    setKilled,
    fireBot,
    useSignal,
    watchSignal,
    displayName: desk?.header?.display_name ?? desk?.profile?.display_name ?? 'Trader',
    initials: desk?.header?.avatar_initials ?? desk?.profile?.avatar_initials ?? 'TF',
    statusLine: desk?.header?.status_line ?? '',
    tfcAvailable: desk?.tfc?.available_tfc ?? 0,
    tfcHeld: desk?.tfc?.held_tfc ?? 0,
    holdBreakdown: desk?.analytical?.journey_holds_breakdown ?? desk?.analytical?.holds_breakdown ?? { simulator: 0, journey: 0, safety: 0, total: 0 },
    guardianArmed: desk?.guardian?.settings?.armed ?? true,
    bots: desk?.bots ?? [],
    gates: desk?.gates,
  };
}

export type AnalyticalDesk = ReturnType<typeof useAnalyticalDesk>;
export type { ApiJourney };