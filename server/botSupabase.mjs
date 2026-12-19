import { getMemberSupabaseUserId } from './memberStore.mjs';
import { getServiceSupabase } from './supabaseAdmin.mjs';

/** API bot id -> schema slug */
export const BOT_SLUG = {
  eyes: 'eyes-boat',
  execution: 'execution',
  guardian: 'guardian',
  uprm: 'uprm',
  simulator: 'simulator',
  legacy: 'legacy',
  discipline: 'discipline',
  journey: 'journey',
};

export function toSlug(botId) {
  return BOT_SLUG[botId] ?? botId;
}

export async function rpcFireBot(email, botId) {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return { ok: false, error: 'supabase_link_missing' };
  const slug = toSlug(botId);
  const { data, error } = await sb.rpc('fire_bot', {
    p_user_id: userId,
    p_slug: slug,
    p_source: 'api',
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, bot: mapBotRow(data) };
}

export async function rpcKillSwitch(email, reason = 'manual') {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return { ok: false, error: 'supabase_link_missing' };
  const { error } = await sb.rpc('kill_switch', {
    p_user_id: userId,
    p_reason: reason,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function rpcKillBot(email, botId) {
  if (botId === 'guardian') {
    return { ok: false, error: 'guardian_always_armed', code: 409 };
  }
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return { ok: false, error: 'supabase_link_missing' };
  const slug = toSlug(botId);
  const { data: row, error: selErr } = await sb
    .from('bots')
    .select('*')
    .eq('user_id', userId)
    .eq('slug', slug)
    .maybeSingle();
  if (selErr || !row) {
    return { ok: false, error: 'unknown_bot', code: 404 };
  }
  const { data: updated, error } = await sb
    .from('bots')
    .update({ status: 'paused', last_action: 'kill switch (api)' })
    .eq('id', row.id)
    .select('*')
    .single();
  if (error) return { ok: false, error: error.message };
  await sb.from('bot_events').insert({
    user_id: userId,
    bot_id: row.id,
    event_type: 'kill',
    source: 'api',
  });
  return { ok: true, bot: mapBotRow(updated) };
}

export async function rpcGoLive(email) {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return { ok: false, error: 'supabase_link_missing' };
  const { data, error } = await sb.rpc('go_live', { p_user_id: userId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, session: data };
}

function mapBotRow(row) {
  if (!row) return null;
  const slug = row.slug;
  const id = Object.entries(BOT_SLUG).find(([, s]) => s === slug)?.[0] ?? slug;
  return {
    id,
    slug,
    name: row.name,
    status: row.status,
    fired_count: Number(row.fired_count ?? 0),
    last_action: row.last_action,
    last_fired_at: row.last_fired_at,
    pnl_gbp: row.pnl_gbp,
  };
}

export async function fetchBotsDesk(email) {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return null;

  const { data: bots } = await sb
    .from('bots')
    .select('*')
    .eq('user_id', userId)
    .order('slug');

  const { data: session } = await sb
    .from('station_sessions')
    .select('*')
    .eq('user_id', userId)
    .is('ended_at', null)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: dish } = await sb
    .from('finance_dishes')
    .select('daily_cap_gbp, live_gbp, safety_gbp, simulator_gbp, total_gbp')
    .eq('user_id', userId)
    .order('week_start', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: guard } = await sb
    .from('guardian_settings')
    .select('armed, drawdown_pct, safety_vault_gbp, threshold_pct')
    .eq('user_id', userId)
    .maybeSingle();

  const liveSession =
    session && session.mode === 'live' && !session.ended_at;

  return {
    paper_mode: true,
    station: {
      live: Boolean(liveSession),
      killed: session?.mode === 'killed',
      mode: session?.mode ?? 'off_air',
      safety_vault_gbp: Number(guard?.safety_vault_gbp ?? dish?.safety_gbp ?? 10),
    },
    gate5: {
      guardian_armed: Boolean(guard?.armed ?? true),
      safety_gbp: Number(dish?.safety_gbp ?? 10),
      daily_cap_gbp: Number(dish?.daily_cap_gbp ?? 7),
    },
    bots: (bots ?? []).map(mapBotRow),
  };
}

/** @deprecated direct writes — prefer rpc* */
export async function syncBotFire() {}
export async function syncStation() {}
export async function loadBotsFromSupabase(email) {
  return fetchBotsDesk(email);
}