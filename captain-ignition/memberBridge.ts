import { useEffect, useState } from 'react';

const TOKEN_KEY = 'tradeflow_member_token';

export function useMemberToken(): string | null {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const apply = (next: string | null) => {
      if (next) setToken(next);
    };

    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'tradeflow_member_auth' && ev.data.token) {
        apply(String(ev.data.token));
        try {
          sessionStorage.setItem(TOKEN_KEY, String(ev.data.token));
        } catch {
          /* ignore */
        }
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === TOKEN_KEY && ev.newValue) apply(ev.newValue);
    };

    apply(readToken());
    window.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    window.parent?.postMessage({ type: 'tradeflow_captain_ready' }, window.location.origin);

    // Poll longer — E2E and late parent postMessage can arrive after first paint.
    const poll = window.setInterval(() => apply(readToken()), 400);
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

function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}