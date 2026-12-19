import { assertSupabase } from '../supabase';

export type TimelineEvent = {
  id: string;
  user_id: string;
  event_key: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export async function fetchTimeline(
  userId: string,
  limit = 24,
): Promise<TimelineEvent[]> {
  const supabase = assertSupabase();
  const { data, error } = await supabase
    .from('uprm_timeline')
    .select('id, user_id, event_type, message, metadata, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    event_key: row.event_type,
    payload: { message: row.message, ...(row.metadata as object) },
    created_at: row.created_at,
  }));
}

export async function pushTimeline(
  userId: string,
  eventKey: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const supabase = assertSupabase();
  await supabase.from('uprm_timeline').insert({
    user_id: userId,
    event_type: eventKey,
    message: String(payload.message ?? eventKey),
    metadata: payload,
  });
}