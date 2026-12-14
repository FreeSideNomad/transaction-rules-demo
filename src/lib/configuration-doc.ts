export type Op = 'Credit' | 'Debit' | 'Set';
export type Timing = 'StartOfDay' | 'EndOfDay';
export type Frequency = 'Daily' | 'Monthly' | 'MonthEnd';
export type EndType = 'NoEnd' | 'EndDate' | 'EndRepeats';
export type Adjustment =
  | 'NoAdjustment'
  | 'NextWorkingDay'
  | 'PreviousWorkingDay'
  | 'ClosestWorkingDay'
  | 'NextWorkingDayThisMonthOrPrevious';
export interface Rule { name: string; expression: string; reason: string }
export interface TransactionType {
  name: string; rules: [Op, string][]; maximum_precision: boolean;
  frozen?: boolean; internal?: boolean; validations?: Rule[];
}
export interface ScheduleType {
  name: string; frequency: Frequency; end_type: EndType;
  business_day_adjustment?: Adjustment; calendar_names?: string[];
  interval_expression: string; start_date_expression: string;
  end_date_expression?: string | null; number_of_repeats_expression?: string | null;
}
export interface ScheduledTransaction { name: string; schedule: string; timing: Timing; transaction_type: string; amount_expression: string }
export interface TriggeredTransaction { name: string; trigger: string; generated: string; amount_expression: string }
export interface Instalment { timing: Timing; schedule: string; transaction_type: string; solve_for_zero_position: string; solve_for_date: string }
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
