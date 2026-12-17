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

/** The body a bound calendar has in this draft, for previews and the calendar card: the draft's edit of it if there is one,
 *  else the bound revision once it has loaded; undefined for a calendar that is not bound. */
export function calendarBody(name: string, bindings: Draft['bindings'], draft: Draft | undefined, calendars: Record<string, CalendarRevision>): Record<string, unknown> | undefined {
  const binding = bindings.find(b => b.name === name);
  return binding ? draft?.calendar_edits[name]?.calendar ?? calendars[binding.revision]?.calendar : undefined;
}

export const isDefaultCalendar = (body: Record<string, unknown>): boolean => body.is_default === true;

/**
 * Applies `change` to the body of the bound calendar `name`. The first change copies the bound body into
 * `calendar_edits`; later ones edit that copy. An edit that ends up equal to its base revision (same holidays and
 * default flag) is dropped, but a calendar created in the draft (base_revision '') keeps its entry.
 */
export function editCalendar(d: Draft, name: string, change: (body: Record<string, unknown>) => Record<string, unknown>, calendars: Record<string, CalendarRevision>): Draft {
  const existing = d.calendar_edits[name];
  const bound = d.bindings.find(b => b.name === name);
  const source = existing?.calendar ?? calendars[bound?.revision ?? '']?.calendar;
  if (!source || !bound) return d;
  const next = change(source);
  const baseBody = calendars[bound.revision]?.calendar;
  const { [name]: _dropped, ...others } = d.calendar_edits;
  if (baseBody && existing && existing.base_revision !== ''
    && changeCount(holidaysOf(next), holidaysOf(baseBody)) === 0 && isDefaultCalendar(next) === isDefaultCalendar(baseBody)) return { ...d, calendar_edits: others };
  return { ...d, calendar_edits: { ...d.calendar_edits, [name]: { base_revision: existing?.base_revision ?? bound.revision, calendar: next } } };
}

/** Applies `change` to the holidays of the bound calendar `name`; see editCalendar. */
export function editHolidays(d: Draft, name: string, change: (current: Holiday[]) => Holiday[], calendars: Record<string, CalendarRevision>): Draft {
  return editCalendar(d, name, body => ({ ...body, holidays: change(holidaysOf(body)) }), calendars);
}

/** Binds `name` to another revision; edits made to the old one no longer apply and are dropped. */
export function switchRevision(d: Draft, name: string, revision: string): Draft {
  const { [name]: _dropped, ...others } = d.calendar_edits;
  return { ...d, bindings: d.bindings.map(b => b.name === name ? { ...b, revision } : b), calendar_edits: others };
}

/**
 * Binds `found` in the draft when the draft binds another revision of its lineage. `agree` is asked first, told whether
 * the draft holds holiday edits for that calendar (they are dropped); it declines by returning false. Unchanged when the
 * lineage is not bound, the revision is already bound, or `agree` declines.
 */
export function bindRevision(d: Draft, found: CalendarRevision, agree: (hasEdits: boolean) => boolean): Draft {
  const binding = d.bindings.find(b => b.name === found.lineage);
  if (!binding || binding.revision === found.revision) return d;
  return agree(Boolean(d.calendar_edits[found.lineage])) ? switchRevision(d, found.lineage, found.revision) : d;
}
