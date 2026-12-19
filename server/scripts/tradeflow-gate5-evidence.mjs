/**
 * Gate 5 evidence: display_name change + journey chain (service role, no secrets printed).
 */
import 'dotenv/config';
import { getServiceSupabase } from '../supabaseAdmin.mjs';
import { loadUpRmDesk, updateDisplayName } from '../uprmDesk.mjs';

const sb = getServiceSupabase();
const stamp = Date.now();
const email = `gate5-${stamp}@tradflow.test`;
const password = `Tf!${stamp}G5`;

const { data: u } = await sb.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
const userId = u.user.id;

await updateDisplayName(userId, 'Evidence Trader');
let desk = await loadUpRmDesk(userId);
const name1 = desk.profile?.display_name;

await updateDisplayName(userId, 'Renamed Captain');
desk = await loadUpRmDesk(userId);
const name2 = desk.profile?.display_name;
const initials = desk.profile?.avatar_initials;

const { data: week } = await sb
  .from('journey_weeks')
  .select('id')
  .eq('user_id', userId)
  .order('week_start', { ascending: false })
  .limit(1)
  .single();
const weekId = week.id;

const tueBefore = await sb.rpc('complete_journey_day', {
  p_user_id: userId,
  p_week_id: weekId,
  p_day: 'tue',
});
const monFirst = await sb.rpc('complete_journey_day', {
  p_user_id: userId,
  p_week_id: weekId,
  p_day: 'mon',
});
desk = await loadUpRmDesk(userId);
const monRow = desk.journey.days.find((d) => d.day === 'mon');
const tueRow = desk.journey.days.find((d) => d.day === 'tue');

console.log(
  JSON.stringify(
    {
      display_name_before: name1,
      display_name_after: name2,
      avatar_initials: initials,
      tue_before_mon_error: tueBefore.error?.message ?? null,
      mon_complete_ok: !monFirst.error,
      mon_status: monRow?.status,
      tue_status_after_mon: tueRow?.status,
      dish_total: desk.finance.dish?.total_gbp,
      bots_count: desk.bots?.length,
    },
    null,
    2,
  ),
);