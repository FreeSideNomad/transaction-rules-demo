import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import { addItem, addName, addSchedule, removeItem, removeName, setConstraints, setInstalment, setSettings, updateItem, updateSchedule } from './configuration-edit';
import { configurationNote } from './configuration-note';

const mortgage = asConfiguration(mortgageJson as Record<string, unknown>);

describe('configuration note', () => {
  test('nothing changed is empty', () => {
    expect(configurationNote(mortgage, mortgage)).toBe('');
    expect(configurationNote(undefined, { ...mortgage, transaction_types: [], scheduled_transactions: [], triggered_transactions: [] })).toBe('');
  });
  test('added, removed and changed, matched by name', () => {
    let c = updateItem(addItem(mortgage, 'transaction_types'), 'transaction_types', 4, { name: 'fee' });
    c = removeItem(c, 'transaction_types', 1);
    c = updateItem(c, 'scheduled_transactions', 0, { amount_expression: '1' });
    expect(configurationNote(mortgage, c)).toBe('Transactions: added fee; removed interestCapitalized; changed interestAccrued');
  });
  test('triggered list comes last', () => {
    const c = addItem(addItem(mortgage, 'scheduled_transactions'), 'triggered_transactions');
    expect(configurationNote(mortgage, c)).toBe('Transactions: added scheduled1; added triggered1');
  });
  test('names, schedules, instalment, constraints and settings in order', () => {
    let c = { ...mortgage, positions: ['principal', 'accrued_interest', 'interest_capitalized', 'fee'] };
    c = removeName(c, 'dates', 0);
    c = addSchedule(c);
    c = updateSchedule(c, 0, { interval_expression: '2' });
    c = updateItem(c, 'scheduled_transactions', 0, { amount_expression: '1' });
    c = setInstalment(c, null);
    c = setConstraints(c, [{ name: 'cap', expression: 'true', reason: 'r' }]);
    c = setSettings(c, { version: 3 });
    expect(configurationNote(mortgage, c)).toBe(
      'Names: added position fee; removed date end_date; renamed position accrued to accrued_interest; '
      + 'Schedules: added schedule1; changed accrual; Transactions: changed interestAccrued; '
      + 'Instalment: changed; Constraints: added cap; Settings: changed');
  });
  test('a rename is a removed and an added name at the same index', () => {
    const swap = { ...mortgage, positions: ['principal', 'x', 'y'] };
    expect(configurationNote(mortgage, swap)).toBe(
      'Names: renamed position accrued to x; renamed position interest_capitalized to y');
    const moved = { ...mortgage, positions: ['accrued', 'fee', 'principal'] };
    expect(configurationNote(mortgage, moved)).toBe('Names: added position fee; removed position interest_capitalized');
  });
  test('constraints added, changed, removed', () => {
    const a = setConstraints(mortgage, [{ name: 'floor', expression: '1', reason: 'r' }, { name: 'x', expression: '1', reason: 'r' }]);
    const b = setConstraints(a, [{ name: 'floor', expression: '2', reason: 'r' }, { name: 'cap', expression: '1', reason: 'r' }]);
    expect(configurationNote(a, b)).toBe('Constraints: added cap; changed floor; removed x');
  });
  test('a changed rate table is named, an added one is only a name, a reordered one is silent', () => {
    const [first, ...rest] = mortgage.rates;
    const tiers = Object.fromEntries(Object.entries(first.tiers).map(([date, rows]) => [date, rows.map(row => ({ ...row, rate: '0.1234' }))]));
    expect(configurationNote(mortgage, { ...mortgage, rates: [{ ...first, tiers }, ...rest] })).toBe('Rates: ' + first.name);
    expect(configurationNote(mortgage, { ...mortgage, rates: [...mortgage.rates, { name: 'r2', tiers: {} }] })).toBe('Names: added rate r2');
  });
  test('the same rate tables in another order are no change', () => {
    const two = { ...mortgage, rates: [...mortgage.rates, { name: 'r2', tiers: {} }] };
    expect(configurationNote(two, { ...two, rates: [...two.rates].reverse() })).toBe('');
  });
  test('names of properties, dates and rates; unchanged instalment and settings are silent', () => {
    const c = addName(addName(mortgage, 'properties'), 'dates');
    expect(configurationNote(mortgage, c)).toBe('Names: added property property1; added date date1');
    expect(configurationNote(mortgage, setSettings(mortgage, {}))).toBe('');
    expect(configurationNote(undefined, mortgage)).toStartWith('Transactions: added');
    expect(configurationNote(mortgage, { ...mortgage, rates: [...mortgage.rates, { name: 'r2', tiers: {} }] })).toBe('Names: added rate r2');
  });
});
