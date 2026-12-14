import { describe, expect, test } from 'bun:test';
import type { Display } from './presentation';
import { formatPositionAmount } from './position-amount';

const display = { positions: [
  { name: 'interest', label: 'Interest', unit: 'currency' },
  { name: 'rate', label: 'Rate', unit: 'rate' },
  { name: 'plain', label: 'Plain' },
] } as unknown as Display;

describe('formatPositionAmount', () => {
  test('rounds a currency position to cents', () =>
    expect(formatPositionAmount(display, 'interest', '12.3456', 'USD', false)).toBe('$12.35'));
  test('keeps every decimal of an unrounded currency position, with the symbol', () =>
    expect(formatPositionAmount(display, 'interest', '12.345678', 'USD', true)).toBe('$12.345678'));
  test('shows a non-currency unit as the overview always has', () =>
    expect(formatPositionAmount(display, 'rate', '0.045', 'USD', false)).toBe('$0.05'));
  test('shows an unknown or unit-less position as an amount', () => {
    expect(formatPositionAmount(display, 'plain', '5', 'USD', false)).toBe('$5.00');
    expect(formatPositionAmount(display, 'plain', '5.123456', 'USD', true)).toBe('5.123456');
    expect(formatPositionAmount(display, 'missing', '5', 'USD', false)).toBe('$5.00');
  });
});
