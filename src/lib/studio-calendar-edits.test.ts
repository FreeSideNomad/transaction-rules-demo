import { expect, test } from 'bun:test';
import type { CalendarRevision } from '../account-api';
import { toggleHoliday } from './calendar-days';
import { asConfiguration } from './configuration-doc';
import { bindRevision, calendarBody, changeCount, editCalendar, editHolidays, isDefaultCalendar, switchRevision } from './studio-calendar-edits';
import type { Draft } from './studio-drafts';

const revision = (holidays: { description: string; value: string }[]): CalendarRevision =>
  ({ revision: 'r1', lineage: 'bank', number: 1, base_revision: null, calendar: { name: 'bank', holidays } });
const calendars = { r1: revision([{ description: 'New Year', value: '2027-01-01' }]) };
const draft = (extra: Partial<Draft> = {}): Draft => ({
  id: 'd', origin: 'edit', configuration: asConfiguration({ name: 'x' }), bindings: [{ name: 'bank', revision: 'r1' }],
  calendar_edits: {}, updated_at: '', ...extra,
});
const toggle = (iso: string) => (list: { description: string; value: string }[]) => toggleHoliday(list, iso);

test('the first toggle copies the bound body into an edit based on the bound revision', () => {
  const next = editHolidays(draft(), 'bank', toggle('2027-03-15'), calendars);
  expect(next.calendar_edits.bank.base_revision).toBe('r1');
  expect((next.calendar_edits.bank.calendar.holidays as unknown[]).length).toBe(2);
});

test('toggling the same day twice drops the edit', () => {
  const once = editHolidays(draft(), 'bank', toggle('2027-03-15'), calendars);
  expect(editHolidays(once, 'bank', toggle('2027-03-15'), calendars).calendar_edits).toEqual({});
});

test('a calendar created in the draft keeps an empty base revision even when empty again', () => {
  const created = draft({ bindings: [{ name: 'fresh', revision: '' }],
    calendar_edits: { fresh: { base_revision: '', calendar: { name: 'fresh', holidays: [] } } } });
  const once = editHolidays(created, 'fresh', toggle('2027-03-15'), calendars);
  const twice = editHolidays(once, 'fresh', toggle('2027-03-15'), calendars);
  expect(twice.calendar_edits.fresh.base_revision).toBe('');
});

test('a re-described holiday counts as a change, added and removed days too', () => {
  const base = [{ description: 'A', value: '2027-01-01' }, { description: 'B', value: '2027-02-01' }];
  expect(changeCount(base, base)).toBe(0);
  expect(changeCount([{ description: 'A2', value: '2027-01-01' }, base[1]], base)).toBe(1);
  expect(changeCount([base[0], base[1], { description: 'C', value: '2027-03-01' }], base)).toBe(1);
  expect(changeCount([base[0]], base)).toBe(1);
});

test('switching the revision rebinds and drops the edit', () => {
  const edited = editHolidays(draft(), 'bank', toggle('2027-03-15'), calendars);
  const next = switchRevision(edited, 'bank', 'r2');
  expect(next.bindings).toEqual([{ name: 'bank', revision: 'r2' }]);
  expect(next.calendar_edits).toEqual({});
});

const other = { ...revision([]), revision: 'r2', number: 2 };
const edited = () => editHolidays(draft(), 'bank', toggle('2027-03-15'), calendars);

test('bindRevision binds another revision without asking about edits when there are none', () => {
  const asked: boolean[] = [];
  const next = bindRevision(draft(), other, hasEdits => { asked.push(hasEdits); return true; });
  expect(next.bindings[0].revision).toBe('r2');
  expect(asked).toEqual([false]);
});

test('bindRevision tells the caller about edits and keeps the draft when declined', () => {
  const start = edited();
  const asked: boolean[] = [];
  expect(bindRevision(start, other, hasEdits => { asked.push(hasEdits); return false; })).toBe(start);
  expect(asked).toEqual([true]);
  expect(bindRevision(start, other, () => true).calendar_edits).toEqual({});
});

test('bindRevision leaves the draft alone for the bound revision or an unbound calendar', () => {
  const never = () => { throw new Error('asked'); };
  const start = draft();
  expect(bindRevision(start, calendars.r1, never)).toBe(start);
  expect(bindRevision(start, { ...other, lineage: 'elsewhere' }, never)).toBe(start);
});

test('the default flag is part of the calendar body: setting it makes an edit, setting it back drops the edit', () => {
  const on = editCalendar(draft(), 'bank', body => ({ ...body, is_default: true }), calendars);
  expect(on.calendar_edits.bank.base_revision).toBe('r1');
  expect(isDefaultCalendar(on.calendar_edits.bank.calendar)).toBe(true);
  expect((on.calendar_edits.bank.calendar.holidays as unknown[]).length).toBe(1);
  expect(editCalendar(on, 'bank', body => ({ ...body, is_default: false }), calendars).calendar_edits).toEqual({});
});

test('a holiday edit keeps the default flag, and undoing the holiday keeps an edit that changed the flag', () => {
  const on = editCalendar(draft(), 'bank', body => ({ ...body, is_default: true }), calendars);
  const both = editHolidays(on, 'bank', toggle('2027-03-15'), calendars);
  expect(isDefaultCalendar(both.calendar_edits.bank.calendar)).toBe(true);
  expect(isDefaultCalendar(editHolidays(both, 'bank', toggle('2027-03-15'), calendars).calendar_edits.bank.calendar)).toBe(true);
});

test('a calendar edited in the draft previews with the edit, an unedited one with its bound revision, an unbound one with nothing', () => {
  const edited = editHolidays(draft(), 'bank', toggle('2027-03-15'), calendars);
  const body = calendarBody('bank', edited.bindings, edited, calendars);
  expect(body).toBe(edited.calendar_edits.bank.calendar);
  expect((body!.holidays as { value: string }[]).map(h => h.value)).toEqual(['2027-01-01', '2027-03-15']);
  expect(calendarBody('bank', draft().bindings, draft(), calendars)).toBe(calendars.r1.calendar);
  expect(calendarBody('bank', draft().bindings, draft(), {})).toBeUndefined();
  expect(calendarBody('other', edited.bindings, edited, calendars)).toBeUndefined();
});
