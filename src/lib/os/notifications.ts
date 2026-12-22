import { readMemberToken } from '../auth/memberDesk';
import { env } from '../../config/env';

function apiBase(): string {
  const fromEnv = env.apiBaseUrl.replace(/\/$/, '');
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/$/, '');
  }
  return '';
}

export type MemberNotification = {
  id: string;
  category: 'payment' | 'trading' | 'journey' | 'system' | string;
  title: string;
  body: string;
  href?: string | null;
  read_at?: string | null;
  email_status?: string;
  created_at: string;
  metadata?: Record<string, unknown>;
};

async function authFetch(path: string, init?: RequestInit) {
  const token = readMemberToken();
  if (!token) throw new Error('Sign in required');
  const base = apiBase();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

export async function fetchNotifications(opts?: { unreadOnly?: boolean }) {
  const q = opts?.unreadOnly ? '?unread=1&limit=50' : '?limit=50';
  return authFetch(`/api/notifications${q}`) as Promise<{
    ok: boolean;
    items: MemberNotification[];
    unread: number;
  }>;
}

export async function markNotificationRead(id: string) {
  return authFetch(`/api/notifications/${id}/read`, { method: 'POST' });
}

export async function markAllNotificationsRead() {
  return authFetch('/api/notifications/read-all', { method: 'POST' });
}

export async function fetchCheckoutSessionStatus(sessionId: string) {
  return authFetch(`/api/tfc/checkout-session/${encodeURIComponent(sessionId)}`);
}
