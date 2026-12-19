import { getMemberSupabaseUserId } from './memberStore.mjs';
import { getServiceSupabase } from './supabaseAdmin.mjs';

export async function syncBotFire(email, botId, bot, event) {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return;
  await sb
    .from('bots')
    .update({
      fired_count: bot.fired_count,
      last_action_at: bot.last_action_at,
      last_action: bot.last_action,
      status: bot.status,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('bot_key', botId);
  await sb.from('bot_events').insert({
    user_id: userId,
    bot_key: botId,
    action: 'fire',
    payload: event.payload ?? {},
  });
}

export async function syncStation(email, station, action) {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return;
  await sb.from('station_sessions').upsert({
    user_id: userId,
    live: station.live,
    killed: station.killed,
    paper_mode: station.paper_mode ?? true,
    safety_vault_gbp: station.safety_vault_gbp ?? 10,
    go_live_at: station.go_live_at,
    kill_switch_at: station.kill_switch_at,
    updated_at: station.updated_at,
  });
  await sb.from('bot_events').insert({
    user_id: userId,
    bot_key: 'station',
    action,
    payload: {},
  });
}

export async function loadBotsFromSupabase(email) {
  const userId = getMemberSupabaseUserId(email);
  const sb = getServiceSupabase();
  if (!userId || !sb) return null;
  const { data: bots } = await sb.from('bots').select('*').eq('user_id', userId);
  const { data: station } = await sb
    .from('station_sessions')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  return { bots: bots ?? [], station };
}