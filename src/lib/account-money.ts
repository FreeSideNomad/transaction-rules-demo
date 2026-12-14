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
