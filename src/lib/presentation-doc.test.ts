import { describe, expect, test } from 'bun:test';
import { engineNamesOf, jsonPointer, prune, same } from './presentation-doc';

describe('presentation document helpers', () => {
  test('jsonPointer escapes ~ and /', () => {
    expect(jsonPointer('opening', 'fields', 2, 'min')).toBe('/opening/fields/2/min');
    expect(jsonPointer('positions', 'a/b~c')).toBe('/positions/a~1b~0c');
    expect(jsonPointer()).toBe('');
  });
  test('prune drops empty values and keeps meaningful ones', () => {
    expect(prune({
      presentation_version: 1, account_type: { label: '' }, positions: { p: {}, q: { label: 'Q' } }, properties: {},
      opening: { currency: {}, fields: [], layout: [], steps: [], properties: {}, dates: {}, opened_on_default: '' },
      overview: {}, schedule: { fixable: false },
    })).toEqual({ presentation_version: 1, positions: { q: { label: 'Q' } }, opening: {}, schedule: { fixable: false } });
  });
  test('same ignores key order', () => {
    expect(same({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 })).toBe(true);
    expect(same({ a: 1 }, { a: 2 })).toBe(false);
  });
  test('engineNamesOf lists external types from the display', () => {
    const names = engineNamesOf(
      { name: 'm', positions: ['p'], properties: ['x'], dates: ['d'], modes: ['live'], transactionTypes: ['deposit', 'interest'],
        calendars: ['uk'], capabilities: { backValuationDays: 0, instalments: false } },
      { transaction_types: [{ name: 'deposit', label: 'Deposit', accrual: false, external: true },
        { name: 'interest', label: 'Interest', accrual: true, external: false }] } as never);
    expect(names).toEqual({ name: 'm', positions: ['p'], properties: ['x'], dates: ['d'], transactionTypes: ['deposit', 'interest'],
      externalTypes: ['deposit'], calendars: ['uk'], modes: ['live'], instalments: false });
  });
});
