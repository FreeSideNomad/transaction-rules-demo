const NBSP = '\u00a0';

type MoneyOptions = { precision?: 'standard' | 'full'; signed?: boolean };

/** An amount as `1,234.56`, without a currency: for a screen that shows one account and names its currency once.
 *  At most 6 decimals. */
export function formatAmount(amount: string, options: MoneyOptions = {}) {
  const full = options.precision === 'full';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: full ? 6 : 2,
    roundingMode: 'halfExpand',
    signDisplay: options.signed ? 'exceptZero' : 'negative',
  // Intl accepts decimal strings without converting their digits to a binary float.
  } as Intl.NumberFormatOptions).format(amount as unknown as number);
}

/** Money as `CODE 1,234.56`: the ISO code, a no-break space, then the signed number. For where amounts of different
 *  accounts, and so perhaps different currencies, sit side by side: the Accounts list and comparisons. */
export function formatMoney(amount: string, currency = 'USD', options: MoneyOptions = {}) {
  return currency.toUpperCase() + NBSP + formatAmount(amount, options);
}

/** A plain decimal, grouped, with at most `maxDecimals` (6) decimals. */
export function formatDecimal(value: string, maxDecimals = 6) {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxDecimals, roundingMode: 'halfExpand',
  } as Intl.NumberFormatOptions).format(value as unknown as number);
}

export function normalizeDecimal(amount: string) {
  return amount.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^-0$/, '0');
}

export const accountCurrencies = ['USD', ...Intl.supportedValuesOf('currency').filter(code => code !== 'USD')];
