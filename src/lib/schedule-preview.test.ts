import { expect, test } from 'bun:test';
import { scheduleDates } from './schedule-preview';

const monthly = { name: 'payout', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1',
  start_date_expression: 'account.start_date', business_day_adjustment: 'NextBusinessDay' } as const;
const uk = { holidays: [{ value: '2027-03-15' }], weekends: [0, 6] };

test('monthly dates move past weekends and holidays', () => {
  expect(scheduleDates(monthly, '2027-01-15', 3, uk)).toEqual([
    { date: '2027-01-15', moved: false }, { date: '2027-02-15', moved: false }, { date: '2027-03-16', moved: true }]);
});

test('month end and daily', () => {
  expect(scheduleDates({ ...monthly, day_of_month_expression: '31', business_day_adjustment: 'AnyDay' }, '2027-01-10', 2)?.map(d => d.date))
    .toEqual(['2027-01-31', '2027-02-28']);
  expect(scheduleDates({ ...monthly, frequency: 'Daily', interval_expression: '2', business_day_adjustment: 'AnyDay' }, '2027-01-01', 3)?.map(d => d.date))
    .toEqual(['2027-01-01', '2027-01-03', '2027-01-05']);
});

test('a day of month: from the first one on or after the start, and only when it is a plain day', () => {
  const on = (day_of_month_expression: string) => scheduleDates({ ...monthly, day_of_month_expression, business_day_adjustment: 'AnyDay' }, '2027-01-15', 2)?.map(d => d.date);
  expect(on('20')).toEqual(['2027-01-20', '2027-02-20']);
  expect(on('10')).toEqual(['2027-02-10', '2027-03-10']);
  expect(on('day(account.start_date)')).toBeUndefined();
  expect(on('32')).toBeUndefined();
});

test('previous and closest working day', () => {
  const sat = '2027-05-15';
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'PreviousBusinessDay' }, sat, 1, uk)?.[0].date).toBe('2027-05-14');
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'ClosestBusinessDayOrNext' }, '2027-05-16', 1, uk)?.[0].date).toBe('2027-05-17');
});

test('closest working day: a tie goes to the next day, as in the engine', () => {
  // Wed 2027-03-17 is a holiday, so Tue 16th and Thu 18th are equally close; the tie goes to Thursday.
  const cal = { holidays: [{ value: '2027-03-17' }], weekends: [0, 6] };
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'ClosestBusinessDayOrNext' }, '2027-03-17', 1, cal)?.[0].date).toBe('2027-03-18');
});

test('a monthly schedule starting on the 31st clamps to the month length', () => {
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'AnyDay' }, '2027-01-31', 4)?.map(d => d.date))
    .toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('next working day this month or previous stays inside the month', () => {
  const cal = { holidays: [], weekends: [0, 6] };
  const s = { ...monthly, business_day_adjustment: 'NextBusinessDayThisMonthOrPrevious' } as const;
  // 31 Jan 2027 and 28 Feb 2027 are Sundays: the next working day is in the next month, so go back to the Friday.
  expect(scheduleDates(s, '2027-01-31', 3, cal)).toEqual([
    { date: '2027-01-29', moved: true }, { date: '2027-02-26', moved: true }, { date: '2027-03-31', moved: false }]);
  // Sat 15 May 2027 has a next working day in the month, so it moves forward.
  expect(scheduleDates(s, '2027-05-15', 1, cal)?.[0].date).toBe('2027-05-17');
});

test('a computed interval has no preview', () => {
  expect(scheduleDates({ ...monthly, interval_expression: 'account.term' }, '2027-01-01', 3)).toBeUndefined();
});

test('a calendar with no open day has no preview', () => {
  const allWeekend = { holidays: [], weekends: [0, 1, 2, 3, 4, 5, 6] };
  expect(scheduleDates(monthly, '2027-01-15', 3, allWeekend)).toBeUndefined();
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'PreviousBusinessDay' }, '2027-01-15', 1, allWeekend)).toBeUndefined();
});

test('this month or previous has no preview when the whole month is closed', () => {
  const june = Array.from({ length: 30 }, (_, i) => ({ value: '2027-06-' + String(i + 1).padStart(2, '0') }));
  const cal = { holidays: june, weekends: [0, 6] };
  const s = { ...monthly, business_day_adjustment: 'NextBusinessDayThisMonthOrPrevious' } as const;
  expect(scheduleDates(s, '2027-06-15', 1, cal)).toBeUndefined();
});

test('bad start or count has no preview, and a huge count is bounded', () => {
  expect(scheduleDates(monthly, '2027-02-30', 3)).toBeUndefined();
  expect(scheduleDates(monthly, 'soon', 3)).toBeUndefined();
  expect(scheduleDates(monthly, '2027-01-01', 0)).toBeUndefined();
  expect(scheduleDates(monthly, '2027-01-01', -1)).toBeUndefined();
  expect(scheduleDates(monthly, '2027-01-01', NaN)).toBeUndefined();
  expect(scheduleDates(monthly, '2027-01-01', Infinity)).toBeUndefined();
  expect(scheduleDates(monthly, '2027-01-01', 1e9)?.length).toBe(120);
});

test('closest business day compares calendar days, so a daylight saving change cannot decide a tie', () => {
  // Mon 2027-03-29 is closed, with the Sunday before and the Tuesday after, so Sat 27th and Wed 31st are both two days away;
  // the clocks go forward on Sun 28th in London, which made the earlier side 23 hours shorter.
  const zone = process.env.TZ;
  process.env.TZ = 'Europe/London';
  try {
  const cal = { holidays: [{ value: '2027-03-28' }, { value: '2027-03-29' }, { value: '2027-03-30' }], weekends: [] };
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'ClosestBusinessDayOrNext' }, '2027-03-29', 1, cal)?.[0].date).toBe('2027-03-31');
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
});
