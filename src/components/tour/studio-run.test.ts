import { expect, test } from 'bun:test';
import { liveStep, runDraft } from './studio-run';

test('a run draft is a new draft named and labelled for its run number', () => {
  const draft = runDraft({ name_prefix: 'simple_savings_tour', label: 'Simple Savings' }, ['simple_savings_tour_2'], () => 'abc');
  expect(draft.id).toBe('abc');
  expect(draft.origin).toBe('new');
  expect(draft.configuration.name).toBe('simple_savings_tour_3');
  expect(draft.presentation?.account_type?.label).toBe('Simple Savings (tour 3)');
  expect(draft.configuration.positions).toEqual([]);
});

test('a studio step exposes the control it was published with, and an account step keeps its own', () => {
  const step = { id: 's', screen: 'accounts:detail', anchor: 'x', text: '', control: 'withdraw' } as never;
  expect((liveStep(step, true, { withdraw: 'action_1' }) as { control: string }).control).toBe('action_1');
  expect((liveStep(step, true, {}) as { control: string }).control).toBe('withdraw');
  expect((liveStep(step, false, { withdraw: 'action_1' }) as { control: string }).control).toBe('withdraw');
});
