import { describe, expect, test } from 'bun:test';
import { groupRules, ruleKindLabel, ruleLabel, sourceLabel } from './presentation';
import type { Display } from './presentation';

const display = {
  transaction_types: [{ name: 'late_fee', label: 'Late fee charged' }],
  properties: [{ name: 'credit_limit', label: 'Credit limit' }],
  positions: [], dates: [],
} as unknown as Display;

describe('ruleLabel', () => {
  test('uses a presentation label for the same name', () => {
    expect(ruleLabel(display, 'late_fee')).toBe('Late fee charged');
    expect(ruleLabel(display, 'account:late_fee')).toBe('Late fee charged');
  });
  test('humanises an id without a label', () => {
    expect(ruleLabel(display, 'accrue_purch')).toBe('Accrue purch');
  });
});

test('sourceLabel', () => {
  expect(sourceLabel('product')).toBe('Product');
  expect(sourceLabel('account')).toBe('Account override');
  expect(sourceLabel('replacement')).toBe('Replacement');
  expect(sourceLabel('unknown')).toBe('Unknown');
});

test('groupRules keeps a fixed kind order and drops empty kinds', () => {
  const groups = groupRules([
    { kind: 'rate', name: 'a' }, { kind: 'schedule', name: 'b' }, { kind: 'schedule', name: 'c' },
  ]);
  expect(groups.map(group => [group.title, group.rules.length])).toEqual([['Schedules', 2], ['Rates', 1]]);
});

test('groupRules appends unknown kinds as Other so counts stay whole', () => {
  const groups = groupRules([{ kind: 'rate', name: 'a' }, { kind: 'mystery', name: 'b' }]);
  expect(groups.map(group => [group.title, group.rules.length])).toEqual([['Rates', 1], ['Other', 1]]);
});

test('ruleKindLabel humanises snake_case and PascalCase kinds', () => {
  expect(ruleKindLabel('scheduled_transaction')).toBe('Scheduled transaction');
  expect(ruleKindLabel('ScheduledTransaction')).toBe('Scheduled transaction');
  expect(ruleKindLabel('Rate')).toBe('Rate');
  expect(ruleKindLabel('trigger')).toBe('Trigger');
});
