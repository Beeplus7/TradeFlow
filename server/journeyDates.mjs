/** Day 1-5 dates anchored to gate approval in Europe/London. */

export const DAY_CUTOFF_HOUR = 16;
export const DAY_STAGES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

export function londonParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    weekday: parts.weekday,
    iso: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function addCalendarDays(isoDate, days) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayUtc(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** England/Wales bank holidays that close cash indices and most FX desks. */
export const UK_MARKET_CLOSED = new Set([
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

export function isUkMarketClosed(isoDate) {
  return UK_MARKET_CLOSED.has(String(isoDate || ''));
}

export function isValidTradingDay(isoDate, market) {
  const key = String(market || 'crypto').toLowerCase();
  if (key === 'crypto' || key === 'scan') return true;
  const dow = weekdayUtc(isoDate);
  if (dow === 0 || dow === 6) return false;
  return !isUkMarketClosed(isoDate);
}

export function marketClosedLabel(isoDate, market) {
  if (!isoDate) return null;
  const key = String(market || '').toLowerCase();
  if (key === 'crypto' || key === 'scan') return null;
  if (isUkMarketClosed(isoDate)) return 'Market closed — no deployment';
  return null;
}

export function journeyClock(now) {
  if (now instanceof Date && !Number.isNaN(now.getTime())) return now;
  if (typeof now === 'string' && now) {
    const parsed = new Date(now);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (process.env.NODE_ENV !== 'production' && process.env.TRADEFLOW_TEST_CLOCK) {
    const parsed = new Date(process.env.TRADEFLOW_TEST_CLOCK);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function londonTodayIso(now) {
  return londonParts(journeyClock(now)).iso;
}

const NEXT_LIVE_STAGE = {
  monday: 'tuesday',
  tuesday: 'wednesday',
  wednesday: 'thursday',
  thursday: 'friday',
  friday: 'legacy_uprm',
};

export function nextLiveStage(stage) {
  return NEXT_LIVE_STAGE[String(stage || '')] || null;
}

export function liveAdvanceGate(journey, targetStage, now) {
  const current = String(journey?.current_stage || '');
  const expected = nextLiveStage(current);
  if (!expected) {
    return { ok: false, error: 'not_on_live_day', message: 'Journey is not on a live Day 1-5 stage.' };
  }
  if (String(targetStage || '') !== expected) {
    return { ok: false, error: 'invalid_advance', message: 'Live journey advances one dated day at a time.' };
  }
  const openDate = dateForStage(journey, expected);
  if (!openDate) {
    return { ok: false, error: 'dates_missing', message: 'Day dates are not written yet.' };
  }
  const today = londonTodayIso(now);
  if (today < openDate) {
    const n = dayNumberForStage(expected);
    const label = expected === 'legacy_uprm' ? 'Legacy' : `Day${n}`;
    return {
      ok: false,
      error: 'day_not_open',
      message: `${label} opens ${formatWeekdayDate(openDate)}`,
      opens_on: openDate,
      today,
    };
  }
  return { ok: true, today, opens_on: openDate, next_stage: expected };
}

export function nextValidDay(isoDate, market, { inclusive = false } = {}) {
  let cursor = inclusive ? isoDate : addCalendarDays(isoDate, 1);
  for (let i = 0; i < 14; i += 1) {
    if (isValidTradingDay(cursor, market)) return cursor;
    cursor = addCalendarDays(cursor, 1);
  }
  return cursor;
}

export function generateJourneyDates(approvedAt, market) {
  const london = londonParts(approvedAt instanceof Date ? approvedAt : new Date(approvedAt));
  const sameDayOk =
    london.hour < DAY_CUTOFF_HOUR && isValidTradingDay(london.iso, market);
  const day1 = sameDayOk ? london.iso : nextValidDay(london.iso, market);
  const dates = [day1];
  for (let i = 1; i < 5; i += 1) {
    dates.push(nextValidDay(dates[i - 1], market));
  }
  const legacy = nextValidDay(dates[4], market);
  return {
    day1_date: dates[0],
    day2_date: dates[1],
    day3_date: dates[2],
    day4_date: dates[3],
    day5_date: dates[4],
    legacy_date: legacy,
    same_day_day1: sameDayOk,
    cutoff_hour: DAY_CUTOFF_HOUR,
    timezone: 'Europe/London',
  };
}

export function dayNumberForStage(stage) {
  const i = DAY_STAGES.indexOf(String(stage || ''));
  return i >= 0 ? i + 1 : 0;
}

export function dateForStage(journey, stage) {
  const n = dayNumberForStage(stage);
  if (n) return journey?.[`day${n}_date`] || null;
  if (stage === 'legacy_uprm') return journey?.legacy_date || null;
  return null;
}

export function formatDayLabel(stage, journey) {
  if (stage === 'legacy_uprm') {
    const date = journey?.legacy_date;
    return date ? `Legacy/Cash-out - ${formatWeekdayDate(date)}` : 'Legacy/Cash-out';
  }
  const n = dayNumberForStage(stage);
  if (!n) return null;
  const date = journey?.[`day${n}_date`];
  if (!date) return `Day ${n}`;
  return `Day ${n} - ${formatWeekdayDate(date)}`;
}

export function formatWeekdayDate(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const weekday = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  const day = dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${weekday} ${day}`;
}

export function waitingDateLabel() {
  return 'Date set when gate opens';
}
