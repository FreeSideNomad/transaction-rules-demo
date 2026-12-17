import { describe, expect, test } from 'bun:test';
import type { Presentation } from './presentation-doc';
import { actionInputs, moveItem, setAccountType, setActionKind, setActions, setLabel, setLedger, setOverview, setSchedule, setTransactionLabel, toggleLinePosition, newChartLineId, addField, addGroupKeepingFields, placeField, addGroup, moveField, newFieldId, removeField, removeGroup, setSource, setSteps, updateField, updateGroup, updateOpening, toggleMode, modeLocked } from './presentation-edit';

const mortgage = (): Presentation => ({
  presentation_version: 1,
  account_type: { label: 'Fixed-rate mortgage' },
  opening: {
    modes: ['forecast'], currency: { default: 'USD' },
    fields: [
      { id: 'loan_amount', label: 'Loan amount', type: 'decimal', unit: 'currency', required: true, min: '1' },
      { id: 'term_years', label: 'Term', type: 'integer', unit: 'years', default: '30' },
    ],
    layout: [{ title: 'Loan', fields: ['loan_amount', 'term_years'] }],
    properties: { advance: { source: 'field', field: 'loan_amount' } },
    dates: { end_date: { source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term_years' } } },
    opening_transaction: { transaction_type: 'advance', amount: { source: 'field', field: 'loan_amount' } },
    steps: [{ kind: 'solve', from: { source: 'opened_on' }, adjust_final: true }],
  },
  overview: { summary_position: 'principal' },
});

describe('opening edits', () => {
  test('renaming a field id rewrites layout and every source', () => {
    const next = updateField(mortgage(), 1, { id: 'term' });
    expect(next.opening!.fields![1].id).toBe('term');
    expect(next.opening!.layout![0].fields).toEqual(['loan_amount', 'term']);
    expect(next.opening!.dates!.end_date).toEqual({ source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term' } });
    const amount = updateField(mortgage(), 0, { id: 'principal_amount' });
    expect(amount.opening!.properties!.advance).toEqual({ source: 'field', field: 'principal_amount' });
    expect(amount.opening!.opening_transaction!.amount).toEqual({ source: 'field', field: 'principal_amount' });
  });
  test('renaming a field id reaches fixed instalments and override steps and keeps their data', () => {
    const doc = mortgage();
    doc.opening!.steps = [
      { kind: 'solve', from: { source: 'opened_on' }, adjust_final: true, fixed: [
        { at: 'first', count: { source: 'field', field: 'term_years' }, amount: { source: 'field', field: 'loan_amount' } }] },
      { kind: 'override', id: 'o', from: { source: 'field', field: 'term_years' }, to: { source: 'opened_on' },
        change: { type: 'rate', name: 'r', tiers: [
          { from: '0', to: '9', rate: { source: 'percent', of: { source: 'field', field: 'loan_amount' } } },
          { from: '9', to: '99', rate: '0.01' }] } },
    ];
    const next = updateField(updateField(doc, 1, { id: 'term' }), 0, { id: 'amt' });
    expect(next.opening!.steps).toEqual([
      { kind: 'solve', from: { source: 'opened_on' }, adjust_final: true, fixed: [
        { at: 'first', count: { source: 'field', field: 'term' }, amount: { source: 'field', field: 'amt' } }] },
      { kind: 'override', id: 'o', from: { source: 'field', field: 'term' }, to: { source: 'opened_on' },
        change: { type: 'rate', name: 'r', tiers: [
          { from: '0', to: '9', rate: { source: 'percent', of: { source: 'field', field: 'amt' } } },
          { from: '9', to: '99', rate: '0.01' }] } },
    ]);
  });
  test('a patch with undefined deletes the key; the original is untouched', () => {
    const before = mortgage();
    const next = updateField(before, 0, { min: undefined, help: '' });
    expect('min' in next.opening!.fields![0]).toBe(false);
    expect('help' in next.opening!.fields![0]).toBe(false);
    expect(before.opening!.fields![0].min).toBe('1');
    expect(next.overview).toEqual({ summary_position: 'principal' });
  });
  test('adding, moving and removing fields keeps the layout in step', () => {
    const id = newFieldId(mortgage());
    expect(id).toBe('field_1');
    let next = addField(mortgage(), { id, label: 'Extra months', type: 'integer' });
    expect(next.opening!.fields!.map(f => f.id)).toEqual(['loan_amount', 'term_years', 'field_1']);
    expect(next.opening!.layout![0].fields).toEqual(['loan_amount', 'term_years', 'field_1']);
    next = moveField(next, 2, -1);
    expect(next.opening!.fields!.map(f => f.id)).toEqual(['loan_amount', 'field_1', 'term_years']);
    next = removeField(next, 1);
    expect(next.opening!.fields!.map(f => f.id)).toEqual(['loan_amount', 'term_years']);
    expect(next.opening!.layout![0].fields).toEqual(['loan_amount', 'term_years']);
    expect(moveField(next, 0, -1)).toEqual(next);
  });
  test('removing a field keeps sources that named it, for validation to report', () => {
    const next = removeField(mortgage(), 1);
    expect(next.opening!.dates!.end_date).toEqual(mortgage().opening!.dates!.end_date);
  });
  test('sources, groups, steps and opening settings', () => {
    let next = setSource(mortgage(), 'properties', 'payment', { source: 'fixed', value: '0' });
    expect(next.opening!.properties!.payment).toEqual({ source: 'fixed', value: '0' });
    next = setSource(next, 'properties', 'advance', undefined);
    next = setSource(next, 'properties', 'payment', undefined);
    expect(next.opening!.properties).toBeUndefined();
    next = addGroup(next);
    expect(next.opening!.layout![1]).toEqual({ title: 'Section 2', fields: [] });
    next = updateGroup(next, 1, { title: 'Extras', fields: ['term_years'] });
    expect(next.opening!.layout![1]).toEqual({ title: 'Extras', fields: ['term_years'] });
    next = removeGroup(next, 1);
    expect(next.opening!.layout!.length).toBe(1);
    next = setSteps(next, []);
    expect(next.opening!.steps).toBeUndefined();
    next = updateOpening(next, { currency: { default: 'EUR', fixed: 'EUR' }, opened_on_default: 'today', modes: undefined });
    expect(next.opening!.currency).toEqual({ default: 'EUR', fixed: 'EUR' });
    expect(next.opening!.opened_on_default).toBe('today');
    expect('modes' in next.opening!).toBe(false);
  });
});

describe('label and screen edits', () => {
  const doc = (): Presentation => ({ presentation_version: 1, positions: { balance: { label: 'Balance', unit: 'currency' } },
    actions: [{ id: 'deposit', kind: 'post', label: 'Deposit', transaction_type: 'deposit', inputs: { amount: { label: 'Amount' } } }] });
  test('labels', () => {
    let next = setLabel(doc(), 'positions', 'balance', { label: 'Savings balance' });
    expect(next.positions!.balance).toEqual({ label: 'Savings balance', unit: 'currency' });
    next = setLabel(next, 'positions', 'balance', { label: undefined, unit: undefined });
    expect(next.positions).toBeUndefined();
    next = setLabel(next, 'dates', 'end_date', { label: 'Maturity' });
    expect(next.dates).toEqual({ end_date: { label: 'Maturity' } });
    next = setTransactionLabel(next, 'deposit', { accrual: false });
    expect(next.transaction_types).toEqual({ deposit: { accrual: false } });
    next = setAccountType(next, { label: 'Savings' });
    expect(next.account_type).toEqual({ label: 'Savings' });
  });
  test('actions', () => {
    expect(setActionKind(doc().actions![0], 'advance')).toEqual({ id: 'deposit', kind: 'advance', label: 'Deposit' });
    expect(actionInputs.property).toEqual(['from', 'value']);
    expect(actionInputs.date).toEqual(['from', 'value']);
    const dated = { id: 'roll', kind: 'date' as const, label: 'Roll', date: 'maturity_date', inputs: { value: { default: 'opened_on' as const } } };
    expect(setActionKind(dated, 'property')).toEqual({ id: 'roll', kind: 'property', label: 'Roll', inputs: { value: { default: 'opened_on' } } });
    expect(setActionKind({ ...dated, kind: 'date' }, 'date').date).toBe('maturity_date');
    expect(setActions(doc(), []).actions).toEqual([]);
    expect('actions' in setActions(doc(), undefined)).toBe(false);
  });
  test('overview, ledger, schedule and moveItem', () => {
    let next = setOverview(doc(), { featured_positions: ['balance'], summary_position: 'balance' });
    expect(next.overview).toEqual({ featured_positions: ['balance'], summary_position: 'balance' });
    next = setOverview(next, { featured_positions: undefined, summary_position: undefined });
    expect(next.overview).toBeUndefined();
    next = setOverview(next, { summary_instalment: { label: 'Monthly payment' } });
    expect(next.overview).toEqual({ summary_instalment: { label: 'Monthly payment' } });
    next = setOverview(next, { summary_instalment: undefined });
    expect(next.overview).toBeUndefined();
    next = setLedger(next, { columns: ['value_date', 'amount'], default_filters: { origins: ['external'], show_accruals: true } });
    expect(next.ledger!.columns).toEqual(['value_date', 'amount']);
    next = setSchedule(next, { fixable: false });
    expect(next.schedule).toEqual({ fixable: false });
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a'], 0, 1)).toEqual(['a']);
  });
});

describe('placeField', () => {
  const doc = (): Presentation => ({ presentation_version: 1, opening: {
    fields: [{ id: 'a', label: 'A', type: 'decimal' }, { id: 'b', label: 'B', type: 'decimal' }],
    layout: [{ title: 'One', fields: ['a', 'b'] }, { title: 'Two', fields: [] }],
  } });
  test('moves a field to the end of another group', () => {
    expect(placeField(doc(), 'a', 1).opening?.layout).toEqual([{ title: 'One', fields: ['b'] }, { title: 'Two', fields: ['a'] }]);
  });
  test('takes a field out of every group when no group is given', () => {
    expect(placeField(doc(), 'b', undefined).opening?.layout?.[0].fields).toEqual(['a']);
  });
  test('leaves a document without groups alone', () => {
    const bare: Presentation = { presentation_version: 1, opening: { fields: [{ id: 'a', label: 'A', type: 'decimal' }] } };
    expect(placeField(bare, 'a', 0)).toEqual(bare);
  });
});

describe('addGroupKeepingFields', () => {
  const fields = [{ id: 'a', label: 'A', type: 'decimal' as const }, { id: 'b', label: 'B', type: 'decimal' as const }];
  test('the first group takes every field exactly once', () => {
    const next = addGroupKeepingFields({ presentation_version: 1, opening: { fields } });
    expect(next.opening?.layout).toEqual([{ title: 'Section 1', fields: ['a', 'b'] }]);
  });
  test('later groups start empty and the others stay as they are', () => {
    const next = addGroupKeepingFields({ presentation_version: 1, opening: { fields, layout: [{ title: 'One', fields: ['a'] }] } });
    expect(next.opening?.layout).toEqual([{ title: 'One', fields: ['a'] }, { title: 'Section 2', fields: [] }]);
  });
});

describe('chart line positions', () => {
  const order = ['purchases', 'cash_advances', 'fees'];
  test('a position joins in the type order and leaves without collapsing the others', () => {
    expect(toggleLinePosition(['fees', 'purchases'], 'cash_advances', true, order)).toEqual(['purchases', 'cash_advances', 'fees']);
    expect(toggleLinePosition(['purchases', 'cash_advances', 'fees'], 'cash_advances', false, order)).toEqual(['purchases', 'fees']);
  });
  test('the last position stays, and a line without positions gains one', () => {
    expect(toggleLinePosition(['fees'], 'fees', false, order)).toEqual(['fees']);
    expect(toggleLinePosition(undefined, 'fees', true, order)).toEqual(['fees']);
  });
  test('a name the type no longer has stays at the end until it is turned off', () => {
    expect(toggleLinePosition(['gone', 'fees'], 'purchases', true, order)).toEqual(['purchases', 'fees', 'gone']);
    expect(toggleLinePosition(['gone', 'fees'], 'gone', false, order)).toEqual(['fees']);
  });
});

describe('new chart line ids', () => {
  test('a new line skips the ids of lines and areas', () => {
    expect(newChartLineId(undefined)).toBe('line1');
    expect(newChartLineId({ scales: 'shared', areas: [{ id: 'line1', label: 'Paid', add: ['payment'] }] })).toBe('line2');
    expect(newChartLineId({ scales: 'shared', lines: [{ id: 'line2', label: 'B', positions: ['b'] }],
      areas: [{ id: 'line1', label: 'Paid', add: ['payment'] }] })).toBe('line3');
  });
});

describe('opening modes', () => {
  const offered = ['live', 'forecast'] as const;
  test('unticking one of two leaves the other; ticking it back leaves modes out, as every mode is offered', () => {
    expect(toggleMode(offered, offered, 'forecast', false)).toEqual(['live']);
    expect(toggleMode(offered, ['live'], 'forecast', true)).toBeUndefined();
    expect(toggleMode(offered, ['forecast'], 'live', true)).toBeUndefined();
  });
  test('the last mode chosen cannot be unticked, and either can be once both are chosen', () => {
    expect(modeLocked(['live'], 'live')).toBe(true);
    expect(modeLocked(['live'], 'forecast')).toBe(false);
    expect(modeLocked(['live', 'forecast'], 'live')).toBe(false);
  });
});
