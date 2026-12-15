import { formatMoney } from '../lib/account-money';

/** A money amount: ISO code and number on one line, in tabular figures. */
export function Money({ amount, currency, precision, signed }: {
  amount: string; currency?: string; precision?: 'standard' | 'full'; signed?: boolean;
}) {
  return <span className="money">{formatMoney(amount, currency, { precision, signed })}</span>;
}
