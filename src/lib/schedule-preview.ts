import type { Adjustment, ScheduleType } from './configuration-doc';
import { dayOf, isoDay } from './calendar-days';
import { isRealDate } from './rate-tables';

export type PreviewCalendar = { holidays: { value: string }[]; weekends: number[] };

/** Whole calendar days since 1970, so a daylight saving change cannot lengthen or shorten a distance. */
const dayNumber = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** The anchor day clamped to the month length (the engine always offsets from the original anchor). */
const monthDay = (year: number, month: number, day: number) =>
  new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));

const SEARCH_DAYS = 366;
const MAX_DATES = 120;

/**
 * Moves `date` the way the engine does for `adjustment`; `closed` says whether a day is not a working day.
 * Undefined when the engine would error: no open day in reach, or none in the month for ThisMonthOrPrevious.
 */
function adjust(date: Date, adjustment: Adjustment, closed: (d: Date) => boolean): Date | undefined {
  const step = (d: Date, n: number) => {
    let x = d;
    for (let i = 0; i <= SEARCH_DAYS; i++, x = addDays(x, n)) if (!closed(x)) return x;
    return undefined;
  };
  switch (adjustment) {
    case 'AnyDay': return date;
    case 'NextBusinessDay': return step(date, 1);
    case 'PreviousBusinessDay': return step(date, -1);
    case 'ClosestBusinessDayOrNext': {
      // Engine (business-calendar): the previous day only when strictly closer; a tie goes to the next.
      const next = step(date, 1), previous = step(date, -1);
      if (!next || !previous) return next ?? previous;
      return dayNumber(date) - dayNumber(previous) < dayNumber(next) - dayNumber(date) ? previous : next;
    }
    case 'NextBusinessDayThisMonthOrPrevious': {
      const sameMonth = (d: Date | undefined) => d && d.getFullYear() === date.getFullYear() && d.getMonth() === date.getMonth() ? d : undefined;
      return sameMonth(step(date, 1)) ?? sameMonth(step(date, -1));
    }
    default: {
      const unhandled: never = adjustment;
      return unhandled;
    }
  }
}

/** The first `count` dates of a schedule from `start`, or undefined when the interval or day of month is not a plain number. */
export function scheduleDates(s: ScheduleType, start: string, count: number, calendar?: PreviewCalendar): { date: string; moved: boolean }[] | undefined {
  const interval = Number(s.interval_expression.trim());
  if (s.interval_expression.trim() === '' || !Number.isInteger(interval) || interval < 1) return undefined;
  if (!isRealDate(start) || !Number.isFinite(count) || count < 1) return undefined;
  count = Math.min(Math.floor(count), MAX_DATES);
  const first = dayOf(start);
  const dayText = s.frequency === 'Monthly' ? s.day_of_month_expression?.trim() : undefined;
  const day = dayText ? Number(dayText) : first.getDate();
  if (!Number.isInteger(day) || day < 1 || day > 31) return undefined;
  const raw: Date[] = [];
  for (let i = 0; raw.length < count; i++) {
    if (s.frequency === 'Daily') raw.push(addDays(first, i * interval));
    else {
      // No date is before the start: a day of month earlier in the first month is passed over.
      const date = monthDay(first.getFullYear(), first.getMonth() + i * interval, day);
      if (date >= first) raw.push(date);
    }
  }
  const closed = (d: Date) => !!calendar && (calendar.weekends.includes(d.getDay()) || calendar.holidays.some(h => h.value === isoDay(d)));
  const out: { date: string; moved: boolean }[] = [];
  for (const date of raw) {
    const adjusted = adjust(date, s.business_day_adjustment ?? 'AnyDay', closed);
    if (!adjusted) return undefined;
    out.push({ date: isoDay(adjusted), moved: isoDay(adjusted) !== isoDay(date) });
  }
  return out;
}
