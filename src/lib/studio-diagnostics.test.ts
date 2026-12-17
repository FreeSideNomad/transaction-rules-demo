import { expect, test } from 'bun:test';
import { countBySection, groupBySection, sectionOf } from './studio-diagnostics';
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
  // boundary-safe prefixes
  ['/calendarsx/0', 'json'], ['/configurationx/name', 'json'], ['/presentationx/opening', 'json'],
])('%s → %s', (pointer, section) => expect<string>(sectionOf(pointer)).toBe(section));

// Pointers as the engine's presentation validator reports them under `presentation_invalid`: bare, document-relative.
test.each([
  ['/opening/fields/0', 'opening'], ['/opening/steps/1', 'opening'], ['/actions/2', 'screen'],
  ['/overview/featured_positions', 'screen'], ['/ledger', 'screen'], ['/schedule', 'screen'],
  ['/positions/balance/label', 'overview'], ['/transaction_types/deposit/label', 'rules'],
  ['/presentation_version', 'json'], ['', 'json'],
])('presentation bare %s → %s', (pointer, section) => expect<string>(sectionOf(pointer, 'presentation')).toBe(section));

test('a bare presentation pointer without the source is not a presentation pointer', () => {
  expect(sectionOf('/opening/fields/0')).toBe('json');
});

test('counts', () => expect(countBySection([{ path: '/configuration/rates/0', code: 'c', message: 'm' },
  { path: '/configuration/rates/1', code: 'c', message: 'm' }])).toEqual({ rates: 2 }));

test('counts presentation_invalid diagnostics by their bare document-relative paths', () => {
  expect(countBySection([
    { path: '/opening/fields/0', code: 'c', message: 'm' },
    { path: '/actions/2', code: 'c', message: 'm' },
    { path: '/presentation_version', code: 'c', message: 'm' },
  ], 'presentation_invalid')).toEqual({ opening: 1, screen: 1, json: 1 });
});

test('counts other codes by their prefixed pointers, presentation ones included', () => {
  expect(countBySection([
    { path: '/presentation/actions/2', code: 'c', message: 'm' },
    { path: '/configuration/name', code: 'c', message: 'm' },
  ], 'configuration_invalid')).toEqual({ screen: 1, overview: 1 });
});

test('groups bare presentation_invalid pointers the way the counts do', () => {
  const diagnostics = [
    { path: '/opening/fields/0', code: 'c', message: 'a' }, { path: '/actions/2', code: 'c', message: 'b' },
    { path: '/opening/layout/1', code: 'c', message: 'c' },
  ];
  const groups = groupBySection(diagnostics, 'presentation_invalid');
  expect(Object.fromEntries(Object.entries(groups).map(([id, items]) => [id, items.length])))
    .toEqual(countBySection(diagnostics, 'presentation_invalid'));
  expect(groups.opening?.map(d => d.message)).toEqual(['a', 'c']);
  expect(groups.screen?.map(d => d.message)).toEqual(['b']);
});
