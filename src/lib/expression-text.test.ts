import { describe, expect, test } from 'bun:test';
import { insertAt, tokenize, utf16Span } from './expression-text';

describe('expression text', () => {
  test('tokenize keeps positions', () => {
    expect(tokenize('account.principal * 2').map(t => [t.kind, t.text, t.start])).toEqual([
      ['ident', 'account', 0], ['punct', '.', 7], ['ident', 'principal', 8], ['op', '*', 18], ['number', '2', 20]]);
    expect(tokenize("a >= 'x y'").map(t => t.text)).toEqual(['a', '>=', "'x y'"]);
  });
  test('byte spans become string indices', () => {
    expect(utf16Span('a + b', 4, 5)).toEqual([4, 5]);
    expect(utf16Span("'é' + x", 7, 8)).toEqual([6, 7]);
    expect(utf16Span('ab', 1, 99)).toEqual([1, 2]);
  });
  test('insert replaces the selection and selects the first parameter of a call', () => {
    expect(insertAt('', [0, 0], 'account.principal')).toEqual({ value: 'account.principal', selection: [17, 17] });
    expect(insertAt('account.principal', [17, 17], '*')).toEqual({ value: 'account.principal * ', selection: [20, 20] });
    const call = insertAt('account.principal * ', [20, 20], 'accountType.interest.get_rate(date, amount)');
    expect(call.value).toBe('account.principal * accountType.interest.get_rate(date, amount)');
    expect(call.value.slice(...call.selection)).toBe('date');
    const replaced = insertAt(call.value, call.selection, 'value_date');
    expect(replaced.value).toBe('account.principal * accountType.interest.get_rate(value_date, amount)');
    expect(insertAt('x', [0, 1], 'round(value, places)').value).toBe('round(value, places)');
  });
});
