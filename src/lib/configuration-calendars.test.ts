import { describe, expect, test } from 'bun:test';
import { calendarsKeyProblem, CALENDARS_IN_CONFIGURATION, withBoundCalendars, withoutCalendars } from './configuration-calendars';

describe('configuration calendars', () => {
  test('strips the key only when bound', () => {
    expect(withoutCalendars({ name: 'a', calendars: [{ name: 'x' }] }, true)).toEqual({ name: 'a' });
    expect(withoutCalendars({ name: 'a', calendars: [{ name: 'x' }] }, false)).toEqual({ name: 'a', calendars: [{ name: 'x' }] });
    expect(withoutCalendars({ name: 'a' }, true)).toEqual({ name: 'a' });
  });
  test('flags a calendars key when bound', () => {
    expect(calendarsKeyProblem('{"calendars":[]}', true)).toBe(CALENDARS_IN_CONFIGURATION);
    expect(calendarsKeyProblem('{"name":"a"}', true)).toBeUndefined();
    expect(calendarsKeyProblem('{"calendars":[]}', false)).toBeUndefined();
    expect(calendarsKeyProblem('not json', true)).toBeUndefined();
    expect(calendarsKeyProblem('[]', true)).toBeUndefined();
  });
  test('reinserts bodies for validation', () => {
    expect(withBoundCalendars({ name: 'a' }, [{ name: 'x' }])).toEqual({ name: 'a', calendars: [{ name: 'x' }] });
  });
});
