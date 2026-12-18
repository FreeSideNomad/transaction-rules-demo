import { upgradedPresentation as upgradedPresentationForTest } from './presentation-doc';
import { describe, expect, test } from 'bun:test';
import { draftNames, engineNamesOf, jsonPointer, prune, same } from './presentation-doc';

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
      { name: 'm', positions: ['p'], properties: ['x'], dates: ['d'], modes: ['live'], transactionTypes: ['deposit'],
        calendars: ['uk'], capabilities: { backValuationDays: 0, instalments: false } },
      { transaction_types: [{ name: 'deposit', label: 'Deposit', accrual: false, external: true },
        { name: 'interest', label: 'Interest', accrual: true, external: false }] } as never);
    expect(names).toEqual({ name: 'm', positions: ['p'], properties: ['x'], dates: ['d'], transactionTypes: ['deposit', 'interest'],
      externalTypes: ['deposit'], calendars: ['uk'], modes: ['live'], instalments: false });
  });
  test('reads the names off a draft the engine would refuse', () => {
    const names = draftNames({
      name: 'Loan', positions: ['principal', 'principal', '', 7], properties: ['rate'], dates: ['maturity'],
      transaction_types: [{ name: 'advance' }, { name: 'interest' }, { name: 'fee', internal: true }, { name: 'tax' }, { name: 'repayment', frozen: true }, null],
      scheduled_transactions: [{ transaction_type: 'interest' }], triggered_transactions: [{ generated: 'tax' }],
      instalment: { transaction_type: 'advance' }, calendars: [{ name: 'ZA' }, { name: 'UK' }, { name: 'ZA' }],
    });
    expect(names).toEqual({
      name: 'Loan', positions: ['principal'], properties: ['rate'], dates: ['maturity'],
      transactionTypes: ['advance', 'interest', 'fee', 'tax', 'repayment'], externalTypes: ['repayment'],
      calendars: ['UK', 'ZA'], modes: ['live', 'forecast'], instalments: true,
    });
    expect(draftNames({ positions: 'no' })).toMatchObject({ name: '', positions: [], modes: ['live', 'forecast'], instalments: false });
  });
});

test('a unit saved on a position is dropped when a draft is read, and a property keeps its own', () => {
  const stored = { presentation_version: 1, positions: { balance: { label: 'Balance', unit: 'currency' }, flag: { unit: 'number' } },
    properties: { margin: { unit: 'percent' } } } as unknown as Parameters<typeof upgradedPresentationForTest>[0];
  expect(upgradedPresentationForTest(stored) as unknown).toEqual({ presentation_version: 1,
    positions: { balance: { label: 'Balance' }, flag: {} }, properties: { margin: { unit: 'percent' } } });
  const clean = { presentation_version: 1, positions: { balance: { label: 'Balance' } } } as const;
  expect(upgradedPresentationForTest(clean)).toBe(clean);
});
