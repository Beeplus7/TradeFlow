/** Optional Sentry for API — no-op when SENTRY_DSN unset or package missing. */

let started = false;

export async function initApiSentry() {
  if (started) return;
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  try {
    const Sentry = await import('@sentry/node');
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV || 'development',
      tracesSampleRate: 0.1,
    });
    started = true;
  } catch {
    /* @sentry/node not installed — safe no-op */
  }
}

export function captureApiException(err, context = {}) {
  if (!started) return;
  import('@sentry/node')
    .then((Sentry) => {
      Sentry.captureException(err, { extra: context });
    })
    .catch(() => {});
}