import { describe, expect, test } from 'bun:test';
import { withBoundCalendars, withoutCalendars } from './configuration-calendars';

describe('configuration calendars', () => {
  test('strips the key only when bound', () => {
    expect(withoutCalendars({ name: 'a', calendars: [{ name: 'x' }] }, true)).toEqual({ name: 'a' });
    expect(withoutCalendars({ name: 'a', calendars: [{ name: 'x' }] }, false)).toEqual({ name: 'a', calendars: [{ name: 'x' }] });
    expect(withoutCalendars({ name: 'a' }, true)).toEqual({ name: 'a' });
  });
  test('reinserts bodies for validation', () => {
    expect(withBoundCalendars({ name: 'a' }, [{ name: 'x' }])).toEqual({ name: 'a', calendars: [{ name: 'x' }] });
  });
});
