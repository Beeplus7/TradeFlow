/**
 * Admin Command OS auth — captain token OR member email allowlist.
 * Env emails are bootstrap owners. Extra admins live in system_settings.
 * Never hardcode passwords. No secrets returned.
 */
import { verifyCaptainToken } from './captainAuth.mjs';
import { verifyMemberToken } from './memberStore.mjs';
import { getServiceSupabase } from './supabaseAdmin.mjs';

let cachedDbEmails = [];
let cacheAt = 0;
const CACHE_MS = 15_000;

function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

export function envAdminEmails() {
  const raw =
    process.env.TRADEFLOW_ADMIN_EMAILS ||
    process.env.TRADEFLOW_ADMIN_EMAIL ||
    '';
  return [
    ...new Set(
      raw
        .split(/[,;\s]+/)
        .map((e) => normalizeEmail(e))
        .filter(Boolean),
    ),
  ];
}

export async function loadDbAdminEmails() {
  const now = Date.now();
  if (now - cacheAt < CACHE_MS) return cachedDbEmails;
  const sb = getServiceSupabase();
  if (!sb) {
    cachedDbEmails = [];
    cacheAt = now;
    return cachedDbEmails;
  }
  const { data } = await sb
    .from('system_settings')
    .select('value')
    .eq('key', 'admin_emails')
    .maybeSingle();
  const list = Array.isArray(data?.value?.emails) ? data.value.emails : [];
  cachedDbEmails = [...new Set(list.map((e) => normalizeEmail(e)).filter(Boolean))];
  cacheAt = now;
  return cachedDbEmails;
}

export function invalidateAdminEmailCache() {
  cacheAt = 0;
}

export async function listAdminEmails() {
  const db = await loadDbAdminEmails();
  return [...new Set([...envAdminEmails(), ...db])];
}

export function adminEmailsConfigured() {
  return envAdminEmails().length > 0 || cachedDbEmails.length > 0;
}

export async function isAdminEmail(email) {
  const needle = normalizeEmail(email);
  if (!needle) return false;
  const list = await listAdminEmails();
  return list.includes(needle);
}

export async function saveDbAdminEmails(emails, updatedBy) {
  const sb = getServiceSupabase();
  if (!sb) return { ok: false, error: 'supabase_not_configured', status: 503 };
  const cleaned = [...new Set((emails || []).map((e) => normalizeEmail(e)).filter(Boolean))];
  const { error } = await sb.from('system_settings').upsert({
    key: 'admin_emails',
    value: { emails: cleaned },
    updated_by: updatedBy || null,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: error.message };
  invalidateAdminEmailCache();
  return { ok: true, emails: cleaned };
}

/**
 * Resolve admin from Authorization Bearer.
 * @returns {Promise<{ ok:true, email:string, mode:'captain'|'member' } | { ok:false, status:number, error:string }>}
 */
export async function resolveAdmin(authToken) {
  if (!authToken) {
    return { ok: false, status: 401, error: 'unauthenticated' };
  }
  if (verifyCaptainToken(authToken)) {
    const email =
      (process.env.TRADEFLOW_CAPTAIN_EMAIL || '').trim().toLowerCase() ||
      envAdminEmails()[0] ||
      'captain@tradflow.online';
    return { ok: true, email, mode: 'captain' };
  }
  const memberEmail = verifyMemberToken(authToken);
  if (!memberEmail) {
    return { ok: false, status: 401, error: 'unauthenticated' };
  }
  if (!(await isAdminEmail(memberEmail))) {
    return { ok: false, status: 403, error: 'admin_required' };
  }
  return { ok: true, email: memberEmail, mode: 'member' };
}
