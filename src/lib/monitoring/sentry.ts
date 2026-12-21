/**
 * Optional client Sentry — disabled when EXPO_PUBLIC_SENTRY_DSN is empty.
 * Install @sentry/react-native when enabling (see docs/MONITORING.md).
 */
export function initClientSentry(): void {
  if (typeof window === 'undefined') return;
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;
  /* Wire after owner registers Sentry and adds @sentry/react-native to package.json */
}