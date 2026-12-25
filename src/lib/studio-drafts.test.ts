import { describe, expect, test } from 'bun:test';
import { DRAFTS_KEY, blankDraft, createDraftStore, duplicateDraft, duplicateNameProblem, editDraft, heldBack, namesInUse } from './studio-drafts';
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
  test('a name only another new or copied draft uses is in use, the draft\'s own and an edit draft\'s are not', () => {
    const named = (draftId: string, origin: 'new' | 'duplicate' | 'edit', name: string) => {
      const blank = blankDraft(() => draftId);
      return { ...blank, origin, updated_at: '', configuration: { ...blank.configuration, name } };
    };
    const drafts = [named('self', 'new', 'mine'), named('a', 'new', 'only_in_a_draft'), named('b', 'duplicate', 'a_copy'), named('c', 'edit', 'edited'), named('d', 'new', '')];
    expect(namesInUse(['tiered_savings'], drafts, 'self')).toEqual(['tiered_savings', 'only_in_a_draft', 'a_copy']);
    expect(duplicateNameProblem('only_in_a_draft', namesInUse([], drafts, 'self'))).toBe('An Account Type called only_in_a_draft already exists.');
  });
});

describe('typed rates', () => {
  test('are kept when well formed and dropped when not', () => {
    const good = { ...blankDraft(id), updated_at: '2026-12-15T10:00:00Z' };
    const table = { name: 'interest', versions: [{ date: '2027-01-01', tiers: [{ from: '0', to: '', percent: 'x' }] }] };
    const stored = { a1: { ...good, id: 'a1', typed_rates: { interest: table } }, a2: { ...good, id: 'a2', typed_rates: { interest: { name: 'interest', versions: [null] } } },
      a3: { ...good, id: 'a3' } };
    const store = createDraftStore(memory(JSON.stringify(stored)), undefined, id);
    expect(store.get('a1')?.typed_rates).toEqual({ interest: table });
    expect(store.get('a2')?.typed_rates).toBeUndefined();
    expect(store.get('a3')?.typed_rates).toBeUndefined();
    expect(store.dropped).toBe(0);
  });
});

describe('draft store with two tabs', () => {
  const shared = () => { const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map }; };
  test('a save in one tab does not overwrite another tab\'s draft', () => {
    const storage = shared();
    const a = createDraftStore(storage, () => '2026-12-15T10:00:00Z', id), b = createDraftStore(storage, () => '2026-12-15T11:00:00Z', id);
    const one = a.save({ ...blankDraft(id), updated_at: '' });
    const two = b.save({ ...blankDraft(id), updated_at: '' });
    expect(a.list().map(d => d.id).sort()).toEqual([one.id, two.id].sort());
    a.recordValidation(one.id, { state: 'valid', count: 0 });
    a.remove(one.id);
    expect(b.list().map(d => d.id)).toEqual([two.id]);
    expect(b.get(two.id)?.id).toBe(two.id);
  });
  test('two tabs cannot both create an edit draft for one lineage', () => {
    const storage = shared();
    const a = createDraftStore(storage, undefined, id), b = createDraftStore(storage, undefined, id);
    expect(a.editDraftFor('tiered_savings')).toBeUndefined();
    expect(b.editDraftFor('tiered_savings')).toBeUndefined();
    a.save({ ...editDraft(revision, id), updated_at: '' });
    expect(b.editDraftFor('tiered_savings')).toBeDefined();
  });
  test('a failed write leaves the stored drafts and the memory unchanged', () => {
    const storage = shared();
    const store = createDraftStore(storage, undefined, id);
    const kept = store.save({ ...blankDraft(id), updated_at: '' });
    const failing = { ...storage, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
    const full = createDraftStore(failing, undefined, id);
    expect(() => full.save({ ...kept, note: 'changed' })).toThrow();
    expect(full.get(kept.id)?.note).toBeUndefined();
    expect(store.get(kept.id)?.note).toBeUndefined();
  });
  test('unusable bindings and presentation are dropped from an entry, not the draft', () => {
    const good = { ...blankDraft(id), updated_at: '2026-12-15T10:00:00Z' };
    const bad = { ...good, id: 'x1', bindings: [null, { name: 'uk', revision: 'cal-3' }, { name: 1 }], presentation: 'oops' };
    const store = createDraftStore(memory(JSON.stringify({ x1: bad })), undefined, id);
    const read = store.get('x1')!;
    expect(read.bindings).toEqual([{ name: 'uk', revision: 'cal-3' }]);
    expect(read.presentation).toBeUndefined();
    expect(store.dropped).toBe(0);
  });
  test('json_pending keeps well-formed entries and drops the rest without losing the draft', () => {
    const good = { ...blankDraft(id), updated_at: '2026-12-15T10:00:00Z' };
    const entry = { text: '{ x', base: '{}' };
    const stored = {
      p1: { ...good, id: 'p1', json_pending: { configuration: entry, presentation: { text: 1, base: '{}' } } },
      p2: { ...good, id: 'p2', json_pending: 'x' },
      p3: { ...good, id: 'p3', json_pending: { configuration: 'old string shape', presentation: { text: 'only text' } } },
      p4: { ...good, id: 'p4', json_pending: { presentation: { text: '{}', base: '{}' } } },
    };
    const store = createDraftStore(memory(JSON.stringify(stored)), undefined, id);
    expect(store.get('p1')?.json_pending).toEqual({ configuration: entry });
    expect(store.get('p2')?.json_pending).toBeUndefined();
    expect(store.get('p3')?.json_pending).toBeUndefined();
    expect(store.get('p4')?.json_pending).toEqual({ presentation: { text: '{}', base: '{}' } });
    for (const key of ['p1', 'p2', 'p3', 'p4']) expect(store.get(key)).toBeDefined();
    expect(store.dropped).toBe(0);
  });
});

describe('drafts saved before charts had lines and areas', () => {
  const stored = (chart: unknown) => {
    const draft = { ...editDraft(revision, () => 'old'), updated_at: '2026-12-01T00:00:00Z',
      presentation: { presentation_version: 1, overview: { featured_positions: ['balance'], chart } } };
    return memory(JSON.stringify({ old: draft }));
  };
  test('each series becomes a line over its position, on a shared scale, keeping the first of a repeated id', () => {
    const store = createDraftStore(stored({ series: [
      { position: 'balance', label: 'Balance' }, { position: 'interest' }, { position: 'balance', label: 'Again' }, { label: 'no position' },
    ] }));
    expect(store.get('old')?.presentation?.overview).toEqual({ featured_positions: ['balance'], chart: { lines: [
      { id: 'balance', label: 'Balance', positions: ['balance'] },
      { id: 'interest', label: 'interest', positions: ['interest'] },
    ], scales: 'shared' } });
  });
  test('a chart whose series name no position is dropped', () => {
    const store = createDraftStore(stored({ series: [] }));
    expect(store.get('old')?.presentation?.overview).toEqual({ featured_positions: ['balance'] });
  });
  test('a chart already in lines and areas is kept as it is', () => {
    const chart = { areas: [{ id: 'paid', label: 'Paid', add: ['payment'] }], scales: 'separate' };
    expect(createDraftStore(stored(chart)).get('old')?.presentation?.overview?.chart).toEqual(chart as never);
  });
  test('a chart mixing series with current fields is left alone for validation to report', () => {
    const chart = { series: [{ position: 'balance' }], lines: [{ id: 'x', label: 'X', positions: ['balance'] }], limit: 'credit_limit' };
    expect(createDraftStore(stored(chart)).get('old')?.presentation?.overview?.chart).toEqual(chart as never);
  });
  test('a pending JSON edit based on the old presentation is based on the upgraded one, its text untouched', () => {
    const presentation = { presentation_version: 1, overview: { featured_positions: ['balance'], chart: { series: [{ position: 'balance' }] } } };
    const pretty = (v: unknown) => JSON.stringify(v, null, 2);
    const draft = { ...editDraft(revision, () => 'old'), updated_at: '2026-12-01T00:00:00Z', presentation,
      json_pending: { presentation: { text: 'typed {', base: pretty(presentation) }, configuration: { text: 'c', base: 'other' } } };
    const got = createDraftStore(memory(JSON.stringify({ old: draft }))).get('old')!;
    expect(got.json_pending?.presentation).toEqual({ text: 'typed {', base: pretty(got.presentation) });
    expect(got.json_pending?.presentation?.base).not.toBe(pretty(presentation));
    expect(got.json_pending?.configuration).toEqual({ text: 'c', base: 'other' });
    // a base that was already stale stays as it was
    const stale = { ...draft, json_pending: { presentation: { text: 't', base: 'old base' } } };
    expect(createDraftStore(memory(JSON.stringify({ old: stale }))).get('old')?.json_pending?.presentation?.base).toBe('old base');
  });
});

describe('a draft saved for an engine before 0.5', () => {
  const pretty = (v: unknown) => JSON.stringify(v, null, 2);
  const old = { ...revision.configuration, name: 'loan', dates: ['maturity'],
    schedule_types: [
      { name: 'cycle', frequency: 'MonthEnd', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'account.start_date' },
      { name: 'monthly', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'account.start_date' },
    ],
    instalment: { timing: 'EndOfDay', schedule: 'monthly', transaction_type: 'repayment', solve_for_zero_position: 'principal', solve_for_date: 'maturity' } };
  const draft = { ...editDraft(revision, () => 'old'), updated_at: '2026-12-01T00:00:00Z', configuration: old,
    json_pending: { configuration: { text: 'typed {', base: pretty(old) } } };

  test('gets the names the engine has now, and keeps everything else', () => {
    const got = createDraftStore(memory(JSON.stringify({ old: draft }))).get('old')!;
    expect(got.configuration.schedule_types).toEqual([{ ...old.schedule_types[0], frequency: 'Monthly', day_of_month_expression: '31' }, old.schedule_types[1]] as never);
    expect(got.configuration.instalment).toEqual({ timing: 'EndOfDay', schedule: 'monthly', transaction_type: 'repayment', solve_for_zero: 'principal', solve_for_date: 'maturity' });
    expect(got.json_pending?.configuration?.text).toBe('typed {');
    expect(JSON.parse(got.json_pending!.configuration!.base).instalment.solve_for_zero).toBe('principal');
  });
});

describe('heldBack', () => {
  const rates = [{ name: 'interest', tiers: { '2027-01-01': [{ from: '0', to: '100', rate: '0.01' }] } }];
  const draft = { ...editDraft(revision, id), configuration: { ...editDraft(revision, id).configuration, rates } } as ReturnType<typeof editDraft>;
  test('a saved draft with nothing held back is finished', () => {
    expect(heldBack(draft)).toBe(false);
  });
  test('a rate row typed but not a number holds the draft back, as Studio will not publish it', () => {
    const typed = { interest: { name: 'interest', versions: [{ date: '2027-01-01', tiers: [{ from: '0', to: '100', percent: 'abc' }] }] } };
    expect(heldBack({ ...draft, typed_rates: typed as never })).toBe(true);
  });
  test('JSON typed but not applied holds the draft back', () => {
    expect(heldBack({ ...draft, json_pending: { configuration: { text: '{', base: '{}' } } })).toBe(true);
  });
});
