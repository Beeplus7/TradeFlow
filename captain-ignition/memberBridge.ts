import { useEffect, useState } from 'react';
import { applyFrameMessage } from '../src/lib/auth/memberSession.mjs';

const TOKEN_KEY = 'tradeflow_member_token';

function askParentForToken() {
  try {
    window.parent?.postMessage({ type: 'tradeflow_captain_ready' }, window.location.origin);
  } catch {
    /* parent origin not ready */
  }
}

/** Resolve a member JWT that may arrive after the first click. */
export function waitForMemberToken(timeoutMs = 6000): Promise<string | null> {
  const immediate = readToken();
  if (immediate) return Promise.resolve(immediate);
  askParentForToken();
  return new Promise((resolve) => {
    const started = Date.now();
    const poll = window.setInterval(() => {
      const next = readToken();
      if (next) {
        window.clearInterval(poll);
        resolve(next);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        window.clearInterval(poll);
        resolve(null);
      }
    }, 200);
  });
}

export function useMemberToken(): string | null {
  const [token, setToken] = useState<string | null>(() => readToken());

  useEffect(() => {
    const apply = (next: string | null) => {
      if (next) setToken(next);
    };

    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradflow_member_signout') {
        applyFrameMessage(ev.data, window.sessionStorage);
        setToken(null);
        return;
      }
      let effect: 'set' | 'clear' | 'ignore' = 'ignore';
      try {
        effect = applyFrameMessage(ev.data, window.sessionStorage);
      } catch {
        return;
      }
      if (effect === 'clear') {
        setToken(null);
        return;
      }
      if (effect === 'set') apply(readToken());
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === TOKEN_KEY && ev.newValue) apply(ev.newValue);
    };

    apply(readToken());
    window.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    askParentForToken();

    // A single postMessage is easy to miss: the parent listener is often
    // attached after this frame's first paint, and the 30s poll then stops
    // before the member JWT is written. Keep asking for the life of the page.
    const poll = window.setInterval(() => {
      const next = readToken();
      if (next) apply(next);
      else askParentForToken();
    }, 1000);

    return () => {
      window.removeEventListener('message', onMsg);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(poll);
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
