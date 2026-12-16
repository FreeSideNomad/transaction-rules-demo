import { expect, test } from 'bun:test';
import { scheduleDates } from './schedule-preview';

const monthly = { name: 'payout', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1',
  start_date_expression: 'account.start_date', business_day_adjustment: 'NextWorkingDay' } as const;
const uk = { holidays: [{ value: '2027-03-15' }], weekends: [0, 6] };

test('monthly dates move past weekends and holidays', () => {
  expect(scheduleDates(monthly, '2027-01-15', 3, uk)).toEqual([
    { date: '2027-01-15', moved: false }, { date: '2027-02-15', moved: false }, { date: '2027-03-16', moved: true }]);
});

test('month end and daily', () => {
  expect(scheduleDates({ ...monthly, frequency: 'MonthEnd', business_day_adjustment: 'NoAdjustment' }, '2027-01-10', 2)?.map(d => d.date))
    .toEqual(['2027-01-31', '2027-02-28']);
  expect(scheduleDates({ ...monthly, frequency: 'Daily', interval_expression: '2', business_day_adjustment: 'NoAdjustment' }, '2027-01-01', 3)?.map(d => d.date))
    .toEqual(['2027-01-01', '2027-01-03', '2027-01-05']);
});

test('previous and closest working day', () => {
  const sat = '2027-05-15';
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'PreviousWorkingDay' }, sat, 1, uk)?.[0].date).toBe('2027-05-14');
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'ClosestWorkingDay' }, '2027-05-16', 1, uk)?.[0].date).toBe('2027-05-17');
});

test('closest working day: a tie goes to the next day, as in the engine', () => {
  // Wed 2027-03-17 closed as well as the weekend is not needed; make Tue 2027-03-16 and Thu 2027-03-18 open, Wed closed.
  const cal = { holidays: [{ value: '2027-03-17' }], weekends: [0, 6] };
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'ClosestWorkingDay' }, '2027-03-17', 1, cal)?.[0].date).toBe('2027-03-18');
});

test('a monthly schedule starting on the 31st clamps to the month length', () => {
  expect(scheduleDates({ ...monthly, business_day_adjustment: 'NoAdjustment' }, '2027-01-31', 4)?.map(d => d.date))
    .toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('next working day this month or previous stays inside the month', () => {
  const cal = { holidays: [], weekends: [0, 6] };
  const s = { ...monthly, business_day_adjustment: 'NextWorkingDayThisMonthOrPrevious' } as const;
  // 31 Jan 2027 and 28 Feb 2027 are Sundays: the next working day is in the next month, so go back to the Friday.
  expect(scheduleDates(s, '2027-01-31', 3, cal)).toEqual([
    { date: '2027-01-29', moved: true }, { date: '2027-02-26', moved: true }, { date: '2027-03-31', moved: false }]);
  // Sat 15 May 2027 has a next working day in the month, so it moves forward.
  expect(scheduleDates(s, '2027-05-15', 1, cal)?.[0].date).toBe('2027-05-17');
});

test('a computed interval has no preview', () => {
  expect(scheduleDates({ ...monthly, interval_expression: 'account.term' }, '2027-01-01', 3)).toBeUndefined();
});
