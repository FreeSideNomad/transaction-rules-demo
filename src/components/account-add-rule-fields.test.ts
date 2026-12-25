import { expect, test } from 'bun:test';
import { readAddRule } from './account-add-rule-fields';

const schedule = (frequency: string) => {
  const fields = new FormData();
  for (const [name, value] of Object.entries({ 'rule-kind': 'schedule', 'rule-name': 'cycle', frequency, every: '1', 'starts-on': 'account.start_date' })) fields.set(name, value);
  const rule = readAddRule(fields);
  return JSON.parse(JSON.stringify(rule.type === 'add_schedule' ? rule.definition : null));
};

test('a month-end schedule is sent as monthly on day 31, the others without a day of month', () => {
  expect(schedule('MonthEnd')).toMatchObject({ frequency: 'Monthly', day_of_month_expression: '31' });
  for (const frequency of ['Daily', 'Monthly']) {
    expect(schedule(frequency).frequency).toBe(frequency);
    expect('day_of_month_expression' in schedule(frequency)).toBe(false);
  }
});
