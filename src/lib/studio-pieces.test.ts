import { expect, test } from 'bun:test';
import { asConfiguration } from './configuration-doc';
import { actionIds, checklist, constraintReason, featuredPlan, nextRunNumber, pieceHeld, pieceLabel, type DraftLike, type Piece } from './studio-pieces';

const draft = (configuration: Record<string, unknown>, presentation: Record<string, unknown> = {}, bindings: DraftLike['bindings'] = []): DraftLike =>
  ({ configuration: asConfiguration({ name: 'x_1', ...configuration }), presentation: { presentation_version: 1, ...presentation } as DraftLike['presentation'], bindings });

const balance: Piece = { kind: 'position', name: 'balance', label: 'Balance', unit: 'currency', replay_minimum: '0' };

test('a position is held when its name, label, unit and replay minimum match', () => {
  const ok = draft({ positions: ['balance'], replay_minimums: { balance: '0.00' } }, { positions: { balance: { label: ' Balance ', unit: 'currency' } } });
  expect(pieceHeld(balance, ok)).toBe(true);
  const wrongLabel = draft({ positions: ['balance'], replay_minimums: { balance: '0' } }, { positions: { balance: { label: 'Bal', unit: 'currency' } } });
  expect(pieceHeld(balance, wrongLabel)).toBe(false);
  expect(pieceHeld(balance, draft({}))).toBe(false);
});

test('a rate compares percent tiers with the stored fractions, by from', () => {
  const piece: Piece = { kind: 'rate', name: 'interest', effective: '2026-01-01', tiers: [
    { from: '0', to: '10000', rate: '2.50' }, { from: '10000', to: '1000000000', rate: '3' }] };
  const stored = draft({ rates: [{ name: 'interest', tiers: { '2026-01-01': [
    { from: '10000', to: '1000000000', rate: '0.03' }, { from: '0', to: '10000.00', rate: '0.025' }] } }] });
  expect(pieceHeld(piece, stored)).toBe(true);
  const short = draft({ rates: [{ name: 'interest', tiers: { '2026-01-01': [{ from: '0', to: '10000', rate: '0.025' }] } }] });
  expect(pieceHeld(piece, short)).toBe(false);
});

test('expressions match without whitespace and only named fields count', () => {
  const rule: Piece = { kind: 'rule', name: 'accrual', schedule: 'daily', timing: 'EndOfDay', transaction_type: 'accrual',
    amount: 'round(accountType.interest.get_fee(value_date, 0, account.balance) / 365, 10)' };
  const stored = draft({ scheduled_transactions: [{ name: 'accrual', schedule: 'daily', timing: 'EndOfDay', transaction_type: 'accrual',
    amount_expression: 'round( accountType.interest.get_fee(value_date,0,account.balance) /365, 10 )' }] });
  expect(pieceHeld(rule, stored)).toBe(true);
});

test('a calendar is held when the draft binds it; sources and actions match their presentation', () => {
  expect(pieceHeld({ kind: 'calendar', name: 'US' }, draft({}, {}, [{ name: 'US', revision: 'cal-1' }]))).toBe(true);
  const source: Piece = { kind: 'source', target: 'date:maturity', value: { source: 'date_offset', from: { source: 'opened_on' }, months: { source: 'field', field: 'term_months' } } };
  expect(pieceHeld(source, draft({}, { opening: { dates: { maturity: { months: { field: 'term_months', source: 'field' }, from: { source: 'opened_on' }, source: 'date_offset' } } } }))).toBe(true);
  const action: Piece = { kind: 'action', id: 'deposit', action: 'post', label: 'Deposit', transaction_type: 'deposit' };
  expect(pieceHeld(action, draft({}, { actions: [{ id: 'action_1', kind: 'post', label: 'Deposit', transaction_type: 'deposit' }] }))).toBe(true);
  expect(actionIds([action], [{ id: 'advance', kind: 'advance' }, { id: 'action_1', kind: 'post', label: 'Deposit', transaction_type: 'deposit' }])).toEqual({ deposit: 'action_1' });
  const featured: Piece = { kind: 'overview', featured_positions: ['balance', 'accrued_interest'], summary_position: 'balance' };
  expect(pieceHeld(featured, draft({ positions: ['balance', 'accrued_interest'] }, { overview: { summary_position: 'balance' } }))).toBe(true);
});

test('the checklist ticks each piece and treats a missing draft as nothing held', () => {
  const pieces: Piece[] = [balance, { kind: 'position', name: 'accrued_interest', label: 'Accrued interest', unit: 'currency' }];
  const stored = draft({ positions: ['balance'], replay_minimums: { balance: '0' } }, { positions: { balance: { label: 'Balance', unit: 'currency' } } });
  expect(checklist(pieces, stored).map(item => item.held)).toEqual([true, false]);
  expect(checklist(pieces, undefined).map(item => item.held)).toEqual([false, false]);
  expect(pieceLabel(balance)).toBe('balance · Balance · currency · replay minimum 0');
});

test('the next run number follows the highest in use', () => {
  expect(nextRunNumber('simple_savings_tour', [])).toBe(1);
  expect(nextRunNumber('simple_savings_tour', ['simple_savings_tour_1', 'simple_savings_tour_3', 'other_9', 'simple_savings_tour_x'])).toBe(4);
});

test('a constraint reason is found by name', () => {
  const tour = { steps: [{ build: [{ kind: 'constraint', name: 'covered', expression: 'account.balance >= 0', reason: 'Insufficient funds' }] }] };
  expect(constraintReason(tour, 'covered')).toBe('Insufficient funds');
  expect(constraintReason(tour, 'nope')).toBeUndefined();
});

test('playback repairs a featured list with the right positions in the wrong order', () => {
  expect(featuredPlan(['accrued_interest', 'balance'], ['balance', 'accrued_interest']))
    .toEqual({ remove: ['accrued_interest', 'balance'], add: ['balance', 'accrued_interest'] });
  expect(featuredPlan(['balance', 'fees'], ['balance', 'accrued_interest'])).toEqual({ remove: ['fees'], add: ['accrued_interest'] });
  expect(featuredPlan(['balance', 'accrued_interest'], ['balance', 'accrued_interest'])).toEqual({ remove: [], add: [] });
  expect(featuredPlan(['accrued_interest'], ['balance', 'accrued_interest'])).toEqual({ remove: ['accrued_interest'], add: ['balance', 'accrued_interest'] });
});
