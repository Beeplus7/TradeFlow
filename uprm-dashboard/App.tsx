import { useEffect, useState } from 'react';
import AnalyticalView from './AnalyticalView';
import { useAnalyticalDesk } from './useAnalyticalDesk';

const MEMBER_TOKEN_KEY = 'tradflow_member_token';

function readStoredMemberToken(): string | null {
  try {
    return sessionStorage.getItem(MEMBER_TOKEN_KEY);
  } catch {
    return null;
  }
}

export default function App() {
  const [token, setToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? readStoredMemberToken() : null,
  );

  useEffect(() => {
    const apply = (next: string | null) => {
      if (next) setToken(next);
    };

    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'tradeflow_member_auth' && ev.data.token) {
        apply(String(ev.data.token));
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === MEMBER_TOKEN_KEY && ev.newValue) apply(ev.newValue);
    };

    apply(readStoredMemberToken());
    window.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    window.parent?.postMessage({ type: 'tradeflow_uprm_ready' }, window.location.origin);

    const poll = window.setInterval(() => {
      if (readStoredMemberToken()) apply(readStoredMemberToken());
    }, 400);
    const stopPoll = window.setTimeout(() => window.clearInterval(poll), 12_000);

    return () => {
      window.removeEventListener('message', onMsg);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(poll);
      window.clearTimeout(stopPoll);
    };
  }, []);

  const desk = useAnalyticalDesk(token);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'tradeflow_pad_refresh') desk.retry();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [desk.retry]);

  if (!token) {
    const standalone = typeof window !== 'undefined' && window.parent === window;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--navy)] px-6 text-center text-[var(--ink)]">
        <p className="max-w-md text-sm font-semibold text-[var(--muted)]">
          {standalone
            ? 'Sign in to TradeFlow OS to open Analytical UPRM.'
            : 'Sign in on TradeFlow OS — member session required for Analytical UPRM.'}
        </p>
        {standalone ? (
          <a
            href="/app/login"
            className="rounded-lg bg-[var(--gold)] px-5 py-2.5 text-sm font-extrabold text-[#14100A] no-underline"
          >
            Sign in → TradeFlow OS
          </a>
        ) : (
          <p className="max-w-sm text-xs text-[var(--muted)]">
            Use the parent tab at{' '}
            <a href="/app/login" className="font-bold text-[var(--gold)]">
              /app/login
            </a>{' '}
            if you are not already signed in.
          </p>
        )}
      </div>
    );
  }

  if (desk.loading && !desk.desk) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--navy)] text-[var(--gold)]">
        <p className="font-cond text-lg font-bold tracking-wide">Loading UPRM desk…</p>
      </div>
    );
  }

  if (desk.error && !desk.desk) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--navy)] px-6 text-[var(--ink)]">
        <p className="text-sm font-bold text-[var(--red)]">{desk.error}</p>
        <button
          type="button"
          onClick={() => desk.retry()}
          className="rounded-lg bg-[var(--gold)] px-4 py-2 text-sm font-extrabold text-[#14100A]"
        >
          Retry
        </button>
      </div>
    );
  }

  return <AnalyticalView desk={desk} production memberToken={token} />;
}