import { formatMoney } from './account-money';
import type { Display } from './presentation';

/** One position amount as the account overview shows it. A position is always an amount in the account's currency:
 *  rounded to cents, or in full when the position is not rounded. */
export function formatPositionAmount(_display: Display, _name: string, amount: string, currency: string, fullPrecision: boolean, signed = false) {
  return formatMoney(amount, currency, { precision: fullPrecision ? 'full' : 'standard', signed });
}
