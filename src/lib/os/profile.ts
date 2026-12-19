import { readMemberToken, fetchMemberProfile, saveMemberOnboarding } from '../auth/memberDesk';
import { assertSupabase } from '../supabase';
import type {
  ExchangeMode,
  ExperienceLevel,
  Profile,
  RiskProfile,
} from '../../types/db';

function mapMemberProfile(userId: string, raw: Record<string, unknown>): Profile {
  return {
    id: userId,
    display_name: (raw.display_name as string) ?? null,
    risk_profile: (raw.risk_profile as Profile['risk_profile']) ?? null,
    risk_pct: (raw.risk_pct as Profile['risk_pct']) ?? null,
    experience_level: (raw.experience_level as Profile['experience_level']) ?? null,
    exchange_mode: (raw.exchange_mode as Profile['exchange_mode']) ?? null,
    clear_id: null,
    onboarding_complete: Boolean(raw.onboarding_complete),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const memberToken = readMemberToken();
  if (memberToken) {
    const raw = await fetchMemberProfile(memberToken);
    return raw ? mapMemberProfile(userId, raw) : null;
  }
  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

function makeClearId(userId: string): string {
  const short = userId.replace(/-/g, '').slice(0, 8).toUpperCase();
  return `TF-${short}`;
}

export async function saveOnboarding(input: {
  userId: string;
  displayName?: string;
  riskProfile: RiskProfile;
  riskPct: 8 | 15 | 25;
  experienceLevel: ExperienceLevel;
  exchangeMode: ExchangeMode;
}): Promise<Profile> {
  const memberToken = readMemberToken();
  if (memberToken) {
  const saved = await saveMemberOnboarding(memberToken, {
      displayName: input.displayName,
      riskProfile: input.riskProfile,
      riskPct: input.riskPct,
      experienceLevel: input.experienceLevel,
      exchangeMode: input.exchangeMode,
    });
    if (!saved) {
      throw new Error('Could not save onboarding on TradFlow API');
    }
    const raw = await fetchMemberProfile(memberToken);
    if (!raw) {
      throw new Error('Profile missing after onboarding save');
    }
    return mapMemberProfile(input.userId, raw);
  }
  const supabase = assertSupabase();
  const clearId = makeClearId(input.userId);
  const { data, error } = await supabase
    .from('profiles')
    .upsert({
      id: input.userId,
      display_name: input.displayName ?? null,
      risk_profile: input.riskProfile,
      risk_pct: input.riskPct,
      experience_level: input.experienceLevel,
      exchange_mode: input.exchangeMode,
      clear_id: clearId,
      onboarding_complete: true,
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as Profile;
}
