import { weekendDays } from './calendar-days';
import type { PreviewCalendar } from './schedule-preview';

export type CalendarSource = 'named' | 'preselected' | 'default' | 'none';

/**
 * The calendar a schedule's dates are adjusted by, in the order the engine binds them: the calendars the schedule names;
 * else the calendars the account is opened with (`preselected`, the presentation's opening calendars, those that are bound);
 * else the default calendars of the bound set. Each tier applies all its calendars together: a day is closed when any
 * of them closes it. `missing` names the calendars that are needed and not loaded, so a preview can say its dates are
 * not adjusted yet; `source` is `none` when no tier names a calendar.
 */
export function effectiveCalendar(
  names: string[] | undefined, bound: { name: string; body: Record<string, unknown> | undefined }[], preselected?: string[],
): { calendar: PreviewCalendar | undefined; missing: string[]; source: CalendarSource } {
  const boundNames = new Set(bound.map(item => item.name));
  const chosen = preselected?.filter(name => boundNames.has(name)) ?? [];
  const source: CalendarSource = names && names.length > 0 ? 'named' : chosen.length > 0 ? 'preselected' : 'default';
  // Which calendars are default is known only from their bodies, so every bound calendar must have loaded.
  const wanted = source === 'named' ? names! : source === 'preselected' ? chosen
    : bound.filter(item => item.body === undefined || item.body.is_default === true).map(item => item.name);
  const bodies = wanted.map(name => bound.find(item => item.name === name)?.body);
  const missing = wanted.filter((_, index) => bodies[index] === undefined);
  const loaded = bodies.filter((body): body is Record<string, unknown> => body !== undefined);
  if (missing.length > 0 || loaded.length === 0) return { calendar: undefined, missing, source: wanted.length === 0 ? 'none' : source };
  return {
    missing, source,
    calendar: {
      holidays: loaded.flatMap(body => Array.isArray(body.holidays) ? body.holidays as { value: string }[] : []),
      weekends: [...new Set(loaded.flatMap(weekendDays))].sort((a, b) => a - b),
    },
  };
}
