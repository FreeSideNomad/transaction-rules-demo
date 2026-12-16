import { describe, expect, test } from 'bun:test';
import { compactJson, collidingLineages, differenceNote, isPositiveAmount, measureLabel, signedDifference } from './comparison';
import { formatMoney } from './account-money';

describe('measureLabel', () => {
  const position = (name: string) => 'Label of ' + name;
  test('names positions through the presentation', () => expect(measureLabel('position', 'balance', position)).toBe('Label of balance'));
  test('names the payment measures', () => {
    expect(measureLabel('first_payment', 'payment', position)).toBe('First payment');
    expect(measureLabel('total_payments', 'payment', position)).toBe('Total of payments');
  });
  test('a live comparison leads with the next payment, the first unposted after the run-through date', () => {
    expect(measureLabel('first_payment', 'payment', position, true)).toBe('Next payment');
    expect(measureLabel('total_payments', 'payment', position, true)).toBe('Total of payments');
  });
});

describe('signedDifference', () => {
  const nb = '\u00a0';
  const money = (amount: string, signed: boolean) => formatMoney(amount, 'USD', { signed });
  test('marks positive differences', () => expect(signedDifference('12.5', money)).toBe(`USD${nb}+12.50`));
  test('leaves negative and zero differences unmarked', () => {
    expect(signedDifference('-3', money)).toBe(`USD${nb}-3.00`);
    expect(signedDifference('0.00', money)).toBe(`USD${nb}0.00`);
  });
  test('shows a dash when there is none', () => expect(signedDifference(null, money)).toBe('—'));
  test('isPositiveAmount reads the decimal string', () => {
    expect(isPositiveAmount('0.0001')).toBe(true);
    expect(isPositiveAmount('-0.5')).toBe(false);
    expect(isPositiveAmount('0')).toBe(false);
  });
});

describe('compactJson', () => {
  test('shows a dash for null and undefined', () => {
    expect(compactJson(null)).toBe('—');
    expect(compactJson(undefined)).toBe('—');
  });
  test('writes values on one line', () => {
    expect(compactJson({ a: [1, 2] })).toBe('{"a":[1,2]}');
    expect(compactJson('x')).toBe('"x"');
  });
  test('cuts long values', () => expect(compactJson('x'.repeat(200)).length).toBe(80));
});

describe('collidingLineages', () => {
  test('finds lineages that share a label', () => {
    const rows = [{ lineage: 'a', label: 'Loan' }, { lineage: 'b', label: 'Loan' }, { lineage: 'c', label: 'Card' }];
    expect([...collidingLineages(rows)].sort()).toEqual(['a', 'b']);
  });
  test('finds none when labels differ', () => expect(collidingLineages([{ lineage: 'a', label: 'x' }]).size).toBe(0));
});

describe('differenceNote', () => {
  test('says which side holds more', () => {
    expect(differenceNote('35', 'Card twin')).toBe('more on Card twin');
    expect(differenceNote('-0.5', 'Card twin')).toBe('less on Card twin');
  });
  test('says nothing for no difference or a missing one', () => {
    expect(differenceNote('0', 'Card twin')).toBe('no difference');
    expect(differenceNote('0.00', 'Card twin')).toBe('no difference');
    expect(differenceNote(null, 'Card twin')).toBe('not on both accounts');
  });
});
