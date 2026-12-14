import { describe, expect, test } from 'bun:test';
import type { AccountPosting } from '../account-api';
import { childrenBySequence, movedPositions, parentOf, withTriggeringParents } from './posting-tree';

function posting(sequence: string, parent: string | null, positions: Record<string, string>): AccountPosting {
  return {
    sequence, parent, type: 'x', valueDate: '2026-01-01', amount: '0',
    adjustment: false, systemGenerated: false, fullPrecision: false, positions,
  };
}

const payment = posting('10', null, { payment_clearing: '100', fees: '10' });
const fees = posting('11', '10', { fees: '0', payment_clearing: '90' });
const cash = posting('12', '10', { cash_advances: '110', payment_clearing: '0' });
const other = posting('9', null, { fees: '10', payment_clearing: '100' });
const shuffled = [cash, other, payment, fees];

describe('posting tree', () => {
  test('children are ordered numerically regardless of input order', () => {
    const map = childrenBySequence(shuffled);
    expect(map.get('10')?.map((r) => r.sequence)).toEqual(['11', '12']);
    expect(map.has('9')).toBe(false);
  });

  test('parentOf resolves the parent or undefined', () => {
    expect(parentOf(shuffled, fees)).toBe(payment);
    expect(parentOf(shuffled, payment)).toBeUndefined();
  });

  test('movedPositions lists sorted names that changed against the previous posting', () => {
    expect(movedPositions(shuffled, fees)).toEqual(['fees', 'payment_clearing']);
    expect(movedPositions(shuffled, cash)).toEqual(['cash_advances', 'payment_clearing']);
  });

  test('format-only differences are not movement', () => {
    const a = posting('1', null, { fees: '10' });
    const b = posting('2', null, { fees: '10.00' });
    expect(movedPositions([b, a], b)).toEqual([]);
  });
});

describe('withTriggeringParents', () => {
  const rows = [other, payment, fees, cash];
  const only = (...sequences: string[]) => (row: AccountPosting) => sequences.includes(row.sequence);
  test('a shown child brings its parent back', () => {
    expect(withTriggeringParents(rows, only('11'), () => true).map(row => row.sequence)).toEqual(['10', '11']);
  });
  test('a parent the filter rules out stays hidden', () => {
    expect(withTriggeringParents(rows, only('11'), row => row.sequence !== '10').map(row => row.sequence)).toEqual(['11']);
  });
});
