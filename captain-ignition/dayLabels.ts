const DAY_STAGES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;

const UK_MARKET_CLOSED = new Set([
  '2026-01-01',
  '2026-04-03',
  '2026-04-06',
  '2026-05-04',
  '2026-05-25',
  '2026-08-31',
  '2026-12-25',
  '2026-12-28',
  '2027-01-01',
  '2027-03-26',
  '2027-03-29',
  '2027-05-03',
  '2027-05-31',
  '2027-08-30',
  '2027-12-27',
  '2027-12-28',
]);

export function londonTodayIso(now = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function marketClosedLabel(isoDate: string | null | undefined, market?: string | null): string | null {
  if (!isoDate) return null;
  const key = String(market || '').toLowerCase();
  if (key === 'crypto' || key === 'scan') return null;
  return UK_MARKET_CLOSED.has(isoDate) ? 'Market closed — no deployment' : null;
}

export function nextOpenMessage(
  dayIndex: number,
  dates: Array<string | null | undefined>,
  legacyDate?: string | null,
): string | null {
  if (dayIndex >= 5) return null;
  const openDate = dayIndex >= 4 ? legacyDate : dates[dayIndex + 1];
  if (!openDate) return null;
  if (londonTodayIso() >= openDate) return null;
  const label = dayIndex >= 4 ? 'Legacy' : `Day${dayIndex + 2}`;
  return `${label} opens ${formatWeekdayDate(openDate)}`;
}

export function formatWeekdayDate(isoDate: string): string {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const weekday = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  const day = dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${weekday} ${day}`;
}

export function waitingDateLabel(): string {
  return 'Date set when gate opens';
}

export function waitingApprovalLabel(): string {
  return 'WAITING APPROVAL';
}

export function dayCardLabel(
  index: number,
  dates: Array<string | null | undefined>,
): { title: string; secondary: string } {
  const title = `Day ${index + 1}`;
  const date = dates[index];
  if (!date) return { title, secondary: waitingDateLabel() };
  return { title, secondary: formatWeekdayDate(date) };
}

export function stageDisplay(
  stage: string,
  journey: {
    day1_date?: string | null;
    day2_date?: string | null;
    day3_date?: string | null;
    day4_date?: string | null;
    day5_date?: string | null;
    legacy_date?: string | null;
  } | null,
): string {
  if (stage === 'legacy_uprm') {
    return journey?.legacy_date
      ? `Legacy/Cash-out - ${formatWeekdayDate(journey.legacy_date)}`
      : `Legacy/Cash-out · ${waitingDateLabel()}`;
  }
  const i = DAY_STAGES.indexOf(stage as (typeof DAY_STAGES)[number]);
  if (i < 0) return '';
  const date = journey?.[`day${i + 1}_date` as 'day1_date'];
  return date ? `Day ${i + 1} - ${formatWeekdayDate(date)}` : `Day ${i + 1} · ${waitingDateLabel()}`;
}
