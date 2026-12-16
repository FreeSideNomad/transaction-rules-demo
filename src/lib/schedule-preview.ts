import type { Adjustment, ScheduleType } from './configuration-doc';
import { dayOf, isoDay } from './calendar-days';

export type PreviewCalendar = { holidays: { value: string }[]; weekends: number[] };

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** The anchor day clamped to the month length (the engine always offsets from the original anchor). */
const monthDay = (year: number, month: number, day: number) =>
  new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));

/** Moves `date` the way the engine does for `adjustment`. `closed` says whether a day is not a working day. */
function adjust(date: Date, adjustment: Adjustment, closed: (d: Date) => boolean): Date {
  const step = (d: Date, n: number) => { let x = d; while (closed(x)) x = addDays(x, n); return x; };
  switch (adjustment) {
    case 'NoAdjustment': return date;
    case 'NextWorkingDay': return step(date, 1);
    case 'PreviousWorkingDay': return step(date, -1);
    case 'ClosestWorkingDay': {
      // Engine (business-calendar): the previous day only when strictly closer; a tie goes to the next.
      const next = step(date, 1), previous = step(date, -1);
      return date.getTime() - previous.getTime() < next.getTime() - date.getTime() ? previous : next;
    }
    case 'NextWorkingDayThisMonthOrPrevious': {
      const next = step(date, 1);
      return next.getMonth() === date.getMonth() ? next : step(date, -1);
    }
    default: {
      const unhandled: never = adjustment;
      return unhandled;
    }
  }
}

/** The first `count` dates of a schedule from `start`, or undefined when the interval is not a plain number. */
export function scheduleDates(s: ScheduleType, start: string, count: number, calendar?: PreviewCalendar): { date: string; moved: boolean }[] | undefined {
  const interval = Number(s.interval_expression.trim());
  if (s.interval_expression.trim() === '' || !Number.isInteger(interval) || interval < 1) return undefined;
  const first = dayOf(start);
  const raw: Date[] = [];
  for (let i = 0; raw.length < count; i++) {
    if (s.frequency === 'Daily') raw.push(addDays(first, i * interval));
    else if (s.frequency === 'MonthEnd') raw.push(new Date(first.getFullYear(), first.getMonth() + i * interval + 1, 0));
    else raw.push(monthDay(first.getFullYear(), first.getMonth() + i * interval, first.getDate()));
  }
  const closed = (d: Date) => !!calendar && (calendar.weekends.includes(d.getDay()) || calendar.holidays.some(h => h.value === isoDay(d)));
  return raw.map(date => {
    const adjusted = adjust(date, s.business_day_adjustment ?? 'NoAdjustment', closed);
    return { date: isoDay(adjusted), moved: isoDay(adjusted) !== isoDay(date) };
  });
}
