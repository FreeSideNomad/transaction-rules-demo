import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import mortgagePresentationJson from '../../engine/fixtures/mortgage.presentation.json';
import savingsJson from '../../engine/fixtures/tiered-savings-v2.json';
import savingsPresentationJson from '../../engine/fixtures/tiered-savings.presentation.json';
import { asConfiguration } from './configuration-doc';
import { rename, renameInExpression, transactionTypeUses, usesOf } from './configuration-rename';
import { same, type Presentation } from './presentation-doc';

const mortgage = asConfiguration(mortgageJson as Record<string, unknown>);
const mortgageP = mortgagePresentationJson as unknown as Presentation;
const savings = asConfiguration(savingsJson as Record<string, unknown>);
const savingsP = savingsPresentationJson as unknown as Presentation;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const ok = (r: ReturnType<typeof rename>) => {
  if ('problem' in r) throw new Error(r.problem);
  return r;
};

describe('renameInExpression', () => {
  test('replaces only account.<name> tokens and keeps spacing', () => {
    expect(renameInExpression('account.accrued + x.accrued + account . accrued[value_date]', 'position', 'accrued', 'accrued_interest'))
      .toBe('account.accrued_interest + x.accrued + account . accrued_interest[value_date]');
  });
  test('rates are accountType.<name>. only', () => {
    expect(renameInExpression('accountType.interest.get_rate(value_date, account.interest)', 'rate', 'interest', 'base'))
      .toBe('accountType.base.get_rate(value_date, account.interest)');
  });
  test('ignores strings, chained members and unrelated roots', () => {
    expect(renameInExpression("a.account.x + account.x + 'account.x'", 'property', 'x', 'y')).toBe("a.account.x + account.y + 'account.x'");
  });
});

describe('rename', () => {
  test('position follows rules, expressions and labels', () => {
    const r = ok(rename(mortgage, mortgageP, 'position', 'accrued', 'accrued_interest'));
    expect(r.configuration.positions).toEqual(['principal', 'accrued_interest', 'interest_capitalized']);
    expect(r.configuration.transaction_types[0].rules).toEqual([['Credit', 'accrued_interest']]);
    expect(r.configuration.transaction_types[1].rules[1]).toEqual(['Debit', 'accrued_interest']);
    expect(r.configuration.scheduled_transactions[1].amount_expression).toBe('account.accrued_interest');
    const p = r.presentation as Record<string, any>;
    expect(p.positions.accrued_interest.label).toBe('Accrued interest');
    expect('accrued' in p.positions).toBe(false);
    expect(Object.keys(p.positions)).toEqual(['principal', 'accrued_interest', 'interest_capitalized']);

    const c = clone(r.configuration);
    c.positions[1] = 'accrued';
    c.transaction_types[0].rules = [['Credit', 'accrued']];
    c.transaction_types[1].rules[1] = ['Debit', 'accrued'];
    c.scheduled_transactions[1].amount_expression = 'account.accrued';
    expect(same(c, mortgage)).toBe(true);
    const q = clone(p);
    q.positions = Object.fromEntries(Object.entries(q.positions).map(([k, v]) => [k === 'accrued_interest' ? 'accrued' : k, v]));
    expect(same(q, mortgageP)).toBe(true);
  });
  test('transaction type', () => {
    const r = ok(rename(mortgage, mortgageP, 'transaction_type', 'redemption', 'repayment'));
    expect(r.configuration.instalment!.transaction_type).toBe('repayment');
    expect(r.configuration.transaction_types[2].name).toBe('repayment');
    expect(Object.keys((r.presentation as any).transaction_types)).toContain('repayment');
    expect(Object.keys((r.presentation as any).transaction_types)).not.toContain('redemption');
  });
  test('schedule type changes the schedule reference only', () => {
    const r = ok(rename(mortgage, mortgageP, 'schedule_type', 'interest', 'monthly'));
    expect(r.configuration.schedule_types[1].name).toBe('monthly');
    expect(r.configuration.scheduled_transactions[1].schedule).toBe('monthly');
    expect(r.configuration.scheduled_transactions[0].amount_expression).toBe(mortgage.scheduled_transactions[0].amount_expression);
    expect(same(r.presentation, mortgageP)).toBe(true);
  });
  test('rate rewrites expressions', () => {
    const r = ok(rename(mortgage, mortgageP, 'rate', 'interest', 'base'));
    expect(r.configuration.rates[0].name).toBe('base');
    expect(r.configuration.scheduled_transactions[0].amount_expression).toContain('accountType.base.get_rate');
  });
  test('date renames instalment, presentation labels and opening', () => {
    const r = ok(rename(mortgage, mortgageP, 'date', 'end_date', 'maturity'));
    expect(r.configuration.instalment!.solve_for_date).toBe('maturity');
    expect(r.configuration.schedule_types[1].end_date_expression).toBe('account.maturity');
    expect(Object.keys((r.presentation as any).dates)).toEqual(['maturity']);
    expect(Object.keys((r.presentation as any).opening.dates)).toEqual(['maturity']);
  });
  test('property renames opening and actions', () => {
    const r = ok(rename(savings, savingsP, 'property', 'margin', 'spread'));
    expect(r.configuration.properties).toContain('spread');
    expect((r.presentation as any).actions[3].property).toBe('spread');
    expect(Object.keys((r.presentation as any).opening.properties)).toEqual(['spread']);
  });
  test('property renames its presentation label', () => {
    const r = ok(rename(savings, savingsP, 'property', 'margin', 'bonus_margin'));
    expect((r.presentation as any).properties).toEqual({ bonus_margin: (savingsP as any).properties.margin });
  });
  test('transaction type renames the opening transaction and actions', () => {
    const r = ok(rename(savings, savingsP, 'transaction_type', 'deposit', 'credit'));
    expect((r.presentation as any).opening.opening_transaction.transaction_type).toBe('credit');
    expect((r.presentation as any).actions[0].transaction_type).toBe('credit');
    expect((r.presentation as any).actions[1].transaction_type).toBe('withdrawal');
  });
  test('opening transaction chosen by a field renames the options', () => {
    const p = { presentation_version: 1, opening: {
      fields: [{ id: 'kind', label: 'Kind', type: 'choice', default: 'deposit', options: [{ value: 'deposit', label: 'D' }, { value: 'withdrawal', label: 'W' }] }],
      opening_transaction: { transaction_type: { source: 'field', field: 'kind' }, amount: { source: 'fixed', value: '1' } },
    } } as unknown as Presentation;
    const o = (ok(rename(savings, p, 'transaction_type', 'deposit', 'credit')).presentation as any).opening;
    expect(o.fields[0].options.map((x: any) => x.value)).toEqual(['credit', 'withdrawal']);
    expect(o.fields[0].default).toBe('credit');
    const f = { presentation_version: 1, opening: { opening_transaction: { transaction_type: { source: 'fixed', value: 'deposit' }, amount: { source: 'fixed', value: '1' } } } } as unknown as Presentation;
    expect((ok(rename(savings, f, 'transaction_type', 'deposit', 'credit')).presentation as any).opening.opening_transaction.transaction_type.value).toBe('credit');
  });
  test('date action', () => {
    const p = { presentation_version: 1, actions: [{ id: 'a', kind: 'date', date: 'end_date' }] } as unknown as Presentation;
    expect((ok(rename(mortgage, p, 'date', 'end_date', 'maturity')).presentation as any).actions[0].date).toBe('maturity');
  });
  test('savings position rewrites ledger and overview', () => {
    const r = ok(rename(savings, savingsP, 'position', 'balance', 'savings'));
    const p = r.presentation as any;
    expect(p.ledger.columns).toContain('running:savings');
    expect(p.ledger.columns).not.toContain('running:balance');
    expect(p.overview.summary_position).toBe('savings');
    expect(p.overview.featured_positions).toEqual(['savings', 'accrued']);
  });
  test('works without a presentation', () => {
    expect(ok(rename(mortgage, undefined, 'position', 'accrued', 'x')).presentation).toBeUndefined();
  });
  test('a name used by another account.* kind is refused', () => {
    const c = { ...mortgage, positions: ['principal', 'accrued'], properties: ['rate'], dates: ['end_date'] };
    expect(rename(c, undefined, 'property', 'rate', 'principal')).toEqual({ problem: 'Another name in account.* is already principal.' });
    expect(rename(c, undefined, 'date', 'end_date', 'rate')).toEqual({ problem: 'Another name in account.* is already rate.' });
    expect(rename(c, undefined, 'position', 'accrued', 'end_date')).toEqual({ problem: 'Another name in account.* is already end_date.' });
    expect('problem' in rename(c, undefined, 'property', 'rate', 'fresh')).toBe(false);
  });
  test('refusals leave the documents alone', () => {
    expect(rename(mortgage, mortgageP, 'position', 'accrued', 'principal')).toEqual({ problem: 'Another position is named principal.' });
    expect(rename(mortgage, mortgageP, 'date', 'end_date', 'start_date')).toEqual({ problem: 'start_date is reserved.' });
    expect(rename(mortgage, mortgageP, 'position', 'accrued', '1x')).toEqual({ problem: 'Use letters, digits and _ only, starting with a letter or _.' });
    expect(rename(mortgage, mortgageP, 'transaction_type', 'advance', 'redemption')).toEqual({ problem: 'Another transaction type is named redemption.' });
    const same1 = rename(mortgage, mortgageP, 'position', 'accrued', 'accrued');
    expect(same1).toEqual({ configuration: mortgage, presentation: mortgageP });
  });
});

describe('usesOf', () => {
  test('lists what mentions a position, through rules and expressions, once each', () => {
    expect(usesOf(mortgage, 'position', 'accrued')).toEqual(['interestAccrued', 'interestCapitalized']);
  });
  test('reads expressions with the same tokeniser as rename', () => {
    const c = { ...mortgage, scheduled_transactions: [{ ...mortgage.scheduled_transactions[0], amount_expression: "x.accrued + 'account.accrued'" }] };
    expect(usesOf(c, 'position', 'accrued')).toEqual(['interestAccrued', 'interestCapitalized']);
    expect(usesOf({ ...c, transaction_types: [] }, 'position', 'accrued')).toEqual([]);
  });
  test('finds a date in a schedule and in the instalment', () => {
    expect(usesOf(mortgage, 'date', 'end_date')).toEqual(['interest', 'redemption', 'instalment']);
  });
  test('finds the transactions that read a rate table', () => {
    expect(usesOf(mortgage, 'rate', 'interest')).toEqual(['interestAccrued']);
    expect(usesOf(mortgage, 'rate', 'nothing')).toEqual([]);
  });
  test('a name nothing mentions has no uses', () => {
    expect(usesOf(mortgage, 'property', 'nothing')).toEqual([]);
    expect(usesOf(mortgage, 'position', 'nothing')).toEqual([]);
  });
});

describe('transactionTypeUses', () => {
  const base = { ...mortgage, scheduled_transactions: [], triggered_transactions: [], instalment: null } as typeof mortgage;
  const type = base.transaction_types[0].name;
  test('is empty when nothing refers to the type', () => {
    expect(transactionTypeUses(base, undefined, type)).toEqual([]);
  });
  test('names scheduled and triggered transactions that post or trigger on it', () => {
    const c = { ...base, scheduled_transactions: [{ name: 's1', schedule: 'x', timing: 'EndOfDay', transaction_type: type, amount_expression: '1' }],
      triggered_transactions: [{ name: 't1', trigger: type, generated: 'other', amount_expression: '1' }] } as typeof mortgage;
    expect(transactionTypeUses(c, undefined, type)).toEqual(['s1', 't1']);
  });
  test('names the opening transaction and actions of the presentation, but not the label', () => {
    const p = { presentation_version: 1, transaction_types: { [type]: { label: 'X' } },
      opening: { opening_transaction: { transaction_type: type } },
      actions: [{ kind: 'post', id: 'a', label: 'A', transaction_type: type }] } as never;
    expect(transactionTypeUses(base, p, type)).toEqual(['the opening transaction', 'the presentation actions']);
    expect(transactionTypeUses(base, { presentation_version: 1, transaction_types: { [type]: { label: 'X' } } } as never, type)).toEqual([]);
  });
});
