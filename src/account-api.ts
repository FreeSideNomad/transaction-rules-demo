export type AccountMode = 'live' | 'forecast';

export interface AccountTypeDescriptor {
  name: string;
  positions: string[];
  properties: string[];
  dates: string[];
  modes: AccountMode[];
  transactionTypes: string[];
  calendars: string[];
  capabilities: { backValuationDays: number; instalments: boolean };
}

export interface AccountTypeRevision {
  configuration: unknown;
  product_revision: string;
}

export interface AccountOpening {
  mode: AccountMode;
  opened_on: string;
  currency?: string;
  properties: Record<string, string>;
  dates: Record<string, string>;
  calendars?: string[];
  opening_posting?: { transaction_type: string; amount: string };
}

export interface AccountPosting {
  sequence: string;
  parent: string | null;
  type: string;
  valueDate: string;
  actionDate?: string | null;
  positions?: Record<string, string>;
  legacyAdjustment?: AdjustmentAmounts | null;
  amount: string;
  adjustment: boolean;
  systemGenerated: boolean;
  fullPrecision?: boolean;
}

export interface AdjustmentAmounts { previousAmount: string; recalculatedAmount: string }
export interface AccountOperation {
  kind: string;
  valueDate: string;
  actionDate: string;
  input: string | null;
  adjustments: Record<string, AdjustmentAmounts>;
  frozenPostings: string[];
}

export interface RateTier { from: string; to: string; rate: string }
export type OverrideRuleKind = 'Schedule' | 'ScheduledTransaction' | 'Trigger';
export interface ScheduleDefinition {
  name: string;
  frequency: 'Daily' | 'Monthly' | 'MonthEnd';
  end_type: 'NoEnd' | 'EndDate' | 'EndRepeats';
  business_day_adjustment: 'NoAdjustment' | 'NextWorkingDay' | 'PreviousWorkingDay' | 'ClosestWorkingDay' | 'NextWorkingDayThisMonthOrPrevious';
  interval_expression: string;
  start_date_expression: string;
  end_date_expression: string | null;
  number_of_repeats_expression: string | null;
  calendar_names?: string[];
}
export type AccountOverride =
  | { type: 'rate'; name: string; tiers: RateTier[] }
  | { type: 'replace_amount'; kind: 'ScheduledTransaction' | 'Trigger'; name: string; amount_expression: string }
  | { type: 'suppress'; kind: OverrideRuleKind; name: string }
  | { type: 'add_rate'; name: string; tiers: RateTier[] }
  | { type: 'add_schedule'; definition: ScheduleDefinition }
  | { type: 'add_scheduled_transaction'; name: string; schedule?: string; new_schedule?: ScheduleDefinition; timing: 'StartOfDay' | 'EndOfDay'; transaction_type: string; amount_expression: string }
  | { type: 'add_trigger'; name: string; trigger: string; generated: string; amount_expression: string };

export interface AccountTerms {
  openedOn: string;
  overrideOptions: {
    rates: { name: string; tiers: RateTier[] | null }[];
    rules: { kind: OverrideRuleKind; name: string; amountExpression?: string }[];
    transactionTypes: string[];
    schedules: string[];
    calendars: string[];
  };
  effectiveRates: { name: string; source: string; ruleId: string | null; tiers: RateTier[] }[];
  calendars: {
    accountSelection: string[];
    runtimeDefault: string[];
    registered: { name: string; holidays: number; from: string | null; to: string | null }[];
    schedules: { name: string; source: string; adjustment: string; scheduleSelection: string[]; effective: string[] | null }[];
  };
  overrides: { id: string; name: string; from: string; to: string | null; active: boolean }[];
  properties: {
    name: string;
    timeline: { effectiveFrom: string; value: string }[];
    active: { effectiveFrom: string; value: string } | null;
  }[];
  rules: { kind: string; name: string; source: string; ruleId: string | null }[];
}

export type AccountAction =
  | { kind: 'override'; from: string; to?: string; change: AccountOverride }
  | { kind: 'property'; name: string; from: string; value: string }
  | { kind: 'post'; transaction_type: string; amount: string; value_date: string }
  | { kind: 'advance' | 'forecast'; to: string }
  | { kind: 'solve'; from: string; fixed: Record<string, string>; adjust_final: boolean };

export type AccountPreview = AccountView & {
  projection?: {
    through: string;
    positions: AccountView['positions'];
    postings: AccountPosting[];
  } | { payment: string; finalPayment: string; endingPosition: string };
};

export type AccountView = {
  productRevision: string;
  currency: string;
  state: string;
  openedOn: string;
  positions: { name: string; amount: string; fullPrecision?: boolean }[];
} & (
  | { mode: 'live'; businessDate: string; postings: AccountPosting[]; operations: AccountOperation[] }
  | { mode: 'forecast'; instalments: { date: string; amount: string; fixed: boolean; adjusted: boolean }[] }
);

export type AccountEngineAction = Exclude<AccountAction, { kind: 'override' }>
  | (Extract<AccountAction, { kind: 'override' }> & { id: string });

export interface AccountEngineApi {
  describeType(configuration: unknown): Promise<AccountTypeDescriptor>;
  open(revision: AccountTypeRevision, inputs: AccountOpening): Promise<AccountView>;
  inspect(revision: AccountTypeRevision, state: string): Promise<AccountView>;
  terms(revision: AccountTypeRevision, state: string, date: string): Promise<AccountTerms>;
  preview(revision: AccountTypeRevision, state: string, action: AccountEngineAction): Promise<AccountPreview>;
}

export interface PublishedAccountType extends AccountTypeRevision {
  descriptor: AccountTypeDescriptor;
}

export interface ConfiguredAccount {
  id: string;
  label: string;
  revision: number;
  snapshot: AccountView;
}

export interface AccountDetail {
  record: ConfiguredAccount;
  product: PublishedAccountType;
}

export class AccountRevisionConflict extends Error {
  constructor() {
    super('This account changed in another tab. Review a fresh preview before applying.');
  }
}

export type AccountApi = import('./account-rest').AccountRestService;
