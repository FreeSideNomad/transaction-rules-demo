import type { AccountMode, AccountPosting, AccountTypeDisplay } from '../account-api';
import { formatAmount, formatDecimal, formatMoney, normalizeDecimal } from './account-money';
import { displayModelName } from './model-name';

export type Display = AccountTypeDisplay;
export type Origin = Display['ledger']['default_filters']['origins'][number];

export const modeLabels: Record<AccountMode, string> = { live: 'Live', forecast: 'Forecast' };
export const originLabels: Record<Origin, string> = { external: 'External', engine: 'Engine', adjustment: 'Adjustment' };

export const originOf = (row: AccountPosting): Origin =>
  row.adjustment ? 'adjustment' : row.systemGenerated ? 'engine' : 'external';

/** The engine's label when it described the type, else the label the author wrote, else the name: a label never depends on whether the draft is valid. */
export function labelWithin(list: { name: string; label: string }[], authored: Record<string, { label?: string }> | undefined, name: string): string {
  return list.find(item => item.name === name)?.label ?? authored?.[name]?.label ?? name;
}

export function labelOf(list: { name: string; label: string }[], name: string): string {
  return list.find(item => item.name === name)?.label ?? name;
}

export const positionLabel = (display: Display, name: string) => labelOf(display.positions, name);
export const transactionLabel = (display: Display, name: string) => labelOf(display.transaction_types, name);
export const propertyLabel = (display: Display, name: string) => labelOf(display.properties, name);
export const isAccrual = (display: Display, type: string) =>
  display.transaction_types.some(item => item.name === type && item.accrual);

/** Multiplies a decimal string by 100 by moving its point, without floating point. */
function hundredfold(value: string) {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(normalizeDecimal(value));
  if (!match) return undefined;
  const [, sign, whole, fraction = ''] = match;
  const digits = fraction.padEnd(2, '0');
  const moved = (whole + digits.slice(0, 2)).replace(/^0+(?=\d)/, '');
  return (sign === '-' ? sign : '') + moved + (digits.length > 2 ? '.' + digits.slice(2) : '');
}

/**
 * A percentage as the fraction the engine takes: "1.25" becomes "0.0125". Anything but a plain
 * decimal gives nothing, so that it is never sent on without being divided.
 */
export function fromPercent(value: string) {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value);
  if (!match || !(match[2] + (match[3] ?? ''))) return undefined;
  const [, sign, whole, fraction = ''] = match;
  const digits = whole.padStart(3, '0');
  const units = digits.slice(0, -2).replace(/^0+(?=\d)/, '');
  return normalizeDecimal((sign === '-' ? sign : '') + units + '.' + digits.slice(-2) + fraction);
}

const DECIMAL = /^-?\d+(\.\d+)?$/;
const decimalOrSame = (value: string) => DECIMAL.test(value) ? formatDecimal(value) : value;

/** A value in its unit. A currency value carries its code only when `currency` is given: inside one account's
 *  screens it is the number alone. */
export function formatUnitValue(value: string, unit: string | undefined, currency?: string): string {
  switch (unit) {
    case 'currency': return currency ? formatMoney(value, currency) : formatAmount(value);
    case 'rate': {
      const percent = hundredfold(value);
      return percent === undefined ? decimalOrSame(value) : decimalOrSame(percent) + '%';
    }
    case 'percent': return decimalOrSame(value) + '%';
    case 'years':
    case 'months':
    case 'days': return value + ' ' + unit;
    default: return decimalOrSame(value);
  }
}

export type RuleKind = 'schedule' | 'scheduled_transaction' | 'trigger' | 'rate';
export const ruleKindTitles: Record<RuleKind, string> = {
  schedule: 'Schedules', scheduled_transaction: 'Scheduled transactions', trigger: 'Triggers', rate: 'Rates',
};
const ruleKindOrder = Object.keys(ruleKindTitles) as RuleKind[];

/** A presentation label when one names the same thing, else the humanised id. Rules have no labels of their own. */
export function ruleLabel(display: Display, name: string): string {
  const bare = name.replace(/^account:/, '');
  for (const list of [display.transaction_types, display.properties, display.positions, display.dates]) {
    const found = list.find(item => item.name === bare);
    if (found) return found.label;
  }
  return displayModelName(bare);
}

export const sourceLabel = (source: string) =>
  source === 'product' ? 'Product' : source.startsWith('account') ? 'Account override' : displayModelName(source);

export function groupRules<T extends { kind: string }>(rules: T[]) {
  const known = ruleKindOrder.flatMap(kind => {
    const matching = rules.filter(rule => rule.kind === kind);
    return matching.length ? [{ kind: kind as string, title: ruleKindTitles[kind], rules: matching }] : [];
  });
  const other = rules.filter(rule => !(ruleKindOrder as string[]).includes(rule.kind));
  return other.length ? [...known, { kind: 'other', title: 'Other', rules: other }] : known;
}

/** Singular label for a rule kind given as snake_case or PascalCase. */
export const ruleKindLabel = (kind: string): string =>
  displayModelName(kind.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase());
