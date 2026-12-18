import { formatAmount, formatMoney } from './account-money';
import type { Display } from './presentation';

/** One position amount as the account overview shows it. A position is always an amount in the account's currency:
 *  rounded to cents, or in full when the position is not rounded. Without a `currency` it is the number alone, for
 *  a screen that names the account's currency once. */
export function formatPositionAmount(_display: Display, _name: string, amount: string, currency: string | undefined, fullPrecision: boolean, signed = false) {
  const options = { precision: fullPrecision ? 'full' as const : 'standard' as const, signed };
  return currency ? formatMoney(amount, currency, options) : formatAmount(amount, options);
}
