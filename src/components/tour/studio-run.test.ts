import { expect, test } from 'bun:test';
import { runDraft } from './studio-run';

test('a run draft is a new draft named and labelled for its run number', () => {
  const draft = runDraft({ name_prefix: 'simple_savings_tour', label: 'Simple Savings' }, ['simple_savings_tour_2'], () => 'abc');
  expect(draft.id).toBe('abc');
  expect(draft.origin).toBe('new');
  expect(draft.configuration.name).toBe('simple_savings_tour_3');
  expect(draft.presentation?.account_type?.label).toBe('Simple Savings (tour 3)');
  expect(draft.configuration.positions).toEqual([]);
});
