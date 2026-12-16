import type { CalendarRevision } from '../account-api';
import type { Holiday } from './calendar-days';
import type { Draft } from './studio-drafts';

export const holidaysOf = (body: Record<string, unknown>): Holiday[] => Array.isArray(body.holidays) ? body.holidays as Holiday[] : [];

/** Holidays added, removed or re-described in `edited` compared with `base`. */
export function changeCount(edited: Holiday[], base: Holiday[]): number {
  const left = new Map(base.map(h => [h.value, h.description]));
  let count = 0;
  for (const h of edited) { if (left.get(h.value) !== h.description) count += 1; left.delete(h.value); }
  return count + left.size;
}

/**
 * Applies `change` to the holidays of the bound calendar `name`. The first change copies the bound body into
 * `calendar_edits`; later ones edit that copy. An edit that ends up equal to its base revision is dropped, but a
 * calendar created in the draft (base_revision '') keeps its entry.
 */
export function editHolidays(d: Draft, name: string, change: (current: Holiday[]) => Holiday[], calendars: Record<string, CalendarRevision>): Draft {
  const existing = d.calendar_edits[name];
  const bound = d.bindings.find(b => b.name === name);
  const source = existing?.calendar ?? calendars[bound?.revision ?? '']?.calendar;
  if (!source || !bound) return d;
  const next = change(holidaysOf(source));
  const baseBody = calendars[bound.revision]?.calendar;
  const { [name]: _dropped, ...others } = d.calendar_edits;
  if (baseBody && existing && existing.base_revision !== '' && changeCount(next, holidaysOf(baseBody)) === 0) return { ...d, calendar_edits: others };
  return { ...d, calendar_edits: { ...d.calendar_edits, [name]: { base_revision: existing?.base_revision ?? bound.revision, calendar: { ...source, holidays: next } } } };
}

/** Binds `name` to another revision; edits made to the old one no longer apply and are dropped. */
export function switchRevision(d: Draft, name: string, revision: string): Draft {
  const { [name]: _dropped, ...others } = d.calendar_edits;
  return { ...d, bindings: d.bindings.map(b => b.name === name ? { ...b, revision } : b), calendar_edits: others };
}
