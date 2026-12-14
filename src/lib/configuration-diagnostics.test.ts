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
    expect(locateConfiguration('/configuration/positions/1', mortgage)).toBe('Configuration › positions › 1');
    expect(locateConfiguration('/configuration/a~1b', undefined)).toBe('Configuration › a/b');
    expect(locateConfiguration('/configuration', undefined)).toBe('Configuration');
  });
});
