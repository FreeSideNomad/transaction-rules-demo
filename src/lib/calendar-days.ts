export type Holiday = { description: string; value: string };

const pad = (value: number) => String(value).padStart(2, '0');

/** The local calendar date, with no UTC shift. */
export function isoDay(date: Date): string {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

/** Local midnight of a YYYY-MM-DD date. */
export function dayOf(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toggleHoliday(holidays: Holiday[], iso: string): Holiday[] {
  if (holidays.some(holiday => holiday.value === iso)) return holidays.filter(holiday => holiday.value !== iso);
  return [...holidays, { description: 'Holiday', value: iso }].sort((a, b) => a.value.localeCompare(b.value));
}

/**
 * JS day numbers (0 = Sunday) of the weekend. business_calendar serialises `weekends` as a
 * 7-bit mask, bit 0 = Monday .. bit 6 = Sunday, and omits it for the Saturday/Sunday default.
 */
export function weekendDays(calendar: Record<string, unknown>): number[] {
  const mask = calendar.weekends;
  if (typeof mask !== 'number') return [0, 6];
  const days: number[] = [];
  for (let bit = 0; bit < 7; bit++) if (mask & (1 << bit)) days.push((bit + 1) % 7);
  return days.sort((a, b) => a - b);
}

export const HOLIDAYS_THROUGH_AT_LEAST = 2066;

/** Years that have holidays, ascending, with counts. */
export function holidayYears(holidays: Holiday[]): { year: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const holiday of holidays) {
    const year = Number(holiday.value.slice(0, 4));
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([year, count]) => ({ year, count }));
}

/** `current` plus each date of `added` it lacks; existing dates keep their descriptions. Sorted by date. */
export function mergeHolidays(current: Holiday[], added: Holiday[]): Holiday[] {
  const known = new Set(current.map(holiday => holiday.value));
  return [...current, ...added.filter(holiday => !known.has(holiday.value))]
    .sort((a, b) => a.value.localeCompare(b.value));
}

/** The last year to fill: max(2066, this year + 40), at most 2099. */
export function holidayThrough(today: Date = new Date()): number {
  return Math.min(2099, Math.max(HOLIDAYS_THROUGH_AT_LEAST, today.getFullYear() + 40));
}
