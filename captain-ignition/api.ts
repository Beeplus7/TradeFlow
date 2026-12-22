const origin = typeof window !== 'undefined' ? window.location.origin : '';

export function authHeaders(token: string | null): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export async function apiGet<T>(path: string, token: string | null): Promise<T> {
  const r = await fetch(`${origin}${path}`, { headers: authHeaders(token), credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { body: j, status: r.status });
  return j as T;
}

export async function apiPost<T>(path: string, token: string | null, body?: unknown): Promise<T> {
  const r = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: authHeaders(token),
    credentials: 'same-origin',
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { body: j, status: r.status });
  return j as T;
}