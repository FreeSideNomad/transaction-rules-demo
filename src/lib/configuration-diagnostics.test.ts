import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import { locateConfiguration } from './configuration-diagnostics';

const mortgage = asConfiguration(mortgageJson as Record<string, unknown>);

describe('locateConfiguration', () => {
  test('reads transaction locations', () => {
    expect(locateConfiguration('/configuration/transaction_types/1/rules/0/1', mortgage)).toBe('Transactions › interestCapitalized › rule 1');
    expect(locateConfiguration('/configuration/scheduled_transactions/0/amount_expression', mortgage)).toBe('Scheduled › interestAccrued › amount');
    expect(locateConfiguration('/configuration/triggered_transactions/0/amount_expression', {
      ...mortgage, triggered_transactions: [{ name: 'bonus', trigger: 'a', generated: 'b', amount_expression: '1' }] })).toBe('Triggered › bonus › amount');
    expect(locateConfiguration('/configuration/transaction_types/2/validations/0/expression', mortgage)).toBe('Transactions › redemption › validation 1');
  });
  test('anything else falls back to decoded segments', () => {
    expect(locateConfiguration('/configuration/a~1b', undefined)).toBe('Configuration › a/b');
    expect(locateConfiguration('/configuration', undefined)).toBe('Configuration');
  });
  test('names, schedules, instalment, constraints and replay minimums', () => {
    expect(locateConfiguration('/configuration/positions/1', mortgage)).toBe('Names › position accrued');
    expect(locateConfiguration('/configuration/properties/0', mortgage)).toBe('Names › property advance');
    expect(locateConfiguration('/configuration/dates/0', mortgage)).toBe('Names › date end_date');
    expect(locateConfiguration('/configuration/positions/9', mortgage)).toBe('Names › position #10');
    expect(locateConfiguration('/configuration/schedule_types/0/start_date_expression', mortgage)).toBe('Schedules › accrual › start date');
    expect(locateConfiguration('/configuration/schedule_types/1/end_date_expression', mortgage)).toBe('Schedules › interest › end date');
    expect(locateConfiguration('/configuration/schedule_types/1/interval_expression', mortgage)).toBe('Schedules › interest › interval');
    expect(locateConfiguration('/configuration/schedule_types/1/number_of_repeats_expression', mortgage)).toBe('Schedules › interest › repeats');
    expect(locateConfiguration('/configuration/schedule_types/1/frequency', mortgage)).toBe('Schedules › interest › frequency');
    expect(locateConfiguration('/configuration/instalment/solve_for_date', mortgage)).toBe('Instalment › solve for date');
    expect(locateConfiguration('/configuration/instalment', mortgage)).toBe('Instalment');
    const withRules = { ...mortgage, constraints: [{ name: 'cap', expression: 'true', reason: 'r' }] };
    expect(locateConfiguration('/configuration/constraints/0/expression', withRules)).toBe('Constraints › cap › expression');
    expect(locateConfiguration('/configuration/constraints/0/reason', withRules)).toBe('Constraints › cap › reason');
    expect(locateConfiguration('/configuration/replay_minimums/balance', mortgage)).toBe('Names › replay minimum balance');
  });
});
