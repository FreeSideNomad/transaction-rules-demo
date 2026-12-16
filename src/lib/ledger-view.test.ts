import { expect, test } from 'bun:test';
import type { AccountPosting } from '../account-api';
import { ledgerView } from './ledger-view';

const row = (sequence: string, type: string, extra: Partial<AccountPosting> = {}, positions?: Record<string, string>): AccountPosting => ({
  sequence, parent: null, type, valueDate: '2027-01-01', amount: '0', adjustment: false, systemGenerated: false, fullPrecision: false, positions, ...extra,
});
const display = (origins: string[], showAccruals: boolean, columns: string[] = []) => ({
  transaction_types: [{ name: 'interest', accrual: true }, { name: 'deposit', accrual: false }],
  ledger: { columns, default_filters: { origins, show_accruals: showAccruals } },
}) as any;
const positions = [{ name: 'balance' }] as any;
// No running totals here, so no position is traced and only the filters decide.
const postings = [row('1', 'deposit'), row('2', 'deposit', { systemGenerated: true }), row('3', 'interest', { systemGenerated: true })];
const traced = [row('1', 'deposit', {}, { balance: '100' }), row('2', 'deposit', {}, { balance: '101' })];

test('the default origins decide which rows the preview takes', () => {
  expect(ledgerView(postings, positions, display(['external', 'engine'], true)).rows.map(r => r.sequence)).toEqual(['1', '2', '3']);
  // The opening posting is external: turning that origin off hides it, as the real ledger does.
  expect(ledgerView(postings, positions, display(['engine'], true)).rows.map(r => r.sequence)).toEqual(['2', '3']);
});
test('accruals follow their own default', () => {
  expect(ledgerView(postings, positions, display(['external', 'engine'], false)).rows.map(r => r.sequence)).toEqual(['1', '2']);
});
test('a person\'s choice overrides the defaults', () => {
  expect(ledgerView(postings, positions, display(['engine'], true), { origins: ['external'] }).rows.map(r => r.sequence)).toEqual(['1']);
});
test('the traced positions come from the running columns, else the first one with history', () => {
  expect(ledgerView(traced, positions, display(['external'], true, ['running:balance'])).traces.map(p => p.name)).toEqual(['balance']);
  expect(ledgerView(traced, positions, display(['external'], true)).traces.map(p => p.name)).toEqual(['balance']);
  expect(ledgerView(postings, positions, display(['external'], true)).traces).toEqual([]);
});
