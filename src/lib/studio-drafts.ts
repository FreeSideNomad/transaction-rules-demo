import type { PublishedAccountType } from '../account-api';
import { asConfiguration, upgradedConfiguration, type Configuration } from './configuration-doc';
import { withoutCalendars } from './configuration-calendars';
import { upgradedPresentation, type Presentation } from './presentation-doc';
import { isRateTable, toRateTables, typedRateDiagnostics, type RateTable } from './rate-tables';

export type DraftOrigin = 'edit' | 'duplicate' | 'new';
export interface CalendarEdit { base_revision: string; calendar: Record<string, unknown> }
/** Text typed in an advanced JSON editor, and the JSON it started from, to notice when the draft changed underneath it. */
export interface JsonPending { text: string; base: string }
export interface Draft {
  id: string; origin: DraftOrigin; base_revision?: string;
  configuration: Configuration; presentation?: Presentation;
  bindings: { name: string; revision: string }[];
  calendar_edits: Record<string, CalendarEdit>;
  /** Rate tables typed but not yet sound enough for the configuration, by table name. The editors restore them; assembling and publishing ignore them. */
  typed_rates?: Record<string, RateTable>;
  /** JSON text typed in the advanced editors and not applied yet. Assembling and publishing ignore it; the workspace counts it as a problem until it is applied or reverted. */
  json_pending?: { configuration?: JsonPending; presentation?: JsonPending };
  note?: string; updated_at: string;
  /** The last settled validation, so the catalog can show a status without describing every draft. */
  last_validation?: { state: 'valid' | 'invalid'; count: number };
}
export interface DraftStore {
  list(): Draft[]; get(id: string): Draft | undefined; save(draft: Draft): Draft; remove(id: string): void;
  editDraftFor(lineage: string): Draft | undefined;
  /** Stores the settled validation without counting as an edit: updated_at and the list order stay. */
  recordValidation(id: string, value: NonNullable<Draft['last_validation']>): void;
  /** Entries dropped as unreadable since the store was created. */
  dropped: number;
}
export const DRAFTS_KEY = 'studio.drafts.v1';
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
export const lineageOf = (draft: Pick<Draft, 'configuration'>) => draft.configuration.name;

function readable(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false;
  const d = value as Partial<Draft>;
  return typeof d.id === 'string' && (d.origin === 'edit' || d.origin === 'duplicate' || d.origin === 'new')
    && !!d.configuration && typeof d.configuration === 'object' && Array.isArray(d.bindings)
    && !!d.calendar_edits && typeof d.calendar_edits === 'object' && typeof d.updated_at === 'string';
}

/** `last_validation` is a convenience: a stored one of the wrong shape is ignored rather than dropping the draft. */
function withReadableValidation(draft: Draft): Draft {
  const v = draft.last_validation as { state?: unknown; count?: unknown } | undefined;
  if (v && (v.state === 'valid' || v.state === 'invalid') && typeof v.count === 'number') return draft;
  const { last_validation: _ignored, ...rest } = draft;
  return rest;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Only the bad parts go: an unusable binding entry or presentation does not cost the whole draft.
 * A presentation saved before charts had lines and areas is upgraded as the engine upgrades a stored one,
 * and a configuration saved for an engine before 0.5 gets the names the engine has now. */
function withReadableParts(draft: Draft): Draft {
  const bindings = draft.bindings.filter(b => isPlainObject(b) && typeof b.name === 'string' && typeof b.revision === 'string');
  const { presentation, typed_rates, json_pending, ...rest } = draft;
  const configuration = upgradedConfiguration(draft.configuration) as Configuration;
  const typed = isPlainObject(typed_rates) ? Object.fromEntries(Object.entries(typed_rates).filter(([name, table]) => isRateTable(table) && table.name === name)) : {};
  const upgraded = isPlainObject(presentation) ? upgradedPresentation(presentation) : undefined;
  const pretty = (value: unknown) => JSON.stringify(value ?? {}, null, 2);
  // A pending edit began from the document as it was; once that is upgraded, its base follows so the edit is not taken as stale. Its text is the user's and stays.
  const rebased = (key: string, item: Record<string, unknown>) =>
    key === 'configuration' && configuration !== draft.configuration && item.base === pretty(draft.configuration) ? { ...item, base: pretty(configuration) } : key === 'presentation' && upgraded && presentation && item.base === pretty(presentation) && upgraded !== presentation
    ? { ...item, base: pretty(upgraded) } : item;
  const pending = isPlainObject(json_pending) ? Object.fromEntries((['configuration', 'presentation'] as const)
    .filter(key => { const item = json_pending[key]; return isPlainObject(item) && typeof item.text === 'string' && typeof item.base === 'string'; })
    .map(key => [key, rebased(key, json_pending[key] as unknown as Record<string, unknown>)])) : {};
  return { ...rest, configuration, bindings, ...(Object.keys(pending).length ? { json_pending: pending as Draft['json_pending'] } : {}), ...(upgraded ? { presentation: upgraded } : {}), ...(Object.keys(typed).length ? { typed_rates: typed as Record<string, RateTable> } : {}) };
}

export function createDraftStore(storage: Pick<Storage, 'getItem' | 'setItem'>, now = () => new Date().toISOString(), _newId = randomId): DraftStore {
  let dropped = 0;
  let cache: { raw: string | null; drafts: Record<string, Draft> } | undefined;
  /** Storage is the truth, since another tab may have changed it: it is parsed again whenever the stored text differs. */
  const read = (): Record<string, Draft> => {
    const raw = storage.getItem(DRAFTS_KEY);
    if (cache && cache.raw === raw) return cache.drafts;
    const drafts: Record<string, Draft> = {};
    let lost = 0;
    try {
      const parsed: unknown = JSON.parse(raw ?? '{}');
      if (isPlainObject(parsed)) {
        for (const [key, value] of Object.entries(parsed)) {
          if (readable(value) && value.id === key) {
            const draft = withReadableParts(withReadableValidation(value));
            drafts[key] = { ...draft, configuration: asConfiguration(draft.configuration as unknown as Record<string, unknown>) };
          }
          else lost += 1;
        }
      } else lost += 1;
    } catch { lost += 1; }
    dropped += lost;
    cache = { raw, drafts };
    return drafts;
  };
  /** Writes storage first; the cache follows only when that worked, so a full disk leaves memory and storage agreeing. */
  const commit = (drafts: Record<string, Draft>) => {
    const raw = JSON.stringify(drafts);
    storage.setItem(DRAFTS_KEY, raw);
    cache = { raw, drafts };
  };
  read();
  // Tidying unreadable entries is best effort: a full disk must not stop the store from opening.
  if (dropped) try { commit(read()); } catch { /* the next save tries again */ }
  return {
    get dropped() { return dropped; },
    list: () => Object.values(read()).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    get: id => read()[id],
    save: draft => { const saved = { ...draft, updated_at: now() }; commit({ ...read(), [saved.id]: saved }); return saved; },
    remove: id => { const { [id]: _gone, ...rest } = read(); commit(rest); },
    recordValidation: (id, value) => { const d = read()[id]; if (!d) return; commit({ ...read(), [id]: { ...d, last_validation: value } }); },
    editDraftFor: lineage => Object.values(read()).find(d => d.origin === 'edit' && lineageOf(d) === lineage),
  };
}

function fromRevision(revision: PublishedAccountType) {
  const bound = revision.calendars ?? [];
  return {
    configuration: asConfiguration(withoutCalendars(revision.configuration as unknown as Record<string, unknown>, true)),
    presentation: (revision.presentation ?? undefined) as Presentation | undefined,
    bindings: bound.map(binding => ({ name: binding.name, revision: binding.revision })),
    calendar_edits: {},
  };
}

export function editDraft(revision: PublishedAccountType, newId = randomId): Omit<Draft, 'updated_at'> {
  return { id: newId(), origin: 'edit', base_revision: revision.product_revision, ...fromRevision(revision) };
}

export function duplicateDraft(revision: PublishedAccountType, name: string, label: string, newId = randomId): Omit<Draft, 'updated_at'> {
  const base = fromRevision(revision);
  const presentation = { ...(base.presentation ?? { presentation_version: 1 }), account_type: { ...base.presentation?.account_type, label } } as Presentation;
  return { id: newId(), origin: 'duplicate', base_revision: revision.product_revision, ...base, configuration: { ...base.configuration, name }, presentation };
}

export function blankDraft(newId = randomId): Omit<Draft, 'updated_at'> {
  return { id: newId(), origin: 'new', configuration: asConfiguration({ name: '' }), presentation: { presentation_version: 1 }, bindings: [], calendar_edits: {} };
}

/** The names a new lineage cannot take: the published lineages, and those other new or copied drafts will publish. */
export const namesInUse = (published: string[], drafts: Draft[], self: string): string[] =>
  [...published, ...drafts.filter(d => d.id !== self && d.origin !== 'edit').map(lineageOf).filter(Boolean)];

export function duplicateNameProblem(name: string, lineages: string[]): string | undefined {
  if (!name.trim()) return 'Enter a name.';
  if (!/^[a-z][a-z0-9_]*$/.test(name)) return 'Use lower-case letters, digits and underscores, starting with a letter.';
  if (lineages.includes(name)) return 'An Account Type called ' + name + ' already exists.';
  return undefined;
}

/** Whether a draft keeps entries Studio has not applied yet: rate rows typed but not sound, or JSON typed but not
 *  applied. The saved configuration then looks finished, yet Publish waits. */
export const heldBack = (draft: Pick<Draft, 'configuration' | 'typed_rates' | 'json_pending'>): boolean =>
  !!draft.json_pending || typedRateDiagnostics(toRateTables(draft.configuration.rates), draft.typed_rates ?? {}).length > 0;
