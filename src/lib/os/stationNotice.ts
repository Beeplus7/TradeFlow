/** Mailbox copy for a trading-station bot fire. It is not the Captain FIRE button. */
export function displayNotificationTitle(title: string | null | undefined): string {
  const raw = String(title || '').trim();
  if (/^bot fired\b/i.test(raw)) {
    return `Mailbox · station bot (not Captain FIRE): ${raw}`;
  }
  return raw || 'Mailbox';
}
