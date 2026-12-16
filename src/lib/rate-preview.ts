import { compareDecimal, isRealDate, type RateTable } from './rate-tables';

const isNumber = (text: string) => /^-?\d+(\.\d+)?$/.test(text);

/** The tier a balance falls in on a date: latest version effective on or before it, then the tier. */
export function ratePreview(table: RateTable, balance: string, date: string): { date: string; tier: number; percent: string } | undefined {
  if (!isNumber(balance) || !isRealDate(date)) return undefined;
  const version = table.versions
    .filter(v => isRealDate(v.date) && v.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!version) return undefined;
  const index = version.tiers.findIndex(t => isNumber(t.from) && isNumber(t.to)
    && compareDecimal(t.from, balance) <= 0 && compareDecimal(balance, t.to) < 0);
  return index < 0 ? undefined : { date: version.date, tier: index + 1, percent: version.tiers[index].percent };
}
