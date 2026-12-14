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
