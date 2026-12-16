import { weekendDays } from './calendar-days';
import type { PreviewCalendar } from './schedule-preview';

/**
 * The calendar a schedule's dates are adjusted by, as the engine chooses it: the calendars the schedule names, all
 * together, else the default calendars of the bound set, all together. Together, a day is closed when any of them closes it.
 * `missing` names the calendars that are needed and not loaded, so a preview can say its dates are not adjusted yet.
 */
export function effectiveCalendar(
  names: string[] | undefined, bound: { name: string; body: Record<string, unknown> | undefined }[],
): { calendar: PreviewCalendar | undefined; missing: string[] } {
  const named = names && names.length > 0;
  // Which calendars are default is known only from their bodies, so every bound calendar must have loaded.
  const wanted = named ? names : bound.filter(item => item.body === undefined || item.body.is_default === true).map(item => item.name);
  const bodies = wanted.map(name => bound.find(item => item.name === name)?.body);
  const missing = wanted.filter((_, index) => bodies[index] === undefined);
  const loaded = bodies.filter((body): body is Record<string, unknown> => body !== undefined);
  if (missing.length > 0 || loaded.length === 0) return { calendar: undefined, missing };
  return {
    missing,
    calendar: {
      holidays: loaded.flatMap(body => Array.isArray(body.holidays) ? body.holidays as { value: string }[] : []),
      weekends: [...new Set(loaded.flatMap(weekendDays))].sort((a, b) => a - b),
    },
  };
}
