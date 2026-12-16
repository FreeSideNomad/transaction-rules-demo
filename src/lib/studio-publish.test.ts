import { describe, expect, test } from 'bun:test';
import { AccountHttpError, LineageConflict } from '../account-api';
import { publishDraft, reconcilePublish } from './studio-publish';

function fakeApi(over: Partial<Record<'publishCalendar' | 'publishType' | 'listTypes', (...a: any[]) => Promise<any>>> = {}) {
  const calls: string[] = [];
  const api = {
    publishCalendar: over.publishCalendar ?? (async (c: any, base: string) => { calls.push('cal ' + c.name + ' ' + base); return { revision: 'cal-new' }; }),
    publishType: over.publishType ?? (async (_c: any, p: any) => { calls.push('type ' + JSON.stringify(p.calendars)); return { product_revision: 'r3' }; }),
    listTypes: over.listTypes ?? (async () => [{ product_revision: 'r9', number: 9 }]),
  } as any;
  return { api, calls };
}
const draft = { id: 'd', origin: 'edit', base_revision: 'r2', configuration: { name: 's', positions: [], properties: [], dates: [], rates: [],
  transaction_types: [], schedule_types: [], scheduled_transactions: [], triggered_transactions: [] },
  bindings: [{ name: 'uk', revision: 'cal-3' }, { name: 'us', revision: 'cal-9' }],
  calendar_edits: { uk: { base_revision: 'cal-3', calendar: { name: 'uk', holidays: [{ description: 'x', value: '2027-03-15' }] } } },
  updated_at: 't' } as any;
const revisions = { 'cal-3': { calendar: { name: 'uk', holidays: [] } }, 'cal-9': { calendar: { name: 'us', holidays: [] } } } as any;

test('publishes edited calendars first and binds the new ids', async () => {
  const { api, calls } = fakeApi();
  expect(await publishDraft(api, draft, revisions, 'note')).toEqual({ kind: 'published', revision: 'r3' });
  expect(calls).toEqual(['cal uk cal-3', 'type ["cal-new","cal-9"]']);
});
test('a calendar conflict stops before the type', async () => {
  const { api, calls } = fakeApi({ publishCalendar: async () => { throw new LineageConflict(); } });
  const outcome = await publishDraft(api, draft, revisions, '');
  expect(outcome.kind).toBe('calendar_conflict');
  expect(calls).toEqual([]);
});
test('a type failure after calendars published records them on the draft', async () => {
  const { api } = fakeApi({ publishType: async () => { throw new AccountHttpError(422, 'invalid', 'bad', [{ path: '/x', code: 'c', message: 'm' }]); } });
  const outcome = await publishDraft(api, draft, revisions, '');
  expect(outcome.kind).toBe('failed');
  if (outcome.kind !== 'failed') return;
  expect(outcome.draft.bindings[0]).toEqual({ name: 'uk', revision: 'cal-new' });
  expect(outcome.draft.calendar_edits).toEqual({});
  expect(outcome.message).toContain('calendar revisions');
});
test('a type conflict names the latest revision', async () => {
  const { api } = fakeApi({ publishType: async () => { throw new LineageConflict(); } });
  const outcome = await publishDraft(api, { ...draft, calendar_edits: {} }, revisions, '');
  expect(outcome).toMatchObject({ kind: 'type_conflict', latest: 'r9' });
});
test('duplicates publish without base_revision', async () => {
  let publication: any;
  const { api } = fakeApi({ publishType: async (_c, p) => { publication = p; return { product_revision: 'n1' }; } });
  await publishDraft(api, { ...draft, origin: 'duplicate', calendar_edits: {} }, revisions, '');
  expect(publication.base_revision).toBeUndefined();
});
test('a 409 reported as an HTTP error is still a type conflict', async () => {
  const { api } = fakeApi({ publishType: async () => { throw new AccountHttpError(409, 'revision_conflict', 'stale'); } });
  const outcome = await publishDraft(api, { ...draft, calendar_edits: {} }, revisions, '');
  expect(outcome.kind).toBe('type_conflict');
});
test('a failure carries the error code so presentation pointers can be routed', async () => {
  const { api } = fakeApi({ publishType: async () => { throw new AccountHttpError(422, 'presentation_invalid', 'bad', [{ path: '/account_type/label', code: 'c', message: 'm' }]); } });
  const outcome = await publishDraft(api, draft, revisions, '');
  expect(outcome.kind === 'failed' && outcome.code).toBe('presentation_invalid');
});

describe('reconciling a finished publish with the stored draft', () => {
  const stored = { ...draft, updated_at: 'later' } as any;
  const done = { ...draft, calendar_edits: {}, bindings: [{ name: 'uk', revision: 'cal-new' }, { name: 'us', revision: 'cal-9' }] };

  test('a success removes the draft', () => {
    expect(reconcilePublish(stored, { kind: 'published', revision: 'r3' })).toEqual({ action: 'remove' });
  });
  test('a draft discarded meanwhile is never recreated', () => {
    expect(reconcilePublish(undefined, { kind: 'published', revision: 'r3' })).toEqual({ action: 'none' });
    expect(reconcilePublish(undefined, { kind: 'failed', message: 'x', diagnostics: [], draft: done } as any)).toEqual({ action: 'none' });
  });
  test('a failure keeps the draft as the outcome left it, with the published calendars recorded', () => {
    expect(reconcilePublish(stored, { kind: 'failed', message: 'x', diagnostics: [], draft: done } as any)).toEqual({ action: 'keep', draft: done });
    expect(reconcilePublish(stored, { kind: 'calendar_conflict', name: 'x', draft: done } as any)).toEqual({ action: 'keep', draft: done });
  });
});
