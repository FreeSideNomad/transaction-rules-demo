const NBSP = '\u00a0';

type MoneyOptions = { precision?: 'standard' | 'full'; signed?: boolean };

/** Money as `CODE 1,234.56`: the ISO code, a no-break space, then the signed number. At most 6 decimals. */
export function formatMoney(amount: string, currency = 'USD', options: MoneyOptions = {}) {
  const full = options.precision === 'full';
  const number = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: full ? 6 : 2,
    roundingMode: 'halfExpand',
    signDisplay: options.signed ? 'exceptZero' : 'negative',
  // Intl accepts decimal strings without converting their digits to a binary float.
  } as Intl.NumberFormatOptions).format(amount as unknown as number);
  return currency.toUpperCase() + NBSP + number;
}

/** A plain decimal, grouped, with at most `maxDecimals` (6) decimals. */
export function formatDecimal(value: string, maxDecimals = 6) {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxDecimals, roundingMode: 'halfExpand',
  } as Intl.NumberFormatOptions).format(value as unknown as number);
}

export function formatAccountAmount(amount: string, currency = 'USD', fullPrecision = false) {
  if (fullPrecision) return amount;
  const format = new Intl.NumberFormat('en-US', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  // Intl accepts decimal strings without converting their digits to a binary float.
  return format.format(amount as unknown as number);
}

/** Money that keeps every decimal of an unrounded amount, such as accrued interest. */
export function formatPreciseAmount(amount: string, currency: string) {
  const decimals = normalizeDecimal(amount).split('.')[1]?.length ?? 0;
  const format = new Intl.NumberFormat('en-US', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: Math.min(100, Math.max(2, decimals)),
  });
  return format.format(amount as unknown as number);
}

export function normalizeDecimal(amount: string) {
  return amount.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^-0$/, '0');
}

export const accountCurrencies = ['USD', ...Intl.supportedValuesOf('currency').filter(code => code !== 'USD')];
