import { describe, expect, test } from 'bun:test';
import { changeType, defaultChange, overrideNames, setTierRate, tierRateSource, type OverrideNames } from './override-template';

const names: OverrideNames = {
  rates: ['drawn_rate'], schedules: ['daily'], transactionTypes: ['Fee', 'Interest'],
  rules: [{ kind: 'Rate', name: 'drawn_rate' }, { kind: 'Trigger', name: 'late_fee' }, { kind: 'ScheduledTransaction', name: 'accrual' }],
};
const none: OverrideNames = { rates: [], schedules: [], transactionTypes: [], rules: [] };

describe('defaultChange', () => {
  test('rate uses the first rate table and one zero tier', () => {
    expect(defaultChange('rate', names)).toEqual({ type: 'rate', name: 'drawn_rate', tiers: [{ from: '0', to: '100000000', rate: '0' }] });
    expect(defaultChange('rate', none)).toEqual({ type: 'rate', name: '', tiers: [{ from: '0', to: '100000000', rate: '0' }] });
  });
  test('add_rate starts unnamed with a tier', () => {
    expect(defaultChange('add_rate', names)).toEqual({ type: 'add_rate', name: '', tiers: [{ from: '0', to: '100000000', rate: '0' }] });
  });
  test('add_scheduled_transaction picks the first schedule and type', () => {
    expect(defaultChange('add_scheduled_transaction', names)).toEqual({
      type: 'add_scheduled_transaction', name: '', schedule: 'daily', timing: 'EndOfDay', transaction_type: 'Fee', amount_expression: '' });
  });
  test('suppress and replace_amount pick a rule of an allowed kind', () => {
    expect(defaultChange('suppress', names)).toEqual({ type: 'suppress', kind: 'Trigger', name: 'late_fee' });
    expect(defaultChange('suppress', none)).toEqual({ type: 'suppress', kind: 'Schedule', name: '' });
    expect(defaultChange('replace_amount', names)).toEqual({ type: 'replace_amount', kind: 'Trigger', name: 'late_fee', amount_expression: '' });
    expect(defaultChange('replace_amount', none)).toEqual({ type: 'replace_amount', kind: 'ScheduledTransaction', name: '', amount_expression: '' });
  });
  test('add_trigger picks transaction types', () => {
    expect(defaultChange('add_trigger', names)).toEqual({ type: 'add_trigger', name: '', trigger: 'Fee', generated: 'Fee', amount_expression: '' });
  });
});

describe('changeType', () => {
  test('keeps the change when the type is unchanged', () => {
    const change = defaultChange('suppress', names);
    expect(changeType(change)).toBe('suppress');
  });
  test('add_schedule is not editable here', () => {
    expect(changeType({ type: 'add_schedule', definition: {
      name: 'x', frequency: 'Daily', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'a' } })).toBe('add_schedule');
  });
});

describe('tier rates', () => {
  test('a literal becomes a fixed source', () => {
    expect(tierRateSource({ from: '0', to: '1', rate: '0.05' })).toEqual({ source: 'fixed', value: '0.05' });
  });
  test('a source stays as it is', () => {
    expect(tierRateSource({ from: '0', to: '1', rate: { source: 'field', field: 'r' } })).toEqual({ source: 'field', field: 'r' });
  });
  test('a fixed source is stored as the literal, others as the source', () => {
    expect(setTierRate({ from: '0', to: '1', rate: '0' }, { source: 'fixed', value: '0.07' })).toEqual({ from: '0', to: '1', rate: '0.07' });
    expect(setTierRate({ from: '0', to: '1', rate: '0' }, { source: 'field', field: 'r' })).toEqual({ from: '0', to: '1', rate: { source: 'field', field: 'r' } });
  });
});

describe('overrideNames', () => {
  test('reads names from a configuration draft', () => {
    const found = overrideNames({
      rates: [{ name: 'drawn_rate' }], schedule_types: [{ name: 'daily' }],
      transaction_types: [{ name: 'Fee' }], scheduled_transactions: [{ name: 'accrual' }], triggered_transactions: [{ name: 'late_fee' }],
    });
    expect(found.rates).toEqual(['drawn_rate']);
    expect(found.schedules).toEqual(['daily']);
    expect(found.transactionTypes).toEqual(['Fee']);
    expect(found.rules).toEqual([
      { kind: 'Schedule', name: 'daily' }, { kind: 'ScheduledTransaction', name: 'accrual' },
      { kind: 'Trigger', name: 'late_fee' }, { kind: 'Rate', name: 'drawn_rate' }]);
  });
  test('tolerates a missing or malformed draft', () => {
    expect(overrideNames(undefined)).toEqual(none);
    expect(overrideNames({ rates: 3, schedule_types: [null, { name: 4 }] })).toEqual(none);
  });
});
