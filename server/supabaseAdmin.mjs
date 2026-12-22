import { createClient } from '@supabase/supabase-js';

let admin = null;

export function supabaseConfigured() {
  return Boolean(supabaseUrl() && serviceKey());
}

function supabaseUrl() {
  return (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.EXPO_PUBLIC_SUPABASE_URL ||
    ''
  ).replace(/\/$/, '');
}

function serviceKey() {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  );
}

/** Service-role client — server only, never expose to browser. */
export function getServiceSupabase() {
  if (!supabaseConfigured()) return null;
  if (!admin) {
    admin = createClient(supabaseUrl(), serviceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

export async function verifySupabasePassword(email, password) {
  const url = supabaseUrl();
  const anon =
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';
  if (!url || !anon || !email || !password) return false;
  const client = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email: String(email).trim().toLowerCase(),
    password,
  });
  return !error;
}

/** Create or resolve auth.users id for member-desk email (password kept in member JSON). */
export async function ensureAuthUser(email, password, metadata = {}) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured' };

  const normalized = email.trim().toLowerCase();

  const { data: listed, error: listErr } = await sb.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listErr) {
    return { ok: false, error: listErr.message };
  }

  const existing = listed.users.find(
    (u) => u.email?.toLowerCase() === normalized,
  );
  if (existing) {
    await syncProfileRow(existing.id, metadata);
    await seedBots(existing.id);
    return { ok: true, userId: existing.id, created: false };
  }

  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email: normalized,
    password: password || undefined,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (createErr || !created.user) {
    return { ok: false, error: createErr?.message || 'create_failed' };
  }

  await syncProfileRow(created.user.id, metadata);
  await seedBots(created.user.id);
  return { ok: true, userId: created.user.id, created: true };
}

async function syncProfileRow(userId, metadata) {
  const sb = getServiceSupabase();
  if (!sb) return;
  const patch = {
    id: userId,
    display_name: metadata.display_name ?? null,
    onboarding_complete: Boolean(metadata.onboarding_complete),
    risk_profile: metadata.risk_profile ?? null,
    risk_pct: metadata.risk_pct ?? null,
    updated_at: new Date().toISOString(),
  };
  await sb.from('profiles').upsert(patch);
}

async function seedBots(userId) {
  const sb = getServiceSupabase();
  if (!sb) return;
  try {
    await sb.rpc('seed_user_bots', { p_user_id: userId });
  } catch {
    try {
      await sb.rpc('seed_member_bots', { p_user: userId });
    } catch {
      /* legacy */
    }
  }
}

export async function upsertProfileForUser(userId, fields) {
  const sb = getServiceSupabase();
  if (!sb || !userId) return;
  await sb
    .from('profiles')
    .upsert({
      id: userId,
      ...fields,
      updated_at: new Date().toISOString(),
    });
}