import { expect, test } from 'bun:test';
import { presentationShapeProblem } from './presentation-shape';

const ok = { presentation_version: 1 };

test('a document the structured sections can read passes', () => {
  expect(presentationShapeProblem(ok)).toBeUndefined();
  expect(presentationShapeProblem({
    ...ok, account_type: { label: 'A' }, positions: { balance: { label: 'B' } },
    opening: { modes: ['live'], fields: [{ id: 'a', label: 'A', type: 'text', options: [{ value: 'x', label: 'X' }] }], layout: [{ title: 't', fields: ['a'] }],
      steps: [{ kind: 'solve', from: { source: 'fixed', value: '1' }, adjust_final: true, fixed: [{ at: 'first', amount: { source: 'fixed', value: '1' } }] }] },
    overview: { featured_positions: ['balance'], chart: { lines: [{ id: 'balance', label: 'B', positions: ['balance'] }], scales: 'shared' } },
    actions: [{ id: 'a', kind: 'x', inputs: { amount: { label: 'A' } } }], ledger: { columns: [], default_filters: { origins: [], show_accruals: true } },
    schedule: { columns: [] },
  })).toBeUndefined();
});
test('rows that are not objects are refused, naming where they are', () => {
  expect(presentationShapeProblem({ ...ok, opening: { fields: [null] } })).toBe('opening.fields: entry 1 must be an object.');
  expect(presentationShapeProblem({ ...ok, opening: { fields: 'x' } })).toBe('opening.fields must be a list.');
  expect(presentationShapeProblem({ ...ok, opening: { layout: [{ title: 't' }] } })).toBe('opening.layout: entry 1 needs a list of fields.');
  expect(presentationShapeProblem({ ...ok, opening: { steps: [1] } })).toBe('opening.steps: entry 1 must be an object.');
  expect(presentationShapeProblem({ ...ok, opening: { steps: [{ kind: 'solve', fixed: {} }] } })).toBe('opening.steps: entry 1: fixed must be a list.');
  expect(presentationShapeProblem({ ...ok, opening: { fields: [{ id: 'a', options: [null] }] } })).toBe('opening.fields: entry 1: options: entry 1 must be an object.');
  expect(presentationShapeProblem({ ...ok, actions: [null] })).toBe('actions: entry 1 must be an object.');
  expect(presentationShapeProblem({ ...ok, actions: [{ id: 'a', inputs: { amount: 3 } }] })).toBe('actions: entry 1: inputs.amount must be an object.');
  expect(presentationShapeProblem({ ...ok, overview: { featured_positions: 'balance' } })).toBe('overview.featured_positions must be a list.');
  expect(presentationShapeProblem({ ...ok, overview: { chart: { lines: [null] } } })).toBe('overview.chart.lines: entry 1 must be an object.');
  expect(presentationShapeProblem({ ...ok, ledger: { default_filters: { origins: 'x' } } })).toBe('ledger.default_filters.origins must be a list.');
});
test('maps of labels must hold objects', () => {
  expect(presentationShapeProblem({ ...ok, positions: { balance: 'x' } })).toBe('positions.balance must be an object.');
  expect(presentationShapeProblem({ ...ok, positions: [] })).toBe('positions must be an object.');
  expect(presentationShapeProblem({ ...ok, opening: [] })).toBe('opening must be an object.');
  expect(presentationShapeProblem({ ...ok, opening: { properties: { a: 1 } } })).toBe('opening.properties.a must be an object.');
});

test('text the workspace renders directly must be text', () => {
  expect(presentationShapeProblem({ ...ok, account_type: { label: {} } })).toBe('account_type.label must be text.');
  expect(presentationShapeProblem({ ...ok, account_type: { description: 3 } })).toBe('account_type.description must be text.');
  expect(presentationShapeProblem({ ...ok, positions: { balance: { label: [] } } })).toBe('positions.balance.label must be text.');
  expect(presentationShapeProblem({ ...ok, transaction_types: { deposit: { label: 1 } } })).toBe('transaction_types.deposit.label must be text.');
  expect(presentationShapeProblem({ ...ok, opening: { fields: [{ id: 'a', label: {} }] } })).toBe('opening.fields: entry 1: label must be text.');
  expect(presentationShapeProblem({ ...ok, opening: { fields: [{ id: 'a', options: [{ value: 'x', label: 4 }] }] } })).toBe('opening.fields: entry 1: options: entry 1: label must be text.');
  expect(presentationShapeProblem({ ...ok, opening: { layout: [{ title: {}, fields: [] }] } })).toBe('opening.layout: entry 1: title must be text.');
  expect(presentationShapeProblem({ ...ok, actions: [{ id: 'a', label: {} }] })).toBe('actions: entry 1: label must be text.');
  expect(presentationShapeProblem({ ...ok, overview: { summary_instalment: { label: {} } } })).toBe('overview.summary_instalment.label must be text.');
  expect(presentationShapeProblem({ ...ok, overview: { featured_positions: [{}] } })).toBe('overview.featured_positions: entry 1 must be text.');
  expect(presentationShapeProblem({ ...ok, ledger: { columns: [1] } })).toBe('ledger.columns: entry 1 must be text.');
});
