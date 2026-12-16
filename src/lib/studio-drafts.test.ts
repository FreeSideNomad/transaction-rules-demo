import { describe, expect, test } from 'bun:test';
import { DRAFTS_KEY, blankDraft, createDraftStore, duplicateDraft, duplicateNameProblem, editDraft } from './studio-drafts';
import type { PublishedAccountType } from '../account-api';

const memory = (initial?: string) => {
  const map = new Map<string, string>(initial ? [[DRAFTS_KEY, initial]] : []);
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map };
};
const revision = {
  product_revision: 'tiered-savings-v2', lineage: 'tiered_savings', number: 2,
  configuration: { name: 'tiered_savings', positions: ['balance'], properties: [], dates: [], rates: [], transaction_types: [],
    schedule_types: [], scheduled_transactions: [], triggered_transactions: [], calendars: [{ name: 'uk', holidays: [] }] },
  presentation: { presentation_version: 1, account_type: { label: 'Tiered savings' } },
  calendars: [{ name: 'uk', revision: 'cal-3', number: 3 }],
} as unknown as PublishedAccountType;
let n = 0; const id = () => 'd' + ++n;

describe('draft store', () => {
  test('an edit draft strips calendars and keeps bindings', () => {
    const draft = editDraft(revision, id);
    expect(draft.origin).toBe('edit');
    expect(draft.base_revision).toBe('tiered-savings-v2');
    expect('calendars' in draft.configuration).toBe(false);
    expect(draft.bindings).toEqual([{ name: 'uk', revision: 'cal-3' }]);
    expect(draft.calendar_edits).toEqual({});
  });
  test('a duplicate renames the lineage and label, and keeps the source for comparison', () => {
    const draft = duplicateDraft(revision, 'bonus_saver', 'Bonus Saver', id);
    expect(draft.origin).toBe('duplicate');
    expect(draft.configuration.name).toBe('bonus_saver');
    expect(draft.presentation?.account_type?.label).toBe('Bonus Saver');
    expect(draft.base_revision).toBe('tiered-savings-v2');
  });
  test('a blank draft has every list empty', () => {
    expect(blankDraft(id).configuration.positions).toEqual([]);
  });
  test('save, list newest first, get, remove', () => {
    const storage = memory();
    const times = ['2026-12-15T10:00:00Z', '2026-12-15T11:00:00Z'];
    const store = createDraftStore(storage, () => times.shift()!, id);
    const a = store.save({ ...editDraft(revision, id), updated_at: '' });
    const b = store.save({ ...blankDraft(id), updated_at: '' });
    expect(store.list().map(d => d.id)).toEqual([b.id, a.id]);
    expect(store.get(a.id)?.updated_at).toBe('2026-12-15T10:00:00Z');
    store.remove(a.id);
    expect(store.get(a.id)).toBeUndefined();
    expect(JSON.parse(storage.map.get(DRAFTS_KEY)!)).toHaveProperty(b.id);
  });
  test('a stored last_validation of the wrong shape is ignored and the draft is kept', () => {
    const storage = memory();
    const store = createDraftStore(storage, () => 't', id);
    const good = store.save({ ...blankDraft(id), last_validation: { state: 'invalid', count: 2 }, updated_at: '' });
    const raw = JSON.parse(storage.map.get(DRAFTS_KEY)!);
    raw[good.id].last_validation = { state: 'maybe', count: 'x' };
    storage.map.set(DRAFTS_KEY, JSON.stringify(raw));
    const reread = createDraftStore(storage, () => 't', id);
    expect(reread.get(good.id)).toBeDefined();
    expect(reread.get(good.id)?.last_validation).toBeUndefined();
    expect(reread.dropped).toBe(0);
  });
  test('recording a validation keeps updated_at, the order and persists', () => {
    const storage = memory();
    const times = ['2026-12-15T10:00:00Z', '2026-12-15T11:00:00Z', '2026-12-15T12:00:00Z'];
    const store = createDraftStore(storage, () => times.shift()!, id);
    const a = store.save({ ...editDraft(revision, id), updated_at: '' });
    const b = store.save({ ...blankDraft(id), updated_at: '' });
    store.recordValidation(a.id, { state: 'invalid', count: 3 });
    expect(store.get(a.id)?.updated_at).toBe('2026-12-15T10:00:00Z');
    expect(store.get(a.id)?.last_validation).toEqual({ state: 'invalid', count: 3 });
    expect(store.list().map(d => d.id)).toEqual([b.id, a.id]);
    expect(JSON.parse(storage.map.get(DRAFTS_KEY)!)[a.id].last_validation.count).toBe(3);
    store.recordValidation('gone', { state: 'valid', count: 0 });
    expect(store.get('gone')).toBeUndefined();
  });
  test('editDraftFor finds only edit drafts of that lineage', () => {
    const store = createDraftStore(memory(), () => 't', id);
    store.save({ ...duplicateDraft(revision, 'bonus_saver', 'Bonus', id), updated_at: '' });
    expect(store.editDraftFor('tiered_savings')).toBeUndefined();
    const edit = store.save({ ...editDraft(revision, id), updated_at: '' });
    expect(store.editDraftFor('tiered_savings')?.id).toBe(edit.id);
  });
  test('unreadable entries are dropped and counted', () => {
    const store = createDraftStore(memory(JSON.stringify({ bad: { id: 'bad' }, good: { ...blankDraft(() => 'good'), updated_at: 't' } })));
    expect(store.list().map(d => d.id)).toEqual(['good']);
    expect(store.dropped).toBe(1);
    expect(createDraftStore(memory('not json')).dropped).toBe(1);
  });
  test('a duplicate name must be a new, valid lineage', () => {
    expect(duplicateNameProblem('', ['a'])).toBe('Enter a name.');
    expect(duplicateNameProblem('Bad Name', [])).toBe('Use lower-case letters, digits and underscores, starting with a letter.');
    expect(duplicateNameProblem('tiered_savings', ['tiered_savings'])).toBe('An Account Type called tiered_savings already exists.');
    expect(duplicateNameProblem('bonus_saver', ['tiered_savings'])).toBeUndefined();
  });
});
