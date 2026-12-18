import { formatAmount, formatMoney } from '../lib/account-money';

/** An amount in tabular figures. Inside one account's screens it is the number alone, since the screen names the
 *  account's currency once; give `currency` only where amounts of different accounts sit side by side. */
export function Money({ amount, currency, precision, signed }: {
  amount: string; currency?: string; precision?: 'standard' | 'full'; signed?: boolean;
}) {
  return <span className="money">{currency ? formatMoney(amount, currency, { precision, signed }) : formatAmount(amount, { precision, signed })}</span>;
}

/** Names the one currency of the amounts around it, where no account header does: a dialog, a preview. */
export function AmountsIn({ currency }: { currency: string }) {
  return <p className="amounts-in">Amounts in {currency}</p>;
}
