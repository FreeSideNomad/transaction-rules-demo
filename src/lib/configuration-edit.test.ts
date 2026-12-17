import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import {
  addItem, addName, calendarChoices, toggleCalendar, addRate, addSchedule, removeItem, removeName, removeRate, removeSchedule, setConstraints,
  defaultInstalment, setInstalment, setReplayMinimum, setRules, setSettings, setValidations, updateItem, updateSchedule,
} from './configuration-edit';

const mortgage = { ...asConfiguration(mortgageJson as Record<string, unknown>), extra: 1 };


describe('configuration edits', () => {
  test('addItem appends blank items and keeps unknown members', () => {
    const t = addItem(mortgage, 'transaction_types');
    expect(t.transaction_types.at(-1)).toEqual({ name: 'transaction1', rules: [], maximum_precision: false });
    expect(t.extra).toBe(1);
    expect(addItem(mortgage, 'scheduled_transactions').scheduled_transactions.at(-1)).toEqual({
      name: 'scheduled1', schedule: 'accrual', timing: 'EndOfDay', transaction_type: 'interestAccrued', amount_expression: '0' });
    expect(addItem(mortgage, 'triggered_transactions').triggered_transactions.at(-1)).toEqual({
      name: 'triggered1', trigger: 'interestAccrued', generated: 'interestAccrued', amount_expression: 'transaction.amount' });
    expect(mortgage.transaction_types.length).toBe(4);
  });
  test('blank items fall back to empty names', () => {
    const empty = asConfiguration({});
    expect(addItem(empty, 'scheduled_transactions').scheduled_transactions[0]).toMatchObject({ schedule: '', transaction_type: '' });
    expect(addItem(empty, 'triggered_transactions').triggered_transactions[0]).toMatchObject({ trigger: '', generated: '' });
  });
  test('a default name collision takes the next number', () => {
    const once = addItem(mortgage, 'transaction_types');
    expect(addItem(once, 'transaction_types').transaction_types.at(-1)?.name).toBe('transaction2');
  });
  test('removeItem drops by index', () => {
    const c = removeItem(mortgage, 'scheduled_transactions', 1);
    expect(c.scheduled_transactions.map(s => s.name)).toEqual(['interestAccrued', 'advance']);
    expect(c.extra).toBe(1);
    expect(removeItem(mortgage, 'triggered_transactions', 0).triggered_transactions).toEqual([]);
  });
  test('updateItem patches, deletes on undefined, keeps unknown members', () => {
    const c = updateItem(mortgage, 'scheduled_transactions', 0, { amount_expression: '1' });
    expect(c.scheduled_transactions[0].amount_expression).toBe('1');
    expect(c.scheduled_transactions[1]).toBe(mortgage.scheduled_transactions[1]);
    const f = updateItem(mortgage, 'transaction_types', 0, { frozen: true });
    expect(f.transaction_types[0].frozen).toBe(true);
    const g = updateItem(f, 'transaction_types', 0, { frozen: undefined });
    expect('frozen' in g.transaction_types[0]).toBe(false);
    expect(g.extra).toBe(1);
    const h = updateItem(mortgage, 'triggered_transactions', 0, {});
    expect(h.triggered_transactions).toEqual([]);
  });
  test('setRules and setValidations', () => {
    const c = setRules(mortgage, 0, [['Credit', 'account.accrued']]);
    expect(c.transaction_types[0].rules).toEqual([['Credit', 'account.accrued']]);
    const v = setValidations(c, 0, [{ name: 'n', expression: 'true', reason: 'r' }]);
    expect(v.transaction_types[0].validations).toHaveLength(1);
    const gone = setValidations(v, 0, []);
    expect('validations' in gone.transaction_types[0]).toBe(false);
    expect(gone.transaction_types[0].rules).toEqual([['Credit', 'account.accrued']]);
  });

  test('names: add takes the first unused number, remove drops by index', () => {
    expect(addName(mortgage, 'positions').positions.at(-1)).toBe('position1');
    expect(addName(mortgage, 'properties').properties.at(-1)).toBe('property1');
    expect(addName(mortgage, 'dates').dates).toEqual(['end_date', 'date1']);
    const twice = addName(addName(mortgage, 'positions'), 'positions');
    expect(twice.positions.slice(-2)).toEqual(['position1', 'position2']);
    const gap = removeName(twice, 'positions', 3);
    expect(addName(gap, 'positions').positions.at(-1)).toBe('position1');
    expect(removeName(mortgage, 'positions', 1).positions).toEqual(['principal', 'interest_capitalized']);
    expect(addName(mortgage, 'dates').extra).toBe(1);
    expect(mortgage.positions.length).toBe(3);
  });
  test('rates: add and remove', () => {
    const c = addRate(mortgage);
    expect(c.rates.at(-1)).toEqual({ name: 'rate1', tiers: {} });
    expect(addRate(c).rates.at(-1)?.name).toBe('rate2');
    expect(removeRate(c, c.rates.length - 1).rates).toEqual(mortgage.rates);
    expect(c.extra).toBe(1);
  });
  test('schedules: add, remove, update', () => {
    const c = addSchedule(mortgage);
    expect(c.schedule_types.at(-1)).toEqual({
      name: 'schedule1', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'account.start_date' });
    expect(addSchedule(c).schedule_types.at(-1)?.name).toBe('schedule2');
    expect(removeSchedule(c, 4).schedule_types).toEqual(mortgage.schedule_types);
    expect(removeSchedule(mortgage, 0).extra).toBe(1);
    const u = updateSchedule(mortgage, 0, { frequency: 'Monthly', interval_expression: '2' });
    expect(u.schedule_types[0]).toMatchObject({ frequency: 'Monthly', interval_expression: '2', name: 'accrual' });
    expect(u.schedule_types[1]).toBe(mortgage.schedule_types[1]);
    const d = updateSchedule(mortgage, 0, { business_day_adjustment: undefined });
    expect('business_day_adjustment' in d.schedule_types[0]).toBe(false);
  });
  test('schedules: end_type switches manage the unused expression', () => {
    const toDate = updateSchedule(mortgage, 0, { end_type: 'EndDate' });
    expect(toDate.schedule_types[0].end_date_expression).toBe('account.start_date');
    const toRepeats = updateSchedule(toDate, 0, { end_type: 'EndRepeats' });
    expect('end_date_expression' in toRepeats.schedule_types[0]).toBe(false);
    expect(toRepeats.schedule_types[0].number_of_repeats_expression).toBe('1');
    const toNone = updateSchedule(toRepeats, 0, { end_type: 'NoEnd' });
    expect('number_of_repeats_expression' in toNone.schedule_types[0]).toBe(false);
    expect('end_date_expression' in toNone.schedule_types[0]).toBe(false);
    const same = updateSchedule(mortgage, 1, { end_type: 'EndDate' });
    expect(same.schedule_types[1].end_date_expression).toBe('account.end_date');
    const given = updateSchedule(mortgage, 0, { end_type: 'EndDate', end_date_expression: 'account.end_date' });
    expect(given.schedule_types[0].end_date_expression).toBe('account.end_date');
  });
  test('instalment: set and null', () => {
    const i = { ...mortgage.instalment!, solve_for_date: 'x' };
    expect(setInstalment(mortgage, i).instalment).toEqual(i);
    const n = setInstalment(mortgage, null);
    expect('instalment' in n).toBe(true);
    expect(n.instalment).toBeNull();
    expect(n.extra).toBe(1);
  });
  test('instalment turned on starts from the first schedule, transaction type, position and date, at the end of the day', () => {
    expect(defaultInstalment(mortgage)).toEqual({ timing: 'EndOfDay', schedule: mortgage.schedule_types[0].name,
      transaction_type: mortgage.transaction_types[0].name, solve_for_zero_position: mortgage.positions[0], solve_for_date: mortgage.dates[0] });
    expect(defaultInstalment(asConfiguration({ name: 'empty' }))).toEqual({ timing: 'EndOfDay', schedule: '', transaction_type: '', solve_for_zero_position: '', solve_for_date: '' });
  });
  test('constraints: set and clear', () => {
    const r = [{ name: 'cap', expression: 'true', reason: 'r' }];
    expect(setConstraints(mortgage, r).constraints).toEqual(r);
    expect('constraints' in setConstraints(setConstraints(mortgage, r), [])).toBe(false);
  });
  test('replay minimums: set, delete, empty map removed', () => {
    const a = setReplayMinimum(mortgage, 'principal', '0');
    expect(a.replay_minimums).toEqual({ principal: '0' });
    const b = setReplayMinimum(a, 'accrued', '1');
    expect(b.replay_minimums).toEqual({ principal: '0', accrued: '1' });
    expect(setReplayMinimum(b, 'accrued', undefined).replay_minimums).toEqual({ principal: '0' });
    expect('replay_minimums' in setReplayMinimum(a, 'principal', undefined)).toBe(false);
    expect('replay_minimums' in setReplayMinimum(mortgage, 'x', undefined)).toBe(false);
  });
  test('settings: set, null deletes, absent keeps', () => {
    const a = setSettings(mortgage, { version: 2, compatible_versions: [1], max_back_value_days: 30 });
    expect(a).toMatchObject({ version: 2, compatible_versions: [1], max_back_value_days: 30, extra: 1 });
    const b = setSettings(a, { version: null });
    expect('version' in b).toBe(false);
    expect(b.max_back_value_days).toBe(30);
    const c = setSettings(b, { compatible_versions: null, max_back_value_days: null });
    expect('compatible_versions' in c || 'max_back_value_days' in c).toBe(false);
  });
});

describe('schedule calendars', () => {
  const base = { ...asConfiguration({ name: 'x' }), calendars: [{ name: 'inside' }] };
  const withSchedule = (calendar_names?: string[]) => ({
    ...base,
    schedule_types: [{ name: 's', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'account.start_date',
      ...(calendar_names && { calendar_names }) }],
  } as unknown as ReturnType<typeof asConfiguration>);
  test('choices are the union of bound, inside and already named calendars', () => {
    const c = withSchedule(['own', 'bound']);
    expect(calendarChoices(c, ['bound'], c.schedule_types[0])).toEqual(['bound', 'inside', 'own']);
  });
  test('unticking the last calendar removes calendar_names', () => {
    const c = toggleCalendar(withSchedule(['own']), 0, 'own', false);
    expect('calendar_names' in c.schedule_types[0]).toBe(false);
  });
  test('ticking appends', () => {
    expect(toggleCalendar(withSchedule(['a']), 0, 'b', true).schedule_types[0].calendar_names).toEqual(['a', 'b']);
  });
});
