import { expect, test } from 'bun:test';
import { effectiveCalendar } from './calendar-resolve';

const body = (holidays: string[], extra: Record<string, unknown> = {}) => ({ holidays: holidays.map(value => ({ description: 'h', value })), ...extra });
const bound = [
  { name: 'bank', body: body(['2027-01-01'], { is_default: true }) },
  { name: 'branch', body: body(['2027-02-01']) },
  { name: 'settle', body: body(['2027-03-01'], { weekends: 0b0000001 }) },
];

test('a schedule that names calendars uses all of them together', () => {
  const found = effectiveCalendar(['branch', 'settle'], bound);
  expect(found.missing).toEqual([]);
  expect(found.calendar?.holidays.map(h => h.value).sort()).toEqual(['2027-02-01', '2027-03-01']);
  // A day is closed when any of them closes it: the weekend of each counts.
  expect(found.calendar?.weekends).toEqual([0, 1, 6]);
});
test('a schedule that names none uses the default calendars of the bound set', () => {
  const found = effectiveCalendar(undefined, bound);
  expect(found.calendar?.holidays.map(h => h.value)).toEqual(['2027-01-01']);
  expect(effectiveCalendar([], bound).calendar?.holidays.map(h => h.value)).toEqual(['2027-01-01']);
});
test('several defaults are joint', () => {
  const two = [...bound, { name: 'other', body: body(['2027-04-01'], { is_default: true }) }];
  expect(effectiveCalendar(undefined, two).calendar?.holidays.map(h => h.value).sort()).toEqual(['2027-01-01', '2027-04-01']);
});
test('with no named calendar and no default there is nothing to apply, and nothing is missing', () => {
  expect(effectiveCalendar(undefined, [bound[1]])).toEqual({ calendar: undefined, missing: [], source: 'none' });
  expect(effectiveCalendar(undefined, [])).toEqual({ calendar: undefined, missing: [], source: 'none' });
});
test('a calendar that is needed and not loaded is reported', () => {
  expect(effectiveCalendar(['branch', 'ghost'], bound).missing).toEqual(['ghost']);
  // Without names the defaults are unknown until every bound calendar has loaded.
  const loading = [bound[0], { name: 'later', body: undefined }];
  expect(effectiveCalendar(undefined, loading).missing).toEqual(['later']);
  expect(effectiveCalendar(['later'], loading).calendar).toBeUndefined();
});

test('the calendars an account is opened with come before the defaults', () => {
  const found = effectiveCalendar(undefined, bound, ['branch']);
  expect(found.source).toBe('preselected');
  expect(found.calendar?.holidays.map(h => h.value)).toEqual(['2027-02-01']);
  // The schedule's own names still win.
  expect(effectiveCalendar(['settle'], bound, ['branch']).source).toBe('named');
  // Names that are not bound are left out; none left means the defaults.
  expect(effectiveCalendar(undefined, bound, ['ghost']).source).toBe('default');
  expect(effectiveCalendar(undefined, bound, []).source).toBe('default');
  expect(effectiveCalendar(undefined, bound, ['ghost', 'branch']).calendar?.holidays.map(h => h.value)).toEqual(['2027-02-01']);
});
test('the source says where the calendar came from', () => {
  expect(effectiveCalendar(['branch'], bound).source).toBe('named');
  expect(effectiveCalendar(undefined, bound).source).toBe('default');
});
