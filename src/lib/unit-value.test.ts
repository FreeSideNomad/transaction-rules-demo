import { expect, test } from 'bun:test';
import { formatUnitValue } from './presentation';
const nb = ' ';
test('currency unit values use the code where one is given', () => expect(formatUnitValue('1500', 'currency', 'USD')).toBe(`USD${nb}1,500.00`));
test('a currency unit value inside one account is the number alone', () => expect(formatUnitValue('1500', 'currency')).toBe('1,500.00'));
test('rates never show more than 6 decimals', () => expect(formatUnitValue('0.0412345678', 'rate', 'USD')).toBe('4.123457%'));
test('percent values never show more than 6 decimals', () => expect(formatUnitValue('1.12345678', 'percent', 'USD')).toBe('1.123457%'));
test('short rates keep their form', () => expect(formatUnitValue('0.045', 'rate', 'USD')).toBe('4.5%'));
test('non-decimal plain values are unchanged', () => expect(formatUnitValue('abc', undefined, 'USD')).toBe('abc'));
