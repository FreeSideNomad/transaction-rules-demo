import { describe, expect, test } from 'bun:test';
import type { Display } from './presentation';
import { formatPositionAmount } from './position-amount';

const display = { positions: [
  { name: 'interest', label: 'Interest', unit: 'currency' },
  { name: 'rate', label: 'Rate', unit: 'rate' },
  { name: 'plain', label: 'Plain' },
] } as unknown as Display;

const nb = '\u00a0';
describe('formatPositionAmount', () => {
  test('rounds a currency position to cents', () =>
    expect(formatPositionAmount(display, 'interest', '12.3456', 'USD', false)).toBe(`USD${nb}12.35`));
  test('shows an unrounded currency position with up to 6 decimals', () =>
    expect(formatPositionAmount(display, 'interest', '12.34567891', 'USD', true)).toBe(`USD${nb}12.345679`));
  test('shows a non-currency unit as money when rounded', () =>
    expect(formatPositionAmount(display, 'rate', '0.045', 'USD', false)).toBe(`USD${nb}0.05`));
  test('shows an unrounded position as money whatever unit an old document gave it: a position is always a currency amount', () =>
    expect(formatPositionAmount(display, 'rate', '0.045123456', 'USD', true)).toBe(`USD${nb}0.045123`));
  test('is the number alone without a currency, for a screen that names the currency once', () => {
    expect(formatPositionAmount(display, 'interest', '1234.5', undefined, false)).toBe('1,234.50');
    expect(formatPositionAmount(display, 'interest', '12.34567891', undefined, true)).toBe('12.345679');
  });
  test('shows an unknown or unit-less position as money', () => {
    expect(formatPositionAmount(display, 'plain', '5', 'USD', false)).toBe(`USD${nb}5.00`);
    expect(formatPositionAmount(display, 'plain', '5.123456', 'USD', true)).toBe(`USD${nb}5.123456`);
    expect(formatPositionAmount(display, 'missing', '5', 'USD', false)).toBe(`USD${nb}5.00`);
  });
});
