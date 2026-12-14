import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { configurationProblem } from './configuration-doc';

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
});
