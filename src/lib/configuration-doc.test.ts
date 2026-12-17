import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { ADJUSTMENTS, ADJUSTMENT_LABELS, configurationProblem } from './configuration-doc';

const ok = (): Record<string, unknown> => JSON.parse(JSON.stringify(mortgageJson));

describe('configurationProblem', () => {
  test('accepts a well-formed configuration and one with missing lists', () => {
    expect(configurationProblem(ok())).toBeUndefined();
    expect(configurationProblem({})).toBeUndefined();
  });
  test('reports a type without rules', () => {
    expect(configurationProblem({ transaction_types: [{ name: 'a', rules: [] }, { name: 'b' }] }))
      .toBe('transaction_types[1] has no rules list.');
  });
  test('reports a null or non-object item', () => {
    expect(configurationProblem({ scheduled_transactions: [null] })).toBe('scheduled_transactions[0] is not an object.');
    expect(configurationProblem({ triggered_transactions: [3] })).toBe('triggered_transactions[0] is not an object.');
    expect(configurationProblem({ transaction_types: [[]] })).toBe('transaction_types[0] is not an object.');
  });
  test('reports malformed rules and validations', () => {
    expect(configurationProblem({ transaction_types: [{ rules: [['Credit']] }] })).toBe('transaction_types[0].rules[0] is not an [op, position] pair.');
    expect(configurationProblem({ transaction_types: [{ rules: [null] }] })).toBe('transaction_types[0].rules[0] is not an [op, position] pair.');
    expect(configurationProblem({ transaction_types: [{ rules: [], validations: {} }] })).toBe('transaction_types[0].validations is not a list.');
    expect(configurationProblem({ transaction_types: [{ rules: [], validations: [null] }] })).toBe('transaction_types[0].validations[0] is not an object.');
  });
  test('reports top-level lists that are not arrays', () => {
    expect(configurationProblem({ positions: 'x' })).toBe('positions is not a list.');
    expect(configurationProblem({ transaction_types: {} })).toBe('transaction_types is not a list.');
  });
  test('reports malformed schedules, calendars, constraints and rates', () => {
    expect(configurationProblem({ schedule_types: [null] })).toBe('schedule_types[0] is not an object.');
    expect(configurationProblem({ schedule_types: [{ calendar_names: 'x' }] })).toBe('schedule_types[0].calendar_names is not a list.');
    expect(configurationProblem({ schedule_types: [{ calendar_names: ['a'] }] })).toBeUndefined();
    expect(configurationProblem({ constraints: {} })).toBe('constraints is not a list.');
    expect(configurationProblem({ constraints: [null] })).toBe('constraints[0] is not an object.');
    expect(configurationProblem({ rates: [3] })).toBe('rates[0] is not an object.');
    expect(configurationProblem({ rates: [{ name: 'a', tiers: [] }] })).toBe('rates[0].tiers is not an object.');
    expect(configurationProblem({ rates: [{ name: 'a' }] })).toBeUndefined();
  });
});

test('every business-day rule has a readable name, and no adjustment says so', () => {
  expect(ADJUSTMENTS.map(a => ADJUSTMENT_LABELS[a])).toEqual([
    'No adjustment', 'Next Business Day', 'Previous Business Day', 'Closest Business Day Or Next', 'Next Business Day This Month Or Previous']);
});
