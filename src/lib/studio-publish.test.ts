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
  expect(await publishDraft(api, draft, revisions, 'note')).toMatchObject({ kind: 'published', revision: 'r3' });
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
  const at = (updated_at: string, extra: Record<string, unknown> = {}) => ({ ...draft, updated_at, ...extra }) as any;
  const published = (done: any) => ({ kind: 'published', revision: 'r3', draft: done }) as any;
  // The calendar edit has been published: the outcome's draft has no edit left and binds the new revision.
  const done = { ...draft, calendar_edits: {}, bindings: [{ name: 'uk', revision: 'cal-new' }, { name: 'us', revision: 'cal-9' }] };

  test('an unchanged draft is removed on success', () => {
    expect(reconcilePublish(at('t'), at('t'), published(done))).toEqual({ action: 'remove' });
  });
  test('a draft discarded meanwhile is never recreated', () => {
    expect(reconcilePublish(undefined, at('t'), published(done))).toEqual({ action: 'none' });
    expect(reconcilePublish(undefined, at('t'), { kind: 'failed', message: 'x', diagnostics: [], draft: done } as any)).toEqual({ action: 'none' });
  });
  test('a draft edited meanwhile is kept, based on the published revision, and says so', () => {
    const stored = at('later', { configuration: { ...draft.configuration, version: 9 } });
    const result = reconcilePublish(stored, at('t'), published(done));
    expect(result.action).toBe('keep');
    if (result.action !== 'keep') return;
    expect(result.edited).toBe(true);
    expect(result.draft.configuration).toEqual(stored.configuration);
    expect(result.draft).toMatchObject({ origin: 'edit', base_revision: 'r3' });
    // The calendar edit that was published is not published twice.
    expect(result.draft.calendar_edits).toEqual({});
    expect(result.draft.bindings[0]).toEqual({ name: 'uk', revision: 'cal-new' });
  });
  test('a calendar edit changed meanwhile stays an edit', () => {
    const newer = { uk: { base_revision: 'cal-3', calendar: { name: 'uk', holidays: [{ description: 'y', value: '2027-04-01' }] } } };
    const result = reconcilePublish(at('later', { calendar_edits: newer }), at('t'), published(done));
    if (result.action !== 'keep') throw new Error('kept');
    expect(result.draft.calendar_edits).toEqual(newer);
    expect(result.draft.bindings[0]).toEqual({ name: 'uk', revision: 'cal-3' });
  });
  test('a failure on an unchanged draft stores the outcome draft', () => {
    const result = reconcilePublish(at('t'), at('t'), { kind: 'failed', message: 'x', diagnostics: [], draft: done } as any);
    expect(result).toEqual({ action: 'keep', draft: done, edited: false });
  });
  test('a failure on a draft edited meanwhile keeps the newer draft', () => {
    const stored = at('later', { configuration: { ...draft.configuration, version: 9 } });
    const result = reconcilePublish(stored, at('t'), { kind: 'calendar_conflict', name: 'x', draft: done } as any);
    if (result.action !== 'keep') throw new Error('kept');
    expect(result.edited).toBe(true);
    expect(result.draft.configuration).toEqual(stored.configuration);
    expect(result.draft.base_revision).toBe('r2');
  });
});
