import { formatAccountAmount, formatPreciseAmount } from './account-money';
import type { Display } from './presentation';

/** One position amount as the account overview shows it: an unrounded position the Account Type calls money is money with all its decimals. */
export function formatPositionAmount(display: Display, name: string, amount: string, currency: string, fullPrecision: boolean) {
  const unit = display.positions.find(known => known.name === name)?.unit;
  return fullPrecision && unit === 'currency'
    ? formatPreciseAmount(amount, currency)
    : formatAccountAmount(amount, currency, fullPrecision);
}
