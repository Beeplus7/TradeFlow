/**
 * Phase 7–8: RLS two-user + signup/bots/fire/kill/go-live (local run, no secret print).
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { getServiceSupabase } from '../supabaseAdmin.mjs';

const url =
  process.env.SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishable =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !publishable) {
  console.error('BLOCKED: missing SUPABASE_URL or publishable key env names');
  process.exit(2);
}

const admin = getServiceSupabase();
const stamp = Date.now();
const emailA = `rls-a-${stamp}@tradflow.test`;
const emailB = `rls-b-${stamp}@tradflow.test`;
const emailFresh = `signup-${stamp}@tradflow.test`;
const password = `Tf!${stamp}Z9`;

function clientFor() {
  return createClient(url, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function createUser(email) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw new Error(`createUser ${email}: ${error.message}`);
  return data.user.id;
}

async function signIn(email) {
  const c = clientFor();
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`signIn ${email}: ${error.message}`);
  return c;
}

async function rlsTable(client, table, userBId) {
  const col = table === 'profiles' ? 'id' : 'user_id';
  const sel = await client.from(table).select('id').eq(col, userBId).limit(1);
  const upd = await client
    .from(table)
    .update({ updated_at: new Date().toISOString() })
    .eq(col, userBId);
  const del = await client.from(table).delete().eq(col, userBId);
  return {
    table,
    select_count: sel.data?.length ?? 0,
    select_err: sel.error?.message ?? null,
    update_err: upd.error?.message ?? null,
    delete_err: del.error?.message ?? null,
    pass: (sel.data?.length ?? 0) === 0 && !sel.error,
  };
}

async function main() {
  console.log('=== PHASE 7: TWO-USER RLS ===');
  const idA = await createUser(emailA);
  const idB = await createUser(emailB);
  await admin.rpc('seed_user_bots', { p_user_id: idA });
  await admin.rpc('seed_user_bots', { p_user_id: idB });
  await admin.from('finance_dishes').upsert({
    user_id: idB,
    week_start: '2026-12-15',
    total_gbp: 50,
    simulator_gbp: 5,
    live_gbp: 35,
    daily_cap_gbp: 7,
    safety_gbp: 10,
  });

  const clientA = await signIn(emailA);
  const tables = [
    'profiles',
    'uprm_timeline',
    'finance_dishes',
    'journey_days',
    'bots',
    'subscriptions',
  ];
  for (const t of tables) {
    const r = await rlsTable(clientA, t, idB);
    console.log(JSON.stringify(r));
  }

  const eliteRead = await clientA.from('elite_wallets').select('id').limit(1);
  const eliteInsert = await clientA.from('elite_wallets').insert({
    slug: 'test-forbidden',
    label: 'x',
    wallet_address: '0x0',
    rank: 999,
  });
  console.log(
    JSON.stringify({
      elite_read_ok: !eliteRead.error,
      elite_read_count: eliteRead.data?.length ?? 0,
      elite_insert_err: eliteInsert.error?.message ?? null,
      elite_insert_pass: Boolean(eliteInsert.error),
    }),
  );

  console.log('=== PHASE 8: SIGNUP + BOTS ===');
  const freshId = await createUser(emailFresh);
  const { count: profileCount } = await admin
    .from('profiles')
    .select('*', { count: 'exact', head: true })
    .eq('id', freshId);
  const { count: guardCount } = await admin
    .from('guardian_settings')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', freshId);
  const { data: bots } = await admin
    .from('bots')
    .select('slug,status')
    .eq('user_id', freshId)
    .order('slug');
  console.log(
    JSON.stringify({
      fresh_user: emailFresh,
      profile_count: profileCount,
      guardian_settings_count: guardCount,
      bot_slugs: (bots ?? []).map((b) => b.slug),
      bot_count: bots?.length ?? 0,
    }),
  );

  const { error: fireErr } = await admin.rpc('fire_bot', {
    p_user_id: freshId,
    p_slug: 'eyes-boat',
    p_source: 'api',
  });
  if (fireErr) console.log(JSON.stringify({ fire_error: fireErr.message }));
  const { data: eyesAfter } = await admin
    .from('bots')
    .select('fired_count,slug')
    .eq('user_id', freshId)
    .eq('slug', 'eyes-boat')
    .single();
  const { count: fireEvents } = await admin
    .from('bot_events')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', freshId)
    .eq('event_type', 'fire');
  console.log(JSON.stringify({ eyes_fired_count: eyesAfter?.fired_count, fire_events: fireEvents }));

  await admin.rpc('kill_switch', { p_user_id: freshId, p_reason: 'verify' });
  const { data: afterKill } = await admin
    .from('bots')
    .select('slug,status')
    .eq('user_id', freshId);
  console.log(
    JSON.stringify({
      after_kill: afterKill,
      guardian_armed: afterKill?.find((b) => b.slug === 'guardian')?.status === 'armed',
      others_paused: afterKill
        ?.filter((b) => b.slug !== 'guardian')
        .every((b) => b.status === 'paused'),
    }),
  );

  await admin.rpc('go_live', { p_user_id: freshId });
  const { data: session } = await admin
    .from('station_sessions')
    .select('mode,ended_at')
    .eq('user_id', freshId)
    .is('ended_at', null)
    .maybeSingle();
  const { data: afterLive } = await admin
    .from('bots')
    .select('slug,status')
    .eq('user_id', freshId);
  console.log(
    JSON.stringify({
      live_session_mode: session?.mode,
      after_go_live: afterLive,
    }),
  );
}

main().catch((e) => {
  console.error('FAILED', e.message);
  process.exit(1);
});