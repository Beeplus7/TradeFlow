const DAY_STAGES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;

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
