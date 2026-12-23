import { getServiceSupabase } from './supabaseAdmin.mjs';
import { captainSchemaReady } from './captainSchema.mjs';
import { enrichAnalyticalDesk } from './analyticalDesk.mjs';

const DAY_TASKS = {
  mon: 'Assessment GO · ≥68% regime',
  tue: 'EliteFlow · Commonwealth desk',
  wed: 'Simulator · £5 discipline (PAPER)',
  thu: 'Execute · £7/day cap (PAPER default)',
  fri: 'Legacy split · 40/30/20/10',
};

function weekStartDate() {
  const d = new Date();
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

export async function ensureJourneyWeek(userId) {
  const sb = getServiceSupabase();
  if (!sb) return null;
  const weekStart = weekStartDate();

  const { data: week } = await sb
    .from('journey_weeks')
    .select('*')
    .eq('user_id', userId)
    .eq('week_start', weekStart)
    .maybeSingle();

  if (week) {
    const { data: days } = await sb
      .from('journey_days')
      .select('*')
      .eq('journey_week_id', week.id)
      .order('day');
    if (days?.length === 5) return { week, days };
  }

  let weekRow = week;
  if (!weekRow) {
    const ins = await sb
      .from('journey_weeks')
      .insert({
        user_id: userId,
        week_start: weekStart,
        current_day: 'mon',
        status: 'current',
      })
      .select('*')
      .single();
    if (ins.error) throw ins.error;
    weekRow = ins.data;
  }

  const dayRows = [];
  const order = ['mon', 'tue', 'wed', 'thu', 'fri'];
  for (let i = 0; i < order.length; i += 1) {
    const day = order[i];
    const status = i === 0 ? 'current' : 'locked';
    const row = await sb
      .from('journey_days')
      .upsert(
        {
          user_id: userId,
          journey_week_id: weekRow.id,
          day,
          task: DAY_TASKS[day],
          status,
        },
        { onConflict: 'journey_week_id,day' },
      )
      .select('*')
      .single();
    if (row.error) throw row.error;
    dayRows.push(row.data);
  }
  return { week: weekRow, days: dayRows };
}

export async function loadUpRmDesk(userId, opts = {}) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };

  await ensureJourneyWeek(userId);

  const [
    profileRes,
    welcomeRes,
    timelineRes,
    progressRes,
    dishRes,
    capRes,
    guardRes,
    guardEventsRes,
    botsRes,
    botEventsRes,
    assessRes,
    legacyRes,
    journeyPack,
  ] = await Promise.all([
    sb.from('profiles').select('*').eq('id', userId).maybeSingle(),
    sb.from('v_welcome_back').select('*').eq('user_id', userId).limit(3),
    sb
      .from('uprm_timeline')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(12),
    sb.from('v_journey_progress').select('*').eq('user_id', userId).maybeSingle(),
    sb
      .from('finance_dishes')
      .select('*')
      .eq('user_id', userId)
      .order('week_start', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb.from('v_daily_cap_usage').select('*').eq('user_id', userId).limit(1).maybeSingle(),
    sb.from('guardian_settings').select('*').eq('user_id', userId).maybeSingle(),
    sb
      .from('guardian_events')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(8),
    sb.from('v_bot_monitor').select('*').eq('user_id', userId).order('slug'),
    sb
      .from('bot_events')
      .select('id, event_type, source, created_at, bot_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(15),
    sb
      .from('assessment_runs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from('legacy_splits')
      .select('*')
      .eq('user_id', userId)
      .order('split_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    ensureJourneyWeek(userId),
  ]);

  const days = journeyPack?.days ?? [];
  const chainDone = days.filter((d) => d.status === 'complete').length;

  let captain = null;
  let tfc = null;
  if (await captainSchemaReady(sb)) {
    const [capRes, walletRes] = await Promise.all([
      sb
        .from('captain_journeys')
        .select('*')
        .eq('user_id', userId)
        .neq('status', 'abandoned')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      sb.from('v_tfc_wallet').select('*').eq('user_id', userId).maybeSingle(),
    ]);
    captain = capRes.data;
    tfc = walletRes.data;
  } else {
    captain = { schema_pending: true, gate: 'backup_before_ddl' };
    tfc = { schema_pending: true };
  }

  const core = {
    ok: true,
    profile: profileRes.data,
    welcome: welcomeRes.data ?? [],
    timeline: timelineRes.data ?? [],
    journey: {
      progress: progressRes.data,
      days,
      chainDone,
    },
    finance: {
      dish: dishRes.data,
      cap: capRes.data?.[0] ?? capRes.data ?? null,
    },
    guardian: {
      settings: guardRes.data,
      events: guardEventsRes.data ?? [],
    },
    bots: botsRes.data ?? [],
    botEvents: botEventsRes.data ?? [],
    assessment: assessRes.data,
    legacy: legacyRes.data,
    paper_mode: true,
    captain,
    tfc: tfc
      ? {
          available_tfc: Number(tfc.available_tfc ?? 0),
          held_tfc: Number(tfc.held_tfc ?? 0),
          total_tfc: Number(tfc.available_tfc ?? 0) + Number(tfc.held_tfc ?? 0),
          currency: tfc.currency ?? 'GBP',
          schema_pending: Boolean(tfc.schema_pending),
        }
      : null,
  };

  return enrichAnalyticalDesk(userId, core, opts);
}

export async function completeJourneyDay(userId, day) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  const pack = await ensureJourneyWeek(userId);
  const { data, error } = await sb.rpc('complete_journey_day', {
    p_user_id: userId,
    p_week_id: pack.week.id,
    p_day: day,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, day: data };
}

export async function updateDisplayName(userId, displayName) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };
  const initials = displayName
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const { error } = await sb
    .from('profiles')
    .update({
      display_name: displayName,
      avatar_initials: initials || 'TF',
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}