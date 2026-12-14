export function formatAccountAmount(amount: string, currency = 'USD', fullPrecision = false) {
  if (fullPrecision) return amount;
  const format = new Intl.NumberFormat('en-US', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  // Intl accepts decimal strings without converting their digits to a binary float.
  return format.format(amount as unknown as number);
}

export function normalizeDecimal(amount: string) {
  return amount.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^-0$/, '0');
}

export const accountCurrencies = ['USD', ...Intl.supportedValuesOf('currency').filter(code => code !== 'USD')];
