import { describe, expect, test } from 'bun:test';
import { dayOf, isoDay, toggleHoliday, weekendDays } from './calendar-days';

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
