import { assertSupabase } from '../supabase';
import type { FinanceDish } from '../../types/db';

type DishRow = {
  user_id: string;
  total_gbp: number;
  simulator_gbp: number;
  live_gbp: number;
  daily_cap_gbp: number;
  safety_gbp: number;
  updated_at: string;
};

function normalize(row: DishRow, capUsed = 0): FinanceDish {
  return {
    user_id: row.user_id,
    fake_gbp: Number(row.simulator_gbp),
    live_gbp: Number(row.live_gbp),
    safety_gbp: Number(row.safety_gbp),
    day_cap_gbp: Number(row.daily_cap_gbp),
    day_spent_gbp: Number(capUsed),
    total_gbp: Number(row.total_gbp),
    updated_at: row.updated_at,
  } as FinanceDish;
}

export async function fetchFinanceDish(
  userId: string,
): Promise<FinanceDish | null> {
  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('finance_dishes')
    .select('*')
    .eq('user_id', userId)
    .order('week_start', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const { data: capRow } = await supabase
    .from('v_daily_cap_usage')
    .select('cap_used_gbp')
    .eq('user_id', userId)
    .maybeSingle();

  return normalize(data as DishRow, Number(capRow?.cap_used_gbp ?? 0));
}

export async function ensureFinanceDish(userId: string): Promise<FinanceDish> {
  const existing = await fetchFinanceDish(userId);
  if (existing) return existing;

  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('finance_dishes')
    .upsert({
      user_id: userId,
      total_gbp: 50,
      simulator_gbp: 5,
      live_gbp: 35,
      daily_cap_gbp: 7,
      safety_gbp: 10,
    })
    .select('*')
    .single();
  if (error) throw error;
  return normalize(data as DishRow, 0);
}