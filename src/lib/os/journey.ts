import { assertSupabase } from '../supabase';
import { currentWeekStart } from '../week';
import type { DayKey } from './flowChain';
import type { Journey } from '../../types/db';

function mapDaysToJourney(
  userId: string,
  weekStart: string,
  weekId: string,
  days: { day: string; status: string }[],
  goScore: number | null,
): Journey {
  const by = Object.fromEntries(days.map((d) => [d.day, d]));
  const done = (d: DayKey) => by[d]?.status === 'complete';
  return {
    id: weekId,
    user_id: userId,
    week_start: weekStart,
    mon_done: done('mon'),
    tue_done: done('tue'),
    wed_done: done('wed'),
    thu_done: done('thu'),
    fri_done: done('fri'),
    go_score: goScore,
    created_at: new Date().toISOString(),
  };
}

async function latestGoScore(userId: string): Promise<number | null> {
  const supabase = assertSupabase();
  const { data } = await supabase
    .from('assessment_runs')
    .select('score_pct')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.score_pct != null ? Number(data.score_pct) : null;
}

async function ensureWeekRows(userId: string) {
  const supabase = assertSupabase();
  const week = currentWeekStart();
  let { data: weekRow, error } = await supabase
    .from('journey_weeks')
    .select('*')
    .eq('user_id', userId)
    .eq('week_start', week)
    .maybeSingle();
  if (error) throw error;

  if (!weekRow) {
    const ins = await supabase
      .from('journey_weeks')
      .insert({
        user_id: userId,
        week_start: week,
        current_day: 'mon',
        status: 'current',
      })
      .select('*')
      .single();
    if (ins.error) throw ins.error;
    weekRow = ins.data;
  }

  const { data: existingDays } = await supabase
    .from('journey_days')
    .select('*')
    .eq('journey_week_id', weekRow.id);

  const order: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const tasks: Record<DayKey, string> = {
    mon: 'Assessment GO',
    tue: 'EliteFlow',
    wed: 'Simulator PAPER £5',
    thu: 'Execute PAPER cap',
    fri: 'Legacy split',
  };

  if ((existingDays ?? []).length < 5) {
    for (let i = 0; i < order.length; i += 1) {
      const day = order[i];
      await supabase.from('journey_days').upsert(
        {
          user_id: userId,
          journey_week_id: weekRow.id,
          day,
          task: tasks[day],
          status: i === 0 ? 'current' : 'locked',
        },
        { onConflict: 'journey_week_id,day' },
      );
    }
  }

  const { data: days, error: daysErr } = await supabase
    .from('journey_days')
    .select('day, status')
    .eq('journey_week_id', weekRow.id);
  if (daysErr) throw daysErr;
  return { weekRow, days: days ?? [] };
}

export async function ensureWeekJourney(userId: string): Promise<Journey> {
  const { weekRow, days } = await ensureWeekRows(userId);
  const go = await latestGoScore(userId);
  return mapDaysToJourney(userId, weekRow.week_start, weekRow.id, days, go);
}

export async function markDayDone(
  userId: string,
  day: DayKey,
): Promise<Journey> {
  const supabase = assertSupabase();
  const { weekRow } = await ensureWeekRows(userId);
  const { error } = await supabase.rpc('complete_journey_day', {
    p_user_id: userId,
    p_week_id: weekRow.id,
    p_day: day,
  });
  if (error) throw error;
  return ensureWeekJourney(userId);
}