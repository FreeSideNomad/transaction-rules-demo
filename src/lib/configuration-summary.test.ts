import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import { describeInstalment, describeRules, describeSchedule, describeSettings } from './configuration-summary';

const mortgage = asConfiguration(mortgageJson as Record<string, unknown>);
const label = (_kind: string, name: string) => ({ principal: 'Outstanding principal (principal)', accrued: 'Accrued interest (accrued)' } as Record<string, string>)[name] ?? name;

describe('configuration summary', () => {
  test('schedules read as sentences with expressions as code', () => {
    expect(describeSchedule(mortgage.schedule_types[1])).toBe(
      'interest: every `1` month(s) from `account.start_date + months(1)` until `account.end_date`; no business-day adjustment.');
    expect(describeSchedule({ ...mortgage.schedule_types[0], business_day_adjustment: 'NextBusinessDay', calendar_names: ['uk'] })).toBe(
      'accrual: every `1` day(s) from `account.start_date` with no end; adjusted to Next Business Day using uk.');
    expect(describeSchedule({ ...mortgage.schedule_types[0], frequency: 'MonthEnd', end_type: 'EndRepeats', number_of_repeats_expression: '12',
      business_day_adjustment: 'ClosestBusinessDayOrNext' })).toBe(
      "accrual: at month end every `1` month(s) from `account.start_date` for `12` occurrences; adjusted to Closest Business Day Or Next using the account's calendars.");
  });
  test('rules and instalment', () => {
    expect(describeRules(mortgage.transaction_types[1].rules, label)).toBe(
      'Credit interest_capitalized, Debit Accrued interest (accrued), Credit Outstanding principal (principal)');
    expect(describeInstalment(mortgage.instalment!, label)).toBe(
      'Solves the `redemption` amount on schedule redemption (start of day) so that Outstanding principal (principal) reaches zero on end_date.');
  });
  test('settings list only what is set', () => {
    expect(describeSettings(mortgage)).toEqual([]);
    expect(describeSettings({ ...mortgage, version: null, max_back_value_days: null, replay_minimums: null })).toEqual([]);
    expect(describeSettings({ ...mortgage, version: 2, compatible_versions: [1], max_back_value_days: 5, replay_minimums: { principal: '0' } })).toEqual(
      ['Version 2; compatible with 1.', 'Postings may be back-valued up to 5 days.', 'Replay keeps principal at least 0.']);
  });
  test('asConfiguration fills missing lists', () => {
    const partial = asConfiguration({ name: 'x' });
    expect(partial.positions).toEqual([]);
    expect(partial.schedule_types).toEqual([]);
  });
});
