import { formatAccountAmount, formatPreciseAmount } from './account-money';
import { formatUnitValue, type Display } from './presentation';

/** One position amount as the Account Type presents it: money with its decimals, a unit value, or a plain amount. */
export function formatPositionAmount(display: Display, name: string, amount: string, currency: string, fullPrecision: boolean) {
  const unit = display.positions.find(known => known.name === name)?.unit;
  if (unit === 'currency') return fullPrecision ? formatPreciseAmount(amount, currency) : formatAccountAmount(amount, currency);
  if (unit) return formatUnitValue(amount, unit, currency);
  return formatAccountAmount(amount, currency, fullPrecision);
}
