import { displayModelName } from './model-name';
export type Op = 'Credit' | 'Debit' | 'Set';
export type Timing = 'StartOfDay' | 'EndOfDay';
export type Frequency = 'Daily' | 'Monthly';
export type EndType = 'NoEnd' | 'EndDate' | 'EndRepeats';
export type Adjustment =
  | 'AnyDay'
  | 'NextBusinessDay'
  | 'PreviousBusinessDay'
  | 'ClosestBusinessDayOrNext'
  | 'NextBusinessDayThisMonthOrPrevious';
/** Every business-day rule the engine knows. Exhaustive, so an engine rename or addition fails to compile here. */
const ADJUSTMENT_SET: Record<Adjustment, true> = {
  AnyDay: true, NextBusinessDay: true, PreviousBusinessDay: true, ClosestBusinessDayOrNext: true, NextBusinessDayThisMonthOrPrevious: true,
};
/** Readable names come from the engine's names, as everywhere else in the app (`displayModelName`). */
export const ADJUSTMENT_LABELS = Object.fromEntries(
  (Object.keys(ADJUSTMENT_SET) as Adjustment[]).map(a => [a, a === 'AnyDay' ? 'No adjustment' : displayModelName(a)]),
) as Record<Adjustment, string>;
export const ADJUSTMENTS = Object.keys(ADJUSTMENT_SET) as Adjustment[];
export interface Rule { name: string; expression: string; reason: string }
export interface TransactionType {
  name: string; rules: [Op, string][]; maximum_precision: boolean;
  frozen?: boolean; internal?: boolean; validations?: Rule[];
}
export interface ScheduleType {
  name: string; frequency: Frequency; end_type: EndType;
  business_day_adjustment?: Adjustment; calendar_names?: string[];
  interval_expression: string; start_date_expression: string;
  /** Monthly only: the day the dates fall on, or the last day of a shorter month, so '31' is always the month end. */
  day_of_month_expression?: string | null;
  end_date_expression?: string | null; number_of_repeats_expression?: string | null;
}
/** What the app offers as a schedule's frequency. The engine writes a month end as monthly on day 31. */
export type FrequencyChoice = Frequency | 'MonthEnd';
export const frequencyChoice = (s: Pick<ScheduleType, 'frequency' | 'day_of_month_expression'>): FrequencyChoice =>
  s.frequency === 'Monthly' && s.day_of_month_expression?.trim() === '31' ? 'MonthEnd' : s.frequency;
export const frequencyFields = (choice: FrequencyChoice): Pick<ScheduleType, 'frequency' | 'day_of_month_expression'> =>
  choice === 'MonthEnd' ? { frequency: 'Monthly', day_of_month_expression: '31' } : { frequency: choice, day_of_month_expression: undefined };
export interface ScheduledTransaction { name: string; schedule: string; timing: Timing; transaction_type: string; amount_expression: string }
export interface TriggeredTransaction { name: string; trigger: string; generated: string; amount_expression: string }
export interface Instalment { timing: Timing; schedule: string; transaction_type: string; solve_for_zero: string; solve_for_date: string }
export interface RateTier { from: string; to: string; rate: string }
export interface RateType { name: string; tiers: Record<string, RateTier[]> }
export interface Configuration {
  name: string; positions: string[]; properties: string[]; dates: string[]; rates: RateType[];
  transaction_types: TransactionType[]; schedule_types: ScheduleType[];
  scheduled_transactions: ScheduledTransaction[]; triggered_transactions: TriggeredTransaction[];
  instalment?: Instalment | null; version?: number | null; compatible_versions?: number[] | null;
  max_back_value_days?: number | null; constraints?: Rule[]; replay_minimums?: Record<string, string> | null;
  calendars?: unknown[];
  [key: string]: unknown;
}

/** A configuration written for transaction-rules 0.4, with the names 0.5 changed. It returns `value` itself when there are none. */
export function upgradedConfiguration(value: Record<string, unknown>): Record<string, unknown> {
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const out = { ...value };
  let changed = false;
  if (Array.isArray(value.schedule_types)) out.schedule_types = value.schedule_types.map((s: unknown) => {
    if (!isObject(s) || s.frequency !== 'MonthEnd') return s;
    changed = true;
    return { ...s, ...frequencyFields('MonthEnd') };
  });
  if (isObject(value.instalment) && 'solve_for_zero_position' in value.instalment) {
    const { solve_for_zero_position, ...rest } = value.instalment;
    out.instalment = { solve_for_zero: solve_for_zero_position, ...rest };
    changed = true;
  }
  return changed ? out : value;
}

const LISTS = [
  'positions', 'properties', 'dates', 'rates', 'transaction_types',
  'schedule_types', 'scheduled_transactions', 'triggered_transactions',
] as const;

/** Fills missing lists with [] so readers never crash on a partial draft. */
export function asConfiguration(value: Record<string, unknown>): Configuration {
  const out: Record<string, unknown> = { ...value };
  for (const key of LISTS) if (!Array.isArray(out[key])) out[key] = [];
  if (typeof out.name !== 'string') out.name = '';
  return out as Configuration;
}

const ITEM_LISTS = ['transaction_types', 'scheduled_transactions', 'triggered_transactions', 'schedule_types', 'rates', 'constraints'] as const;
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Describes the first shape problem that would make the structured editor throw, or undefined when it is safe. */
export function configurationProblem(value: Record<string, unknown>): string | undefined {
  for (const key of LISTS) if (key in value && value[key] !== undefined && !Array.isArray(value[key])) return `${key} is not a list.`;
  if (value.constraints !== undefined && !Array.isArray(value.constraints)) return 'constraints is not a list.';
  for (const key of ITEM_LISTS) {
    const list = value[key];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const item: unknown = list[i];
      const at = `${key}[${i}]`;
      if (!isObject(item)) return `${at} is not an object.`;
      if (key === 'schedule_types') {
        if (item.calendar_names !== undefined && !Array.isArray(item.calendar_names)) return `${at}.calendar_names is not a list.`;
        continue;
      }
      if (key === 'rates') {
        if (item.tiers !== undefined && !isObject(item.tiers)) return `${at}.tiers is not an object.`;
        continue;
      }
      if (key !== 'transaction_types') continue;
      if (!Array.isArray(item.rules)) return `${at} has no rules list.`;
      for (let r = 0; r < item.rules.length; r++) {
        const rule: unknown = item.rules[r];
        if (!Array.isArray(rule) || rule.length !== 2) return `${at}.rules[${r}] is not an [op, position] pair.`;
      }
      if (item.validations !== undefined) {
        if (!Array.isArray(item.validations)) return `${at}.validations is not a list.`;
        for (let v = 0; v < item.validations.length; v++) if (!isObject(item.validations[v])) return `${at}.validations[${v}] is not an object.`;
      }
    }
  }
  return undefined;
}
