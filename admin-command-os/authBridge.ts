import { useEffect, useState } from 'react';

const TOKEN_KEY = 'tradeflow_admin_token';

export function getAdminToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function useAdminToken(): string | null {
  const [token, setToken] = useState<string | null>(() => getAdminToken());

  useEffect(() => {
    const apply = (next: string | null) => {
      if (next) setToken(next);
    };

    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'tradflow_admin_auth' && ev.data.token) {
        const t = String(ev.data.token);
        apply(t);
        try {
          sessionStorage.setItem(TOKEN_KEY, t);
        } catch {
          /* ignore */
        }
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === TOKEN_KEY && ev.newValue) apply(ev.newValue);
    };

    apply(getAdminToken());
    window.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    window.parent?.postMessage({ type: 'tradflow_admin_ready' }, window.location.origin);

    const poll = window.setInterval(() => apply(getAdminToken()), 400);
    const stop = window.setTimeout(() => window.clearInterval(poll), 30_000);

    return () => {
      window.removeEventListener('message', onMsg);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(poll);
      window.clearTimeout(stop);
    };
  }, []);

  return token;
}
