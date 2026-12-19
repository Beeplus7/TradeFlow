import { assertSupabase } from '../supabase';
import { pushTimeline } from './timeline';

export type LegacyVault = {
  id: string;
  user_id: string;
  reinvest_gbp: number;
  smile_gbp: number;
  hmrc_gbp: number;
  vault_gbp: number;
  vault_unlock_at: string | null;
  updated_at: string;
};

export const LEGACY_SPLIT = {
  reinvest: 0.4,
  smile: 0.3,
  hmrc: 0.2,
  vault: 0.1,
} as const;

export async function fetchLatestLegacySplit(
  userId: string,
): Promise<LegacyVault | null> {
  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('legacy_splits')
    .select('*')
    .eq('user_id', userId)
    .order('split_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: data.id,
    user_id: data.user_id,
    reinvest_gbp: Number(data.reinvest_gbp),
    smile_gbp: Number(data.smile_gbp),
    hmrc_gbp: Number(data.hmrc_gbp),
    vault_gbp: Number(data.vault_gbp),
    vault_unlock_at: data.vault_unlock_at,
    updated_at: data.updated_at,
  };
}

export async function ensureLegacyVault(userId: string): Promise<LegacyVault> {
  const existing = await fetchLatestLegacySplit(userId);
  if (existing) return existing;
  return {
    id: 'pending',
    user_id: userId,
    reinvest_gbp: 0,
    smile_gbp: 0,
    hmrc_gbp: 0,
    vault_gbp: 0,
    vault_unlock_at: null,
    updated_at: new Date().toISOString(),
  };
}

/** Paper Friday split persisted to legacy_splits (40/30/20/10). */
export async function runLegacySplit(
  userId: string,
  grossGbp: number,
): Promise<LegacyVault> {
  const supabase = assertSupabase();
  const gross = Number(Math.max(0, grossGbp).toFixed(2));
  const { data: calc, error: rpcErr } = await supabase.rpc('calculate_legacy_split', {
    p_gross: gross,
  });
  if (rpcErr) throw rpcErr;
  const row = Array.isArray(calc) ? calc[0] : calc;
  const { data, error } = await supabase
    .from('legacy_splits')
    .insert({
      user_id: userId,
      gross_gbp: gross,
      reinvest_gbp: row.reinvest_gbp,
      smile_gbp: row.smile_gbp,
      hmrc_gbp: row.hmrc_gbp,
      vault_gbp: row.vault_gbp,
      vault_unlock_at: row.vault_unlock_at,
    })
    .select('*')
    .single();
  if (error) throw error;

  await pushTimeline(userId, 'legacy_split', {
    message: `Legacy split PAPER · gross £${gross}`,
    gross,
  });

  return {
    id: data.id,
    user_id: userId,
    reinvest_gbp: Number(data.reinvest_gbp),
    smile_gbp: Number(data.smile_gbp),
    hmrc_gbp: Number(data.hmrc_gbp),
    vault_gbp: Number(data.vault_gbp),
    vault_unlock_at: data.vault_unlock_at,
    updated_at: data.updated_at,
  };
}

export function hmrcCsv(vault: LegacyVault): string {
  const rows = [
    ['bucket', 'gbp'],
    ['reinvest', String(vault.reinvest_gbp)],
    ['smile_out', String(vault.smile_gbp)],
    ['hmrc', String(vault.hmrc_gbp)],
    ['vault', String(vault.vault_gbp)],
  ];
  return rows.map((r) => r.join(',')).join('\n');
}