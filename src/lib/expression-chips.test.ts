import { describe, expect, test } from 'bun:test';
import { chipSegments, type ChipNames } from './expression-chips';

const names: ChipNames = { positions: ['balance'], properties: ['margin'], dates: ['maturity'], rates: ['interest'] };
const label = (_kind: string, name: string) => name === 'margin' ? 'Margin over base' : undefined;

describe('chipSegments', () => {
  test('names a position, property and date by label, or by a readable form of the name', () => {
    const parts = chipSegments('account.balance + account.margin - account.maturity', names, label);
    expect(parts.filter(p => p.kind !== 'text').map(p => [p.kind, p.label])).toEqual([
      ['position', 'Balance'], ['property', 'Margin over base'], ['date', 'Maturity']]);
  });
  test('keeps every other character, so the parts join back to the source', () => {
    const source = 'round( (accountType.interest.get_fee(value_date, 0, account.balance) + 1) / 365, 10)';
    expect(chipSegments(source, names, label).map(p => p.text).join('')).toBe(source);
  });
  test('a rate call is one chip and its arguments stay text', () => {
    const parts = chipSegments('accountType.interest.get_fee(value_date, 0, 1)', names, label);
    expect(parts[0]).toMatchObject({ kind: 'rate', text: 'accountType.interest.get_fee', label: 'Interest fee' });
    expect(parts.find(p => p.text === 'value_date')).toMatchObject({ kind: 'variable' });
  });
  test('functions are chips, and unknown names stay text', () => {
    const parts = chipSegments('round(account.nothing, 2)', names, label);
    expect(parts[0]).toMatchObject({ kind: 'function', text: 'round', label: 'round' });
    expect(parts.some(p => p.kind === 'text' && p.text.includes('account.nothing'))).toBe(true);
  });
  test('transaction.amount is a variable', () => {
    expect(chipSegments('transaction.amount', names, label)[0]).toMatchObject({ kind: 'variable', label: 'Transaction amount' });
  });
});
