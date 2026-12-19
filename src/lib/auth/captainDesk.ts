import type { Session, User } from '@supabase/supabase-js';
import { env } from '../../config/env';

const FLAG = 'tradflow_captain_desk';
const TOKEN_KEY = 'tradflow_captain_token';

export function apiBase(): string {
  const base = env.apiBaseUrl.replace(/\/$/, '');
  return base || '';
}

export function readCaptainDeskFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

export function writeCaptainDeskFlag(on: boolean, token?: string): void {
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

export function readCaptainToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

const CAPTAIN_USER = {
  id: '00000000-0000-0000-0000-000000000002',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'captain@tradflow.desk',
  email_confirmed_at: new Date().toISOString(),
  phone: '',
  confirmed_at: new Date().toISOString(),
  last_sign_in_at: new Date().toISOString(),
  app_metadata: { provider: 'captain-desk', providers: ['captain-desk'] },
  user_metadata: { full_name: 'Captain' },
  identities: [],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  is_anonymous: false,
} as unknown as User;

export function captainDeskSession(): Session {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: 'captain-desk',
    refresh_token: 'captain-desk',
    expires_in: 60 * 60 * 24,
    expires_at: now + 60 * 60 * 24,
    token_type: 'bearer',
    user: CAPTAIN_USER,
  };
}

export async function loginCaptainOnServer(
  password: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const base = apiBase();
  if (!base) {
    return { ok: false, error: 'API base URL is not configured' };
  }
  try {
    const res = await fetch(`${base}/api/captain/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      token?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.token) {
      return { ok: false, error: data.error ?? 'Captain login failed' };
    }
    return { ok: true, token: data.token };
  } catch {
    return { ok: false, error: 'Could not reach TradFlow API on VPS' };
  }
}

export async function verifyCaptainToken(token: string): Promise<boolean> {
  const base = apiBase();
  if (!base || !token) return false;
  try {
    const res = await fetch(`${base}/api/captain/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { ok?: boolean };
    return res.ok && Boolean(data.ok);
  } catch {
    return false;
  }
}