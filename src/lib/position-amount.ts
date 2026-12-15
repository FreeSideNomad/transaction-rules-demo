import { formatDecimal, formatMoney } from './account-money';
import { isPositiveAmount } from './comparison';
import type { Display } from './presentation';

/** One position amount as the account overview shows it: money, unless an unrounded position has a unit other than currency. */
export function formatPositionAmount(display: Display, name: string, amount: string, currency: string, fullPrecision: boolean, signed = false) {
  if (!fullPrecision) return formatMoney(amount, currency, { signed });
  const unit = display.positions.find(known => known.name === name)?.unit;
  return !unit || unit === 'currency'
    ? formatMoney(amount, currency, { precision: 'full', signed })
    : (signed && isPositiveAmount(amount) ? '+' : '') + formatDecimal(amount);
}
