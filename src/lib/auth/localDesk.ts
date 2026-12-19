import type { Session, User } from '@supabase/supabase-js';

const FLAG = 'tradflow_local_desk';

/** Local Expo web only — never treat production as a desk bypass. */
export function isLocalDeskHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function readLocalDeskFlag(): boolean {
  if (!isLocalDeskHost()) return false;
  try {
    return window.sessionStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

export function writeLocalDeskFlag(on: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (on && isLocalDeskHost()) {
      window.sessionStorage.setItem(FLAG, '1');
    } else {
      window.sessionStorage.removeItem(FLAG);
    }
  } catch {
    /* ignore quota / private mode */
  }
}

const LOCAL_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'local@tradflow.desk',
  email_confirmed_at: new Date().toISOString(),
  phone: '',
  confirmed_at: new Date().toISOString(),
  last_sign_in_at: new Date().toISOString(),
  app_metadata: { provider: 'local-desk', providers: ['local-desk'] },
  user_metadata: { full_name: 'Local Desk' },
  identities: [],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  is_anonymous: true,
} as unknown as User;

export function localDeskSession(): Session {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: 'local-desk',
    refresh_token: 'local-desk',
    expires_in: 60 * 60 * 24,
    expires_at: now + 60 * 60 * 24,
    token_type: 'bearer',
    user: LOCAL_USER,
  };
}
