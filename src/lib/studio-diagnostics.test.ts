import { expect, test } from 'bun:test';
import { countBySection, sectionOf } from './studio-diagnostics';
test.each([
  ['/configuration/positions/0', 'overview'], ['/configuration/name', 'overview'], ['/configuration/version', 'overview'],
  ['/configuration/rates/0/tiers/2026-01-01/1/to', 'rates'], ['/configuration/schedule_types/0/frequency', 'schedules'],
  ['/configuration/calendars/0', 'schedules'], ['/calendars/0', 'schedules'], ['/configuration/transaction_types/1', 'rules'],
  ['/configuration/scheduled_transactions/0/amount_expression', 'rules'], ['/configuration/triggered_transactions/0', 'rules'],
  ['/configuration/instalment/schedule', 'instalment'], ['/configuration/constraints/0', 'instalment'],
  ['/presentation/opening/fields/0', 'opening'], ['/presentation/positions/balance/label', 'overview'],
  ['/presentation/transaction_types/deposit/label', 'rules'], ['/presentation/overview/featured_positions', 'screen'],
  ['/presentation/actions/2', 'screen'], ['/presentation/ledger/columns', 'screen'], ['/presentation/schedule', 'screen'],
  ['/presentation/account_type/label', 'overview'], ['/somewhere', 'json'],
  // bare configuration pointers (no /configuration prefix)
  ['/positions/0', 'overview'], ['/rates/0/tiers/2026-01-01/1/to', 'rates'], ['/schedule_types/0/frequency', 'schedules'],
  ['/transaction_types/1/rules/0', 'rules'], ['/instalment/schedule', 'instalment'], ['/constraints/0/expression', 'instalment'],
  ['/names/0', 'json'],
])('%s → %s', (pointer, section) => expect(sectionOf(pointer)).toBe(section));
test('counts', () => expect(countBySection([{ path: '/configuration/rates/0', code: 'c', message: 'm' },
  { path: '/configuration/rates/1', code: 'c', message: 'm' }])).toEqual({ rates: 2 }));
