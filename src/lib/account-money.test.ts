import { describe, expect, test } from 'bun:test';
import { formatAmount, formatDecimal, formatMoney } from './account-money';

const nb = ' ';

describe('formatMoney', () => {
  test('prefixes the ISO code, not a symbol', () => expect(formatMoney('1000', 'USD')).toBe(`USD${nb}1,000.00`));
  test('defaults to USD', () => expect(formatMoney('5')).toBe(`USD${nb}5.00`));
  test('upper-cases the code', () => expect(formatMoney('5', 'eur')).toBe(`EUR${nb}5.00`));
  test('groups 15 integer digits', () =>
    expect(formatMoney('-999999999999999', 'USD')).toBe(`USD${nb}-999,999,999,999,999.00`));
  test('keeps digits beyond float precision', () =>
    expect(formatMoney('123456789012345.67', 'USD')).toBe(`USD${nb}123,456,789,012,345.67`));
  test('puts the sign on the number', () => expect(formatMoney('-12.5', 'CAD')).toBe(`CAD${nb}-12.50`));
  test('rounds standard amounts half away from zero to cents', () => {
    expect(formatMoney('12.345', 'USD')).toBe(`USD${nb}12.35`);
    expect(formatMoney('-12.345', 'USD')).toBe(`USD${nb}-12.35`);
  });
  test('shows negative zero as zero', () => expect(formatMoney('-0.001', 'USD')).toBe(`USD${nb}0.00`));
  test('full precision keeps at least 2 decimals', () =>
    expect(formatMoney('4.5', 'USD', { precision: 'full' })).toBe(`USD${nb}4.50`));
  test('full precision trims trailing zeros past the 2nd decimal', () =>
    expect(formatMoney('4.501200', 'USD', { precision: 'full' })).toBe(`USD${nb}4.5012`));
  test('full precision caps at 6 decimals, rounding half away from zero', () => {
    expect(formatMoney('0.1234565', 'USD', { precision: 'full' })).toBe(`USD${nb}0.123457`);
    expect(formatMoney('-0.0000005', 'USD', { precision: 'full' })).toBe(`USD${nb}-0.000001`);
    expect(formatMoney('1.123456789012', 'USD', { precision: 'full' })).toBe(`USD${nb}1.123457`);
  });
  test('signed marks positives and leaves zero unmarked', () => {
    expect(formatMoney('12.5', 'USD', { signed: true })).toBe(`USD${nb}+12.50`);
    expect(formatMoney('-3', 'USD', { signed: true })).toBe(`USD${nb}-3.00`);
    expect(formatMoney('0', 'USD', { signed: true })).toBe(`USD${nb}0.00`);
  });
  test('never contains a dollar sign', () => expect(formatMoney('1', 'USD')).not.toContain('$'));
});

describe('formatDecimal', () => {
  test('caps at 6 decimals', () => expect(formatDecimal('0.12345678')).toBe('0.123457'));
  test('keeps short values as they are', () => expect(formatDecimal('5.25')).toBe('5.25'));
  test('honours a smaller cap', () => expect(formatDecimal('1.23456', 2)).toBe('1.23'));
  test('groups thousands', () => expect(formatDecimal('1234567.5')).toBe('1,234,567.5'));
});

describe('formatAmount', () => {
  test('is the number alone, for a screen that names its one currency once', () => {
    expect(formatAmount('1000')).toBe('1,000.00');
    expect(formatAmount('-12.345')).toBe('-12.35');
    expect(formatAmount('4.501200', { precision: 'full' })).toBe('4.5012');
    expect(formatAmount('12.5', { signed: true })).toBe('+12.50');
  });
  test('is the number formatMoney puts after the code', () =>
    expect(formatMoney('123456789012345.67', 'EUR')).toBe(`EUR${nb}${formatAmount('123456789012345.67')}`));
});
