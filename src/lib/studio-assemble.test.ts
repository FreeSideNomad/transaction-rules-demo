import { expect, test } from 'bun:test';
import { assembleDraft, draftCalendars } from './studio-assemble';
const draft = { id: 'd', origin: 'edit', base_revision: 'r2', configuration: { name: 's', positions: [], properties: [], dates: [], rates: [],
  transaction_types: [], schedule_types: [], scheduled_transactions: [], triggered_transactions: [] },
  bindings: [{ name: 'uk', revision: 'cal-3' }, { name: 'us', revision: 'cal-9' }],
  calendar_edits: { uk: { base_revision: 'cal-3', calendar: { name: 'uk', holidays: [{ description: 'x', value: '2027-03-15' }] } } },
  updated_at: 't' } as any;
const revisions = { 'cal-3': { calendar: { name: 'uk', holidays: [] } }, 'cal-9': { calendar: { name: 'us', holidays: [] } } } as any;

test('edited calendars replace their bound bodies, in binding order', () => {
  expect(draftCalendars(draft, revisions)).toEqual([
    { name: 'uk', holidays: [{ description: 'x', value: '2027-03-15' }] }, { name: 'us', holidays: [] }]);
  expect(assembleDraft(draft, revisions)?.calendars).toHaveLength(2);
});
test('a bound revision that is not loaded yet gives undefined', () => {
  expect(assembleDraft(draft, { 'cal-3': revisions['cal-3'] })).toBeUndefined();
});
test('no bindings leaves calendars out', () => {
  expect('calendars' in assembleDraft({ ...draft, bindings: [], calendar_edits: {} }, {})!).toBe(false);
});
