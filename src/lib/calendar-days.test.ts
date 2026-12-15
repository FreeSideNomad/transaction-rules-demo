import { describe, expect, test } from 'bun:test';
import { dayOf, holidayThrough, holidayYears, isoDay, mergeHolidays, toggleHoliday, weekendDays } from './calendar-days';

describe('calendar days', () => {
  test('isoDay and dayOf round-trip without a UTC shift', () => {
    expect(isoDay(dayOf('2026-06-15'))).toBe('2026-06-15');
    expect(dayOf('2026-06-15').getHours()).toBe(0);
  });
  test('toggleHoliday adds in order, then removes', () => {
    const one = toggleHoliday([{ description: 'Late', value: '2026-12-25' }], '2026-06-15');
    expect(one.map(item => item.value)).toEqual(['2026-06-15', '2026-12-25']);
    expect(one[0].description).toBe('Holiday');
    expect(toggleHoliday(one, '2026-06-15').map(item => item.value)).toEqual(['2026-12-25']);
  });
  test('weekendDays defaults to Saturday and Sunday', () => {
    expect(weekendDays({ name: 'x' })).toEqual([0, 6]);
  });
  test('weekendDays reads the Monday-first bit mask', () => {
    expect(weekendDays({ weekends: 0b0110000 })).toEqual([5, 6]); // Friday, Saturday
    expect(weekendDays({ weekends: 0 })).toEqual([]);
  });
});

describe('calendar years', () => {
  test('holidayYears groups by year', () => {
    expect(holidayYears([{ description: 'a', value: '2025-01-01' }, { description: 'b', value: '2025-12-25' }, { description: 'c', value: '2027-01-01' }]))
      .toEqual([{ year: 2025, count: 2 }, { year: 2027, count: 1 }]);
  });
  test('mergeHolidays adds missing dates and keeps descriptions', () => {
    expect(mergeHolidays([{ description: 'Mine', value: '2027-01-01' }],
      [{ description: "New Year's Day", value: '2027-01-01' }, { description: 'Easter Monday', value: '2027-03-29' }]))
      .toEqual([{ description: 'Mine', value: '2027-01-01' }, { description: 'Easter Monday', value: '2027-03-29' }]);
  });
  test('holidayThrough', () => {
    expect(holidayThrough(new Date(2026, 11, 14))).toBe(2066);
    expect(holidayThrough(new Date(2030, 0, 1))).toBe(2070);
    expect(holidayThrough(new Date(2080, 0, 1))).toBe(2099);
  });
});
