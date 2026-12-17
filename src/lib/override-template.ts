import type { Source, Step } from './presentation-doc';

export type OverrideChange = Extract<Step, { kind: 'override' }>['change'];
export type ChangeType = OverrideChange['type'];
export type TierRow = Extract<OverrideChange, { type: 'rate' }>['tiers'][number];
type RuleKind = 'Schedule' | 'ScheduledTransaction' | 'Trigger' | 'Rate';

export interface OverrideNames {
  rates: string[]; schedules: string[]; transactionTypes: string[];
  rules: { kind: RuleKind; name: string }[];
}

/** The change types the structured editor offers, in menu order. */
export const editableChangeTypes: { type: Exclude<ChangeType, 'add_schedule'>; label: string }[] = [
  { type: 'rate', label: 'Replace rate table' },
  { type: 'add_rate', label: 'Add rate table' },
  { type: 'add_scheduled_transaction', label: 'Add scheduled posting' },
  { type: 'suppress', label: 'Suppress rule' },
  { type: 'replace_amount', label: 'Replace amount formula' },
  { type: 'add_trigger', label: 'Add trigger' },
];

const firstTier = (): TierRow => ({ from: '0', to: '100000000', rate: '0' });
// The kinds the API accepts: a rate table is replaced with the rate type, not suppressed.
export const suppressKinds = ['Schedule', 'ScheduledTransaction', 'Trigger'] as const;
export const replaceKinds = ['ScheduledTransaction', 'Trigger'] as const;

export function defaultChange(type: ChangeType, names: OverrideNames): OverrideChange {
  const type0 = names.transactionTypes[0] ?? '';
  switch (type) {
    case 'rate': return { type, name: names.rates[0] ?? '', tiers: [firstTier()] };
    case 'add_rate': return { type, name: '', tiers: [firstTier()] };
    case 'add_scheduled_transaction':
      return { type, name: '', schedule: names.schedules[0] ?? '', timing: 'EndOfDay', transaction_type: type0, amount_expression: '' };
    case 'suppress': {
      const rule = names.rules.find(item => (suppressKinds as readonly string[]).includes(item.kind));
      return { type, kind: (rule?.kind as (typeof suppressKinds)[number] | undefined) ?? 'Schedule', name: rule?.name ?? '' };
    }
    case 'replace_amount': {
      const rule = names.rules.find(item => (replaceKinds as readonly string[]).includes(item.kind));
      return { type, kind: (rule?.kind as (typeof replaceKinds)[number] | undefined) ?? 'ScheduledTransaction', name: rule?.name ?? '', amount_expression: '' };
    }
    case 'add_trigger': return { type, name: '', trigger: type0, generated: type0, amount_expression: '' };
    case 'add_schedule':
      return { type, definition: { name: '', frequency: 'Daily', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'account.start_date' } };
  }
}

/** The change after its type is switched: tiers and the amount formula are kept where both types have them. */
export function switchChange(change: OverrideChange, type: ChangeType, names: OverrideNames): OverrideChange {
  if (change.type === type) return change;
  const next = defaultChange(type, names);
  if ('tiers' in change && 'tiers' in next) return { ...next, tiers: change.tiers };
  if ('amount_expression' in change && 'amount_expression' in next) return { ...next, amount_expression: change.amount_expression };
  return next;
}

/** The first `override-N` that no override step uses yet. */
export function nextOverrideId(steps: readonly Step[]): string {
  const used = new Set(steps.flatMap(step => step.kind === 'override' ? [step.id] : []));
  let n = 1;
  while (used.has('override-' + n)) n++;
  return 'override-' + n;
}

/** A new step of a kind, as the Add step menu adds it: from (or up to) the opening date; an override gets a fresh id and a default change. */
export function newStep(kind: Step['kind'], steps: readonly Step[], names: OverrideNames): Step {
  return kind === 'solve' ? { kind, from: { source: 'opened_on' }, adjust_final: true }
    : kind === 'advance' ? { kind, to: { source: 'opened_on' } }
      : { kind, id: nextOverrideId(steps), from: { source: 'opened_on' }, change: defaultChange('rate', names) };
}

export const changeType = (change: OverrideChange): ChangeType => change.type;

/** A tier's rate as a source: the literal text becomes a fixed value. */
export const tierRateSource = (tier: TierRow): Source => typeof tier.rate === 'string' ? { source: 'fixed', value: tier.rate } : tier.rate;

/** A fixed source is written back as the literal text, anything else stays a source. Empty text stays a source, as the document drops empty strings. */
export const setTierRate = (tier: TierRow, source: Source): TierRow => ({ ...tier, rate: source.source === 'fixed' && source.value !== '' ? source.value : source });

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const namesIn = (list: unknown): string[] =>
  Array.isArray(list) ? list.filter(isObject).map(item => item.name).filter((name): name is string => typeof name === 'string') : [];

/** The names an override can refer to, read from a configuration draft that may be partial. */
export function overrideNames(configuration: Record<string, unknown> | undefined): OverrideNames {
  const c = configuration ?? {};
  const rates = namesIn(c.rates);
  const schedules = namesIn(c.schedule_types);
  return {
    rates, schedules, transactionTypes: namesIn(c.transaction_types),
    rules: [
      ...schedules.map(name => ({ kind: 'Schedule' as const, name })),
      ...namesIn(c.scheduled_transactions).map(name => ({ kind: 'ScheduledTransaction' as const, name })),
      ...namesIn(c.triggered_transactions).map(name => ({ kind: 'Trigger' as const, name })),
      ...rates.map(name => ({ kind: 'Rate' as const, name })),
    ],
  };
}
