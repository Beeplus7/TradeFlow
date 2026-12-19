import { assertSupabase } from '../supabase';
import type { Profile } from '../../types/db';
import { ensureFinanceDish } from './finance';
import { fetchProfile } from './profile';
import { readMemberToken } from '../auth/memberDesk';
import { env } from '../../config/env';

export type GuardianStatus = 'protected' | 'triggered';

export type GuardianState = {
  user_id: string;
  status: GuardianStatus;
  risk_pct: 8 | 15 | 25;
  peak_equity_gbp: number;
  equity_gbp: number;
  drawdown_pct: number;
  vault_gbp: number;
  locked_at: string | null;
  updated_at: string;
};

function clampThreshold(pct: number | null | undefined): 8 | 15 | 25 {
  if (pct === 8 || pct === 15 || pct === 25) return pct;
  return 15;
}

export async function fetchGuardianSettings(userId: string) {
  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('guardian_settings')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function ensureGuardianState(
  userId: string,
): Promise<GuardianState> {
  const [settings, dish, profile] = await Promise.all([
    fetchGuardianSettings(userId),
    ensureFinanceDish(userId),
    fetchProfile(userId),
  ]);
  const risk = clampThreshold(
    profile?.risk_pct ?? settings?.threshold_pct ?? 15,
  );
  const armed = settings?.armed ?? true;
  const equity = Number(dish.live_gbp);
  const vault = Number(settings?.safety_vault_gbp ?? dish.safety_gbp ?? 10);
  const latestEvent = await fetchGuardianEvents(userId, 1);
  const triggered =
    latestEvent[0]?.event_type === 'kill_switch' ? 'triggered' : null;

  return {
    user_id: userId,
    status: triggered && !armed ? 'triggered' : 'protected',
    risk_pct: risk,
    peak_equity_gbp: equity,
    equity_gbp: equity,
    drawdown_pct: 0,
    vault_gbp: vault,
    locked_at: null,
    updated_at: settings?.updated_at ?? new Date().toISOString(),
  };
}

export async function fetchGuardianEvents(userId: string, limit = 10) {
  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('guardian_events')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function runGuardianCheck(userId: string): Promise<GuardianState> {
  return ensureGuardianState(userId);
}

export async function simulateDrawdownHit(
  userId: string,
  lossGbp: number,
): Promise<GuardianState> {
  const dish = await ensureFinanceDish(userId);
  const next = Math.max(0, Number((Number(dish.live_gbp) - lossGbp).toFixed(2)));
  const supabase = assertSupabase();
  await supabase
    .from('finance_dishes')
    .update({ live_gbp: next, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  return ensureGuardianState(userId);
}

export async function resetGuardianProtected(
  userId: string,
): Promise<GuardianState> {
  const supabase = assertSupabase();
  await supabase
    .from('guardian_settings')
    .update({ armed: true, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  return ensureGuardianState(userId);
}

/** Kill-switch via VPS API (member token), not memory. */
export async function triggerKillSwitchMember(): Promise<void> {
  const base = env.apiBaseUrl.replace(/\/$/, '');
  const token = readMemberToken();
  if (!token) throw new Error('Member session required for kill-switch');
  const r = await fetch(`${base}/api/station/kill-switch`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error('kill_switch_failed');
}

export function computeDrawdown(peak: number, equity: number): number {
  if (peak <= 0) return 0;
  return Number(Math.max(0, ((peak - equity) / peak) * 100).toFixed(2));
}

export function riskLabel(profile: Profile | null, state: GuardianState | null) {
  const pct = profile?.risk_pct ?? state?.risk_pct ?? 15;
  if (pct === 8) return 'Conservative · 8%';
  if (pct === 25) return 'Aggressive · 25%';
  return 'Balanced · 15%';
}