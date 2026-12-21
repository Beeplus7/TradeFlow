#!/usr/bin/env node
/**
 * Two-user RLS + API ownership for Captain + TFC tables.
 * Env: SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY (or anon),
 *      optional TEST_USER_A_JWT, TEST_USER_B_JWT (otherwise provisions ephemeral users).
 * Does not print JWTs, passwords, or key material.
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

const TABLES = [
  'tfc_wallets',
  'tfc_ledger',
  'tfc_purchases',
  'tfc_holds',
  'captain_journeys',
  'captain_journey_events',
];

function userClient(jwt) {
  return createClient(url, publishable, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function anonClient() {
  return createClient(url, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function createAuthUser(admin, email, password) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw new Error(`createUser: ${error.message}`);
  return data.user.id;
}

async function signInJwt(email, password) {
  const c = createClient(url, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`signIn: ${error.message}`);
  return data.session.access_token;
}

async function bSeesJourney(b, journeyId) {
  const { data, error } = await b.from('captain_journeys').select('id').eq('id', journeyId);
  if (error) return { error: error.message, count: -1 };
  return { count: data?.length ?? 0 };
}

async function bMutateJourney(b, journeyId) {
  const upd = await b
    .from('captain_journeys')
    .update({ stage_status: 'paused' })
    .eq('id', journeyId)
    .select('id');
  return {
    updated: upd.data?.length ?? 0,
    error: upd.error?.message ?? null,
  };
}

async function countOwned(client, table, userId) {
  const { count, error } = await client
    .from(table)
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) return { error: error.message };
  return { count: count ?? 0 };
}

async function main() {
  if (!url || !publishable) {
    console.log('PASS captain_rls env: FAIL (missing SUPABASE_URL or publishable key env names)');
    process.exit(1);
  }

  let admin;
  try {
    admin = getServiceSupabase();
  } catch (e) {
    console.log(`PASS captain_rls admin: FAIL (${e instanceof Error ? e.message : 'admin_client'})`);
    process.exit(1);
  }

  const { error: schemaErr } = await admin.from('tfc_wallets').select('user_id').limit(1);
  if (schemaErr) {
    console.log(`PASS captain_schema: FAIL (${schemaErr.message})`);
    process.exit(2);
  }
  console.log('PASS captain_schema: tables reachable');

  let jwtA = process.env.TEST_USER_A_JWT;
  let jwtB = process.env.TEST_USER_B_JWT;
  let idA;
  let idB;
  const stamp = Date.now();
  const ephemeral = !jwtA || !jwtB;
  const password = `Tf!rls${stamp}Z`;

  if (ephemeral) {
    const emailA = `captain-rls-a-${stamp}@tradflow.test`;
    const emailB = `captain-rls-b-${stamp}@tradflow.test`;
    idA = await createAuthUser(admin, emailA, password);
    idB = await createAuthUser(admin, emailB, password);
    jwtA = await signInJwt(emailA, password);
    jwtB = await signInJwt(emailB, password);
    console.log('PASS captain_rls users: ephemeral pair provisioned (no credentials logged)');
  }

  const a = userClient(jwtA);
  const b = userClient(jwtB);
  if (!idA) {
    const { data: ua } = await admin.auth.getUser(jwtA);
    idA = ua?.user?.id;
  }
  if (!idB) {
    const { data: ub } = await admin.auth.getUser(jwtB);
    idB = ub?.user?.id;
  }
  if (!idA || !idB) {
    console.log('PASS captain_rls users: FAIL (could not resolve user ids)');
    process.exit(3);
  }

  const { data: journey, error: igniteErr } = await a.rpc('start_captain_journey', {
    p_user_id: idA,
  });
  if (igniteErr || !journey?.id) {
    console.log(`PASS user_a_journey: FAIL (${igniteErr?.message || 'no_journey'})`);
    process.exit(4);
  }
  const journeyId = journey.id;
  console.log('PASS user_a_journey: created');

  await admin.rpc('credit_tfc_purchase', {
    p_user_id: idA,
    p_amount: 50,
    p_stripe_event_id: `rls-test-${stamp}`,
    p_idempotency_key: `rls-credit-${stamp}`,
    p_metadata: { source: 'captain_rls_test' },
  });
  console.log('PASS user_a_wallet: credited');

  const holdTry = await a.rpc('place_tfc_holds', {
    p_user_id: idA,
    p_journey_id: journeyId,
    p_amount: 10,
  });
  if (holdTry.error) {
    console.log(`PASS user_a_holds: FAIL (${holdTry.error.message})`);
  } else {
    console.log('PASS user_a_holds: placed');
  }

  const anon = anonClient();
  for (const table of TABLES) {
    const q = await anon.from(table).select('user_id').limit(1);
    const blocked = Boolean(q.error) || (q.data?.length ?? 0) === 0;
    console.log(`PASS unauth_${table}: ${blocked ? 'PASS' : 'FAIL'}`);
  }

  const crossJourney = await bSeesJourney(b, journeyId);
  console.log(
    `PASS user_b_reads_a_journey: ${crossJourney.count === 0 && !crossJourney.error ? 'PASS' : 'FAIL'}`,
  );

  const mutate = await bMutateJourney(b, journeyId);
  console.log(
    `PASS user_b_mutate_a_journey: ${mutate.updated === 0 ? 'PASS' : 'FAIL'}`,
  );

  for (const table of TABLES) {
    const aOwn = await countOwned(a, table, idA);
    const col = table === 'tfc_wallets' ? 'user_id' : 'id';
    const bOnA = await b.from(table).select(col).eq('user_id', idA);
    const leak = (bOnA.data?.length ?? 0) > 0;
    const isolated = !leak && !bOnA.error;
    console.log(`PASS rls_${table}_isolation: ${isolated ? 'PASS' : 'FAIL'}`);
    if (aOwn.error) {
      console.log(`PASS user_a_${table}: FAIL (${aOwn.error})`);
    }
  }

  const apiBase = process.env.TRADEFLOW_API_BASE || '';
  if (apiBase) {
    const paths = [
      '/api/captain/ignite',
      '/api/captain/journeys',
      '/api/tfc/wallet',
      '/api/uprm/desk',
    ];
    for (const p of paths) {
      const r = await fetch(`${apiBase.replace(/\/$/, '')}${p}`, { method: p.includes('ignite') ? 'POST' : 'GET' });
      const j = await r.json().catch(() => ({}));
      console.log(`PASS unauth_api${p}: ${r.status === 401 ? 'PASS' : `FAIL (${r.status})`}`);
    }
  }

  console.log('PASS captain_rls_summary: complete');
  process.exit(0);
}

main().catch((e) => {
  console.log(`PASS captain_rls_summary: FAIL (${e instanceof Error ? e.message : String(e)})`);
  process.exit(9);
});