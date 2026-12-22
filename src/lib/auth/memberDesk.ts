import type { Session, User } from '@supabase/supabase-js';
import { env } from '../../config/env';

const FLAG = 'tradflow_member_desk';
const TOKEN_KEY = 'tradflow_member_token';

function apiBase(): string {
  const fromEnv = env.apiBaseUrl.replace(/\/$/, '');
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/$/, '');
  }
  return '';
}

/** Wait until member JWT exists (bridge or email login), with retries. */
export async function waitForMemberDeskToken(
  attempts = 25,
  delayMs = 320,
): Promise<string | null> {
  for (let i = 0; i < attempts; i += 1) {
    const existing = readMemberToken();
    if (existing) return existing;
    try {
      await ensureMemberTokenFromSupabase();
    } catch {
      /* retry */
    }
    const next = readMemberToken();
    if (next) return next;
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return readMemberToken();
}

export function readMemberDeskFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

export function writeMemberDeskFlag(on: boolean, token?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (on && token) {
      window.sessionStorage.setItem(FLAG, '1');
      window.sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(FLAG);
      window.sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    /* ignore */
  }
}

export function readMemberToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function memberDeskSession(email: string): Session {
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: email,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    email_confirmed_at: new Date().toISOString(),
    phone: '',
    confirmed_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: 'member-desk', providers: ['member-desk'] },
    user_metadata: { full_name: email.split('@')[0] },
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_anonymous: false,
  } as unknown as User;

  return {
    access_token: 'member-desk',
    refresh_token: 'member-desk',
    expires_in: 60 * 60 * 24,
    expires_at: now + 60 * 60 * 24,
    token_type: 'bearer',
    user,
  };
}

async function memberAuth(
  path: string,
  email: string,
  password: string,
): Promise<{ ok: true; token: string; email: string } | { ok: false; error: string }> {
  const base = apiBase();
  if (!base) {
    return { ok: false, error: 'TradFlow API URL is not configured' };
  }
  try {
    const res = await fetch(`${base}/api/member/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      token?: string;
      email?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.token || !data.email) {
      return { ok: false, error: data.error ?? 'Member auth failed' };
    }
    return { ok: true, token: data.token, email: data.email };
  } catch {
    return { ok: false, error: 'Could not reach TradFlow API' };
  }
}

export function loginMemberOnServer(email: string, password: string) {
  return memberAuth('login', email, password);
}

/** Exchange Supabase access token for TradFlow member desk JWT (UPRM / station APIs). */
export async function bridgeMemberFromSupabase(
  supabaseAccessToken: string,
): Promise<{ ok: true; token: string; email: string } | { ok: false; error: string }> {
  const base = apiBase();
  if (!base || !supabaseAccessToken) {
    return { ok: false, error: 'missing_token' };
  }
  try {
    const res = await fetch(`${base}/api/member/bridge`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${supabaseAccessToken}` },
    });
    const data = (await res.json()) as {
      ok?: boolean;
      token?: string;
      email?: string;
      error?: string;
    };
    if (res.status === 404) {
      return { ok: false, error: 'bridge_not_deployed' };
    }
    if (!res.ok || !data.ok || !data.token || !data.email) {
      return { ok: false, error: data.error ?? 'bridge_failed' };
    }
    return { ok: true, token: data.token, email: data.email };
  } catch {
    return { ok: false, error: 'Could not reach TradFlow API' };
  }
}

type TokenCheck =
  | { kind: 'ok'; email: string }
  | { kind: 'invalid' }
  | { kind: 'unknown' };

/** Distinguish a rejected member JWT from a blip, so a failed check cannot wipe a live session. */
async function inspectMemberToken(token: string): Promise<TokenCheck> {
  const base = apiBase();
  if (!base || !token) return { kind: 'unknown' };
  try {
    const res = await fetch(`${base}/api/member/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { ok?: boolean; email?: string };
    if (res.ok && data.ok && data.email) return { kind: 'ok', email: data.email };
    if (res.status === 401 || res.status === 403) return { kind: 'invalid' };
    return { kind: 'unknown' };
  } catch {
    return { kind: 'unknown' };
  }
}

/** Ensure sessionStorage has member token when parent app uses Supabase auth. */
export async function ensureMemberTokenFromSupabase(): Promise<string | null> {
  if (typeof window === 'undefined') return readMemberToken();
  try {
    const { getSupabase } = await import('../supabase');
    const sb = getSupabase();
    const existing = readMemberToken();
    if (!sb) return existing;
    const { data } = await sb.auth.getSession();
    const access = data.session?.access_token;
    const sessionEmail = data.session?.user?.email?.trim().toLowerCase() || null;
    if (existing) {
      const status = await inspectMemberToken(existing);
      if (status.kind === 'unknown') return existing;
      if (status.kind === 'ok') {
        const tokenEmail = status.email.trim().toLowerCase();
        if (!sessionEmail || tokenEmail === sessionEmail) return existing;
      }
      writeMemberDeskFlag(false);
    }
    if (!access) return readMemberToken();
    const bridged = await bridgeMemberFromSupabase(access);
    if (!bridged.ok) return readMemberToken();
    writeMemberDeskFlag(true, bridged.token);
    return bridged.token;
  } catch {
    return readMemberToken();
  }
}

export function registerMemberOnServer(email: string, password: string) {
  return memberAuth('register', email, password);
}

export async function verifyMemberToken(token: string): Promise<string | null> {
  const base = apiBase();
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/api/member/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { ok?: boolean; email?: string };
    return res.ok && data.ok && data.email ? data.email : null;
  } catch {
    return null;
  }
}

export async function fetchMemberProfile(
  token: string,
): Promise<Record<string, unknown> | null> {
  const base = apiBase();
  if (!base) return null;
  try {
    const res = await fetch(`${base}/api/member/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { ok?: boolean; profile?: Record<string, unknown> };
    return res.ok && data.ok && data.profile ? data.profile : null;
  } catch {
    return null;
  }
}

export async function saveMemberDisplayName(
  token: string,
  displayName: string,
): Promise<boolean> {
  const base = apiBase();
  if (!base) return false;
  try {
    const res = await fetch(`${base}/api/member/display-name`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ display_name: displayName }),
    });
    const data = (await res.json()) as { ok?: boolean };
    return res.ok && Boolean(data.ok);
  } catch {
    return false;
  }
}

export async function saveMemberOnboarding(
  token: string,
  body: Record<string, unknown>,
): Promise<boolean> {
  const base = apiBase();
  if (!base) return false;
  try {
    const res = await fetch(`${base}/api/member/onboarding`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { ok?: boolean };
    return res.ok && Boolean(data.ok);
  } catch {
    return false;
  }
}