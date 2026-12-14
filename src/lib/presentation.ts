import type { AccountTypeDisplay } from '../account-api';
import { formatAccountAmount, normalizeDecimal } from './account-money';

export type Display = AccountTypeDisplay;

export function labelOf(list: { name: string; label: string }[], name: string): string {
  return list.find(item => item.name === name)?.label ?? name;
}

export const positionLabel = (display: Display, name: string) => labelOf(display.positions, name);
export const transactionLabel = (display: Display, name: string) => labelOf(display.transaction_types, name);
export const propertyLabel = (display: Display, name: string) => labelOf(display.properties, name);
export const isAccrual = (display: Display, type: string) =>
  display.transaction_types.some(item => item.name === type && item.accrual);

/** Multiplies a decimal string by 100 by moving its point, without floating point. */
function hundredfold(value: string) {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(normalizeDecimal(value));
  if (!match) return undefined;
  const [, sign, whole, fraction = ''] = match;
  const digits = fraction.padEnd(2, '0');
  const moved = (whole + digits.slice(0, 2)).replace(/^0+(?=\d)/, '');
  return (sign === '-' ? sign : '') + moved + (digits.length > 2 ? '.' + digits.slice(2) : '');
}

export function formatUnitValue(value: string, unit: string | undefined, currency: string): string {
  switch (unit) {
    case 'currency': return formatAccountAmount(value, currency);
    case 'rate': {
      const percent = hundredfold(value);
      return percent === undefined ? value : percent + '%';
    }
    case 'percent': return value + '%';
    case 'years':
    case 'months':
    case 'days': return value + ' ' + unit;
    default: return value;
  }
}
