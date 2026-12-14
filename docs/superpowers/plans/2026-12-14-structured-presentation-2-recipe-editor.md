# Structured presentation 2 — opening recipe editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Account Type editor edits the presentation document's `opening` recipe with structured controls, a live preview of the real opening form, diagnostics beside the controls, an "Advanced (JSON)" tab that stays in sync, and a publish note generated from the changes.

**Architecture:** The editor holds the presentation document as a JS object. Pure update functions in `src/lib/presentation-edit.ts` change it; `src/lib/presentation-note.ts` describes the change; `src/lib/presentation-diagnostics.ts` places engine diagnostics. `presentation-editor.tsx` owns tabs, JSON sync, a debounced `describeType` (`use-describe.ts`) for names, diagnostics and the preview (`OpeningForm` with a new `preview` prop). `recipe-editor.tsx` and its parts render the opening controls.

**Tech Stack:** React 19, TypeScript, radix `Tabs` (`import { Tabs } from 'radix-ui'`), `bun test`, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-structured-presentation-editor-design.md` (sections Decisions, Units, Editor, Error handling).

## Global Constraints

- The presentation model is the Rust `engine/src/presentation/model.rs`; the TS types are `components['schemas'][…]` in `src/api/schema.d.ts` (`AccountTypePresentation`, `PresentationOpening`, `PresentationField`, `PresentationSource`, `OpeningStep`, `OpeningTransaction`, `FieldGroup`, `AccountTypeDescriptor`, `AccountTypeDisplay`). Never write `null`; never write `""` for an optional string.
- Structured edits spread the objects they change so unknown members survive.
- Diagnostics from `describeType`/`publishType` have paths prefixed `/presentation`; strip it before matching controls.
- Accessible names: "<What> for field <id>", "Source for property <name>", "Source for date <name>", etc., exactly as given in each task.
- No engine or OpenAPI changes. The configuration stays a JSON textarea.
- The existing `e2e/studio.spec.ts` must keep passing: the JSON tab's textarea keeps the label "Presentation document JSON", and filling it must update the document that publishes.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: `bun test src`, `bunx tsc --noEmit`, `bunx playwright test --project chromium <files>`.

---

### Task 1: document helpers and opening edits (`presentation-doc.ts`, `presentation-edit.ts`)

**Files:**
- Create: `src/lib/presentation-doc.ts`, `src/lib/presentation-edit.ts`
- Test: `src/lib/presentation-doc.test.ts`, `src/lib/presentation-edit.test.ts`

**Interfaces — Produces:**
```ts
// presentation-doc.ts
import type { components } from '../api/schema';
type S = components['schemas'];
export type Presentation = S['AccountTypePresentation'];
export type Opening = S['PresentationOpening'];
export type Field = S['PresentationField'];
export type Source = S['PresentationSource'];
export type Step = S['OpeningStep'];
export type Group = S['FieldGroup'];
export type Label = S['Label'];
export type TransactionLabel = S['TransactionLabel'];
export type Action = S['PresentationAction'];
export interface EngineNames {
  name: string; positions: string[]; properties: string[]; dates: string[];
  transactionTypes: string[]; externalTypes: string[]; calendars: string[];
  modes: S['AccountMode'][]; instalments: boolean;
}
export function engineNamesOf(descriptor: S['AccountTypeDescriptor'], display: S['AccountTypeDisplay']): EngineNames;
export function jsonPointer(...parts: (string | number)[]): string; // '' for none; escapes ~ as ~0 and / as ~1
export function prune(document: Presentation): Presentation;
export function same(a: unknown, b: unknown): boolean; // deep equality, key order ignored
export const emptyDocument: Presentation; // { presentation_version: 1 }

// presentation-edit.ts — every function returns a new pruned document
export function updateOpening(doc: Presentation, patch: Partial<Opening>): Presentation; // undefined values delete keys
export function addField(doc: Presentation, field: Field): Presentation;   // appends; also appends id to the last layout group if any layout exists
export function removeField(doc: Presentation, index: number): Presentation; // drops it from layout groups too
export function moveField(doc: Presentation, index: number, delta: -1 | 1): Presentation;
export function updateField(doc: Presentation, index: number, patch: Partial<Field>): Presentation; // id change rewrites references
export function newFieldId(doc: Presentation): string; // 'field_1', 'field_2', … first unused
export function setSource(doc: Presentation, kind: 'properties' | 'dates', name: string, source: Source | undefined): Presentation;
export function addGroup(doc: Presentation): Presentation; // appends { title: 'Section N', fields: [] }
export function removeGroup(doc: Presentation, index: number): Presentation;
export function moveGroup(doc: Presentation, index: number, delta: -1 | 1): Presentation;
export function updateGroup(doc: Presentation, index: number, patch: Partial<Group>): Presentation;
export function setOpeningTransaction(doc: Presentation, transaction: S['OpeningTransaction'] | undefined): Presentation;
export function setSteps(doc: Presentation, steps: Step[]): Presentation;
```

`prune` rules: remove keys whose value is `undefined` or `''` at any depth (but never inside `values`/`value` of a source: a `fixed` source keeps `value: ''` — instead the UI never produces it); delete `account_type`, entries of `positions`/`properties`/`dates`/`transaction_types` that are `{}`; delete those maps, `opening.properties`, `opening.dates` when empty; delete `opening.fields`, `opening.layout`, `opening.steps` when `[]`; delete `opening.currency` when `{}`; delete `overview`, `ledger`, `schedule` when `{}`. Keep `opening: {}` and `opening.calendars` as they are. `presentation_version` is kept.

Id rename rewrite: `updateField` with a new `id` replaces the old id in every `layout[].fields`, in every source at any depth under `opening.properties`, `opening.dates`, `opening.opening_transaction` (both `transaction_type` when it is a source, and `amount`) and `opening.steps` (`from`/`to`).

- [ ] **Step 1: Write the failing tests.** `src/lib/presentation-doc.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { engineNamesOf, jsonPointer, prune, same } from './presentation-doc';

describe('presentation document helpers', () => {
  test('jsonPointer escapes ~ and /', () => {
    expect(jsonPointer('opening', 'fields', 2, 'min')).toBe('/opening/fields/2/min');
    expect(jsonPointer('positions', 'a/b~c')).toBe('/positions/a~1b~0c');
    expect(jsonPointer()).toBe('');
  });
  test('prune drops empty values and keeps meaningful ones', () => {
    expect(prune({
      presentation_version: 1, account_type: { label: '' }, positions: { p: {}, q: { label: 'Q' } }, properties: {},
      opening: { currency: {}, fields: [], layout: [], steps: [], properties: {}, dates: {}, opened_on_default: '' },
      overview: {}, schedule: { fixable: false },
    })).toEqual({ presentation_version: 1, positions: { q: { label: 'Q' } }, opening: {}, schedule: { fixable: false } });
  });
  test('same ignores key order', () => {
    expect(same({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 })).toBe(true);
    expect(same({ a: 1 }, { a: 2 })).toBe(false);
  });
  test('engineNamesOf lists external types from the display', () => {
    const names = engineNamesOf(
      { name: 'm', positions: ['p'], properties: ['x'], dates: ['d'], modes: ['live'], transactionTypes: ['deposit', 'interest'],
        calendars: ['uk'], capabilities: { backValuationDays: 0, instalments: false } },
      { transaction_types: [{ name: 'deposit', label: 'Deposit', accrual: false, external: true },
        { name: 'interest', label: 'Interest', accrual: true, external: false }] } as never);
    expect(names).toEqual({ name: 'm', positions: ['p'], properties: ['x'], dates: ['d'], transactionTypes: ['deposit', 'interest'],
      externalTypes: ['deposit'], calendars: ['uk'], modes: ['live'], instalments: false });
  });
});
```

`src/lib/presentation-edit.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import type { Presentation } from './presentation-doc';
import { addField, addGroup, moveField, newFieldId, removeField, removeGroup, setSource, setSteps, updateField, updateGroup, updateOpening } from './presentation-edit';

const mortgage = (): Presentation => ({
  presentation_version: 1,
  account_type: { label: 'Fixed-rate mortgage' },
  opening: {
    modes: ['forecast'], currency: { default: 'USD' },
    fields: [
      { id: 'loan_amount', label: 'Loan amount', type: 'decimal', unit: 'currency', required: true, min: '1' },
      { id: 'term_years', label: 'Term', type: 'integer', unit: 'years', default: '30' },
    ],
    layout: [{ title: 'Loan', fields: ['loan_amount', 'term_years'] }],
    properties: { advance: { source: 'field', field: 'loan_amount' } },
    dates: { end_date: { source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term_years' } } },
    opening_transaction: { transaction_type: 'advance', amount: { source: 'field', field: 'loan_amount' } },
    steps: [{ kind: 'solve', from: { source: 'opened_on' }, adjust_final: true }],
  },
  overview: { summary_position: 'principal' },
});

describe('opening edits', () => {
  test('renaming a field id rewrites layout and every source', () => {
    const next = updateField(mortgage(), 1, { id: 'term' });
    expect(next.opening!.fields![1].id).toBe('term');
    expect(next.opening!.layout![0].fields).toEqual(['loan_amount', 'term']);
    expect(next.opening!.dates!.end_date).toEqual({ source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term' } });
    const amount = updateField(mortgage(), 0, { id: 'principal_amount' });
    expect(amount.opening!.properties!.advance).toEqual({ source: 'field', field: 'principal_amount' });
    expect(amount.opening!.opening_transaction!.amount).toEqual({ source: 'field', field: 'principal_amount' });
  });
  test('a patch with undefined deletes the key; the original is untouched', () => {
    const before = mortgage();
    const next = updateField(before, 0, { min: undefined, help: '' });
    expect('min' in next.opening!.fields![0]).toBe(false);
    expect('help' in next.opening!.fields![0]).toBe(false);
    expect(before.opening!.fields![0].min).toBe('1');
    expect(next.overview).toEqual({ summary_position: 'principal' });
  });
  test('adding, moving and removing fields keeps the layout in step', () => {
    const id = newFieldId(mortgage());
    expect(id).toBe('field_1');
    let next = addField(mortgage(), { id, label: 'Extra months', type: 'integer' });
    expect(next.opening!.fields!.map(f => f.id)).toEqual(['loan_amount', 'term_years', 'field_1']);
    expect(next.opening!.layout![0].fields).toEqual(['loan_amount', 'term_years', 'field_1']);
    next = moveField(next, 2, -1);
    expect(next.opening!.fields!.map(f => f.id)).toEqual(['loan_amount', 'field_1', 'term_years']);
    next = removeField(next, 1);
    expect(next.opening!.fields!.map(f => f.id)).toEqual(['loan_amount', 'term_years']);
    expect(next.opening!.layout![0].fields).toEqual(['loan_amount', 'term_years']);
    expect(moveField(next, 0, -1)).toEqual(next);
  });
  test('removing a field keeps sources that named it, for validation to report', () => {
    const next = removeField(mortgage(), 1);
    expect(next.opening!.dates!.end_date).toEqual(mortgage().opening!.dates!.end_date);
  });
  test('sources, groups, steps and opening settings', () => {
    let next = setSource(mortgage(), 'properties', 'payment', { source: 'fixed', value: '0' });
    expect(next.opening!.properties!.payment).toEqual({ source: 'fixed', value: '0' });
    next = setSource(next, 'properties', 'advance', undefined);
    next = setSource(next, 'properties', 'payment', undefined);
    expect(next.opening!.properties).toBeUndefined();
    next = addGroup(next);
    expect(next.opening!.layout![1]).toEqual({ title: 'Section 2', fields: [] });
    next = updateGroup(next, 1, { title: 'Extras', fields: ['term_years'] });
    expect(next.opening!.layout![1]).toEqual({ title: 'Extras', fields: ['term_years'] });
    next = removeGroup(next, 1);
    expect(next.opening!.layout!.length).toBe(1);
    next = setSteps(next, []);
    expect(next.opening!.steps).toBeUndefined();
    next = updateOpening(next, { currency: { default: 'EUR', fixed: 'EUR' }, opened_on_default: 'today', modes: undefined });
    expect(next.opening!.currency).toEqual({ default: 'EUR', fixed: 'EUR' });
    expect(next.opening!.opened_on_default).toBe('today');
    expect('modes' in next.opening!).toBe(false);
  });
});
```

- [ ] **Step 2: Run** `bun test src/lib/presentation-doc.test.ts src/lib/presentation-edit.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** both modules. `updateOpening` on a document with no `opening` starts from `{}`. Use `structuredClone` only where needed; prefer spreads.
- [ ] **Step 4: Run** the two test files and `bunx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** "Edit presentation documents with pure functions".

### Task 2: note and diagnostics (`presentation-note.ts`, `presentation-diagnostics.ts`)

**Files:**
- Create: `src/lib/presentation-note.ts`, `src/lib/presentation-diagnostics.ts`
- Test: `src/lib/presentation-note.test.ts`, `src/lib/presentation-diagnostics.test.ts`

**Interfaces:**
- Consumes: `Presentation`, `same` from `presentation-doc.ts`; `Diagnostic` from `src/account-api.ts`; `NOTE_LIMIT` from `src/lib/calendar-bindings.ts`.
- Produces:
```ts
export function presentationNote(before: Presentation | undefined, after: Presentation | undefined): string;
export function joinNotes(parts: string[]): string; // non-empty parts joined by '; ', cut to NOTE_LIMIT with a trailing '…' when longer
export function presentationDiagnostics(diagnostics: Diagnostic[]): Diagnostic[]; // keeps only paths equal to or under '/presentation', prefix stripped ('/presentation' alone becomes '')
export function locate(pointer: string, document: Presentation | undefined): string;
export function diagnosticsAt(diagnostics: Diagnostic[], pointer: string, deep?: boolean): Diagnostic[]; // exact, or also under pointer + '/' when deep
```

Note rules. Sections in order `Opening`, `Labels`, `Actions`, `Screens`; each section is `Name: phrase, phrase`; sections joined by `; `. Document added: `Added presentation document`; removed: `Removed presentation document`.
- Opening phrases, in this order: fields matched by id — `added field <label>`, `removed field <label>`, `renamed field <old label> to <new label>` (label changed), `changed field <label>` (anything else changed, including an id change detected as: an after-field whose id is not in before at the same index as a before-field whose id is not in after); `changed modes`; `changed currency`; `changed opening date default`; `changed form sections` (layout); per key of properties then dates added/removed/changed: `changed <engine name>`; `changed opening transaction`; `changed steps`; `changed default calendars`.
- Labels: engine names whose label entry changed, in order account type (`account type`), positions, properties, dates, transaction types: `Labels: account type, principal`.
- Actions: by id — `added <label or id>`, `removed <label or id>`, `changed <label or id>`; a pure reorder is `reordered`.
- Screens: `overview`, `ledger`, `schedule` when changed: `Screens: overview, ledger`.

`locate` examples: `/opening/fields/1/max` → `Opening › field Term › max`; `/opening/dates/end_date/months/field` → `Opening › date end_date › months › field`; `/opening/properties/advance` → `Opening › property advance`; `/opening/layout/0/fields/2` → `Opening › section Loan › fields › 2`; `/actions/1/label` → `Actions › Re-solve instalments › label` (label, else id); `/positions/principal` → `Labels › position principal`; anything else → segments joined by ` › ` with the first segment capitalised; `''` → `Presentation document`.

- [ ] **Step 1: Write the failing tests.** `src/lib/presentation-note.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import type { Presentation } from './presentation-doc';
import { joinNotes, presentationNote } from './presentation-note';

const base: Presentation = {
  presentation_version: 1,
  positions: { principal: { label: 'Outstanding principal' } },
  opening: {
    fields: [{ id: 'loan_amount', label: 'Loan amount', type: 'decimal' }, { id: 'term_years', label: 'Term', type: 'integer' }],
    layout: [{ title: 'Loan', fields: ['loan_amount', 'term_years'] }],
    dates: { end_date: { source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term_years' } } },
  },
  actions: [{ id: 'solve', kind: 'solve', label: 'Re-solve' }],
};

describe('presentation note', () => {
  test('describes opening changes', () => {
    const after = structuredClone(base);
    after.opening!.fields![0].label = 'Mortgage amount';
    after.opening!.fields!.push({ id: 'extra', label: 'Extra months', type: 'integer' });
    after.opening!.layout![0].fields.push('extra');
    after.opening!.dates!.end_date = { source: 'date_offset', from: { source: 'opened_on' },
      years: { source: 'field', field: 'term_years' }, months: { source: 'field', field: 'extra' } };
    expect(presentationNote(base, after)).toBe(
      'Opening: renamed field Loan amount to Mortgage amount, added field Extra months, changed form sections, changed end_date');
  });
  test('labels, actions and screens', () => {
    const after = structuredClone(base);
    after.positions!.principal.label = 'Principal';
    after.actions![0].label = 'Solve again';
    after.overview = { summary_position: 'principal' };
    expect(presentationNote(base, after)).toBe('Labels: principal; Actions: changed Solve again; Screens: overview');
  });
  test('no change, added and removed documents', () => {
    expect(presentationNote(base, structuredClone(base))).toBe('');
    expect(presentationNote(undefined, base)).toBe('Added presentation document');
    expect(presentationNote(base, undefined)).toBe('Removed presentation document');
  });
  test('joinNotes skips blanks and cuts to 200 characters', () => {
    expect(joinNotes(['Calendars: uk revision 2', '', 'Opening: changed steps'])).toBe('Calendars: uk revision 2; Opening: changed steps');
    const long = joinNotes(['x'.repeat(300)]);
    expect(long.length).toBe(200);
    expect(long.endsWith('…')).toBe(true);
  });
});
```

`src/lib/presentation-diagnostics.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { diagnosticsAt, locate, presentationDiagnostics } from './presentation-diagnostics';

const doc = { presentation_version: 1 as const,
  opening: { fields: [{ id: 'a', label: 'Amount', type: 'decimal' as const }, { id: 't', label: 'Term', type: 'integer' as const }],
    layout: [{ title: 'Loan', fields: ['a'] }] },
  actions: [{ id: 'solve', kind: 'solve' as const, label: 'Re-solve instalments' }, { id: 'x', kind: 'forecast' as const }] };

describe('presentation diagnostics', () => {
  test('keeps presentation paths and strips the prefix', () => {
    expect(presentationDiagnostics([
      { path: '/presentation/opening/fields/1/max', code: 'invalid_value', message: 'm' },
      { path: '/configuration/name', code: 'x', message: 'n' },
      { path: '/presentation', code: 'y', message: 'o' },
    ])).toEqual([
      { path: '/opening/fields/1/max', code: 'invalid_value', message: 'm' },
      { path: '', code: 'y', message: 'o' },
    ]);
  });
  test('locate reads pointers', () => {
    expect(locate('/opening/fields/1/max', doc)).toBe('Opening › field Term › max');
    expect(locate('/opening/dates/end_date/months/field', doc)).toBe('Opening › date end_date › months › field');
    expect(locate('/opening/properties/advance', doc)).toBe('Opening › property advance');
    expect(locate('/opening/layout/0/fields/2', doc)).toBe('Opening › section Loan › fields › 2');
    expect(locate('/actions/0/label', doc)).toBe('Actions › Re-solve instalments › label');
    expect(locate('/actions/1', doc)).toBe('Actions › x');
    expect(locate('/positions/principal', doc)).toBe('Labels › position principal');
    expect(locate('/schedule/columns/0', doc)).toBe('Schedule › columns › 0');
    expect(locate('', doc)).toBe('Presentation document');
  });
  test('diagnosticsAt matches exactly or deep', () => {
    const list = [{ path: '/opening/dates/end_date', code: 'a', message: 'A' }, { path: '/opening/dates/end_date/years/field', code: 'b', message: 'B' }];
    expect(diagnosticsAt(list, '/opening/dates/end_date').map(d => d.code)).toEqual(['a']);
    expect(diagnosticsAt(list, '/opening/dates/end_date', true).map(d => d.code)).toEqual(['a', 'b']);
  });
});
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** the four lib test files and `bunx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** "Describe presentation changes and place diagnostics".

### Task 3: editor shell — tabs, JSON sync, describe, diagnostics, preview, note

**Files:**
- Create: `src/components/studio/presentation-editor.tsx`, `src/components/studio/diagnostics-context.tsx`, `src/components/studio/use-describe.ts`, `src/components/studio/recipe-editor.tsx` (a stub in this task: renders `<p className="hint">Opening editor</p>`; Task 4 fills it)
- Modify: `src/components/studio/account-type-editor.tsx`, `src/components/opening-form.tsx` (add `preview` prop), `src/styles.css` (tabs, preview column)

**Interfaces:**
- Consumes: Tasks 1–2; `AccountApi.describeType`, `describePublishFailure`, `withBoundCalendars`, `calendarNote`, `OpeningForm`.
- Produces:
```ts
// diagnostics-context.tsx
export const DiagnosticsProvider: React.FC<{ diagnostics: Diagnostic[]; children: React.ReactNode }>;
export function useDiagnostics(pointer: string, deep?: boolean): { id: string; messages: string[]; props: { 'aria-invalid'?: true; 'aria-describedby'?: string } };
export function DiagnosticText({ pointer, deep }: { pointer: string; deep?: boolean }): JSX.Element | null; // <small className="field-error" id=…> messages joined by ' '
// use-describe.ts
export function useDescribe(api: AccountApi, configuration: Record<string, unknown> | undefined, presentation: Presentation | undefined, delay?: number):
  { display?: AccountTypeDisplay; names?: EngineNames; diagnostics: Diagnostic[]; pending: boolean; failure?: string; current: boolean };
// presentation-editor.tsx
export function PresentationEditor(props: {
  document: Presentation | undefined; onChange: (next: Presentation | undefined) => void;
  jsonError: string; onJsonError: (message: string) => void;
  configuration: Record<string, unknown> | undefined; api: AccountApi; publishDiagnostics: Diagnostic[]; busy: boolean;
}): JSX.Element;
// recipe-editor.tsx (stub now, filled by Task 4)
export function RecipeEditor(props: { document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined; onChange: (next: Presentation) => void; disabled: boolean }): JSX.Element;
```

Behaviour:
- `AccountTypeEditor` replaces the `presentation` string state with `document: Presentation | undefined` (loaded from `found.presentation ?? undefined`) and keeps `baseDocument` for the note. It computes the configuration object for describing: parse the configuration text (ignore failures → `undefined`), add `withBoundCalendars` bodies when bindings exist (same as Validate does today). Publishing sends `presentation: prune(document)` when a document exists. A JSON parse error (`jsonError` non-empty) blocks Validate and Publish with the message shown as an error notice.
- Note: `noteEdited ? noteText : joinNotes([calendarNote(...), presentationNote(baseDocument, document && prune(document))])`.
- Publish failure diagnostics: those under `/presentation` go to `PresentationEditor` (`publishDiagnostics`) and show inline; others stay in `PublishErrors` as today.
- `PresentationEditor` without a document: `<p className="empty">No presentation document. Screens use engine names.</p>` and a button "Add presentation document" → `onChange(emptyDocument)`.
- With a document: radix `Tabs.Root` (default "opening") with `Tabs.List` triggers **Opening**, **Labels** (Task 4 of slice 3 fills it; for now its content is `<p className="hint">Labels are edited in Advanced (JSON) for now.</p>`), **Advanced (JSON)**. Above the tabs: a "Problems" list (`role="alert"`, class `notice error`) of all presentation diagnostics (describe diagnostics while editing, publish diagnostics after a failed publish — publish ones replace describe ones until the next edit), each item `<strong>{locate(path, document)}</strong> {message}`.
- Advanced tab: `<textarea aria-label="Presentation document JSON">`. Its text state is `pretty(document)` whenever the document changes from outside the textarea; typing sets the text, then `JSON.parse`: a non-array object → `onChange(parsed)` and `onJsonError('')`; otherwise `onJsonError('Presentation document is not valid JSON: …')` and the document stays. A "Remove presentation document" button → `onChange(undefined)`.
- When `jsonError` is set, the Opening and Labels tab contents show `<p className="notice error">Fix the JSON in Advanced (JSON) to edit here.</p>` instead of the controls.
- Opening tab: two columns (`.recipe-layout`: editor left, preview right, stacked under 1100px). Preview: `<section aria-label="Opening form preview">` with heading "Preview"; renders `<OpeningForm display={display} busy={false} errors={{}} onEdit={() => {}} onSubmit={() => {}} nameless preview />` when a display exists; when `!current` it adds class `stale` (opacity .55) and the hint "Fix the problems to update the preview."; `failure` shows "The preview could not be updated." The `key` of the OpeningForm is `JSON.stringify(display.opening)` so it re-mounts on change.
- `useDescribe`: debounce `delay` (default 400 ms) after the inputs change (compare with `same`); call `api.describeType(configuration, presentation && prune(presentation))`. Success → store display, names (`engineNamesOf(descriptor, display)`), diagnostics `[]`, `current: true`. Failure → `describePublishFailure(failure)`; diagnostics = `presentationDiagnostics(failure.diagnostics)`; `current: false`; if the presentation was sent, call `api.describeType(configuration)` alone and on success update `names` only. Network/other failure → `failure` message. Ignore results of superseded requests. Skip when `configuration` is undefined.
- `OpeningForm` `preview?: boolean`: when true the submit button is `disabled` and labelled "Preview only" (ignore `submitLabel`), and `onSubmit` is not called.
- CSS: `.tabs-list` (flex, gap, bottom border), `[role=tab][data-state=active]` underline, `.recipe-layout` grid `minmax(0,1.4fr) minmax(320px,1fr)`, `.stale { opacity: .55 }`.

- [ ] **Step 1: Write the failing e2e test** — append to `e2e/presentation-editor.spec.ts`:

```ts
test('the presentation editor keeps JSON and the preview in step', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Loan amount')).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Preview only' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByLabel('Presentation document JSON');
  const document = JSON.parse(await json.inputValue());
  document.opening.fields[0].label = 'Mortgage amount';
  await json.fill(JSON.stringify(document, null, 2));
  await page.getByRole('tab', { name: 'Opening' }).click();
  await expect(preview.getByLabel('Mortgage amount')).toBeVisible();
  await expect(page.getByLabel('Note')).toHaveValue('Opening: renamed field Loan amount to Mortgage amount');
  await page.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await json.fill('{ nope');
  await expect(page.getByText('Presentation document is not valid JSON')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
});
```

- [ ] **Step 2: Run** `bunx playwright test --project chromium e2e/presentation-editor.spec.ts` — the new test FAILS.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `bunx tsc --noEmit`, `bun test src`, `bunx playwright test --project chromium e2e/presentation-editor.spec.ts e2e/studio.spec.ts e2e/presentation.spec.ts` — PASS.
- [ ] **Step 5: Commit** "Edit the presentation document in tabs with a live preview".

### Task 4: opening recipe controls

**Files:**
- Modify: `src/components/studio/recipe-editor.tsx` (replace the stub)
- Create: `src/components/studio/field-table.tsx`, `src/components/studio/layout-editor.tsx`, `src/components/studio/source-picker.tsx`, `src/components/studio/steps-editor.tsx`
- Modify: `src/styles.css` (compact table inputs)

**Interfaces:**
- Consumes: `RecipeEditor` props from Task 3; edit functions from Task 1; `DiagnosticText`, `useDiagnostics` from Task 3; `EngineNames`.
- Produces: `export function SourcePicker(props: { value: Source | undefined; onChange: (next: Source | undefined) => void; want: 'decimal' | 'date'; fields: Field[]; pointer: string; label: string; disabled?: boolean; allowUnset?: boolean }): JSX.Element`.

Sections of `RecipeEditor`, each a `<fieldset>` with a `<legend>`:

1. **General** — Modes: a checkbox per `names.modes` labelled `Live`/`Forecast` (`modeLabels`); all checked and no `modes` key means "every mode": unchecking writes the explicit list; checking all again deletes the key. Default currency: `<select aria-label="Default currency">` over `accountCurrencies` (from `src/lib/account-money.ts`) plus an empty "Engine default" option. Fixed currency: `<select aria-label="Fixed currency">` with "Not fixed". Opening date default: `<select aria-label="Opening date default">` options None / Today / A date; "A date" shows `<input type="date" aria-label="Opening date default date">`. Default calendars (only when `names.calendars.length`): a checkbox per calendar labelled with `displayModelName(name)`. Diagnostics: `/opening/modes` (deep), `/opening/currency` (deep), `/opening/opened_on_default`, `/opening/calendars` (deep).
2. **Fields** (`field-table.tsx`) — a `<table aria-label="Fields">` with one row per field. Cells and accessible names (`<id>` is the field's current id): `Id for field <id>` (text input; commits on blur so typing does not rewrite references on every key), `Label for field <id>`, `Type for field <id>` (decimal, integer, date, choice), `Unit for field <id>` (none, currency, rate, percent, number, years, months, days), `Required for field <id>` (checkbox), `Default for field <id>`, `Fixed for field <id>`, `Min for field <id>`, `Max for field <id>`, `Help for field <id>`, buttons `Move field <id> up`, `Move field <id> down`, `Remove field <id>`. For choice fields a second row lists options with `Option value <n> for field <id>`, `Option label <n> for field <id>`, `Remove option <n> for field <id>` and a button `Add option for field <id>` (n is 1-based). Below the table a button "Add field" appends `{ id: newFieldId(doc), label: 'New field', type: 'decimal' }`. Each row shows `<DiagnosticText pointer={'/opening/fields/' + i} deep />` in a full-width row under it, and each input gets `useDiagnostics('/opening/fields/<i>/<key>')` props.
3. **Form sections** (`layout-editor.tsx`) — per group: `Title for section <n>` input, an ordered list of its fields (field label) with `Move <label> up in section <n>`, `Move <label> down in section <n>`, `Remove <label> from section <n>`; an `Add field to section <n>` select listing fields in no group; buttons `Move section <n> up/down`, `Remove section <n>`; "Add section". When there is no `layout`, show the hint "Without sections the form shows every field in order." Diagnostics `/opening/layout/<n>` deep.
4. **Engine properties** — one row per `names.properties`: name in `<code>` (and the property label from `display.properties` if different), `<SourcePicker want="decimal" label={'Source for property ' + name} pointer={'/opening/properties/' + name} allowUnset />`.
5. **Engine dates** — same per `names.dates` with `want="date"` and `Source for date <name>`.
6. **Opening transaction** — `<select aria-label="Opening transaction">`: None, one option per `names.externalTypes` (label from `display.transaction_types`), and "Chosen by a choice field" when a choice field exists (then `<select aria-label="Opening transaction field">` over choice fields). When set, `<SourcePicker want="decimal" label="Amount of the opening transaction" pointer="/opening/opening_transaction/amount" />`. Choosing None calls `setOpeningTransaction(doc, undefined)`; choosing a type when none was set starts with the amount `{ source: 'fixed', value: '0' }`. Diagnostics `/opening/opening_transaction` deep.
7. **Steps** (`steps-editor.tsx`) — per step: `Kind for step <n>` select (Solve instalments / Run day ends), for solve `<SourcePicker want="date" label={'From for step ' + n} pointer={'/opening/steps/' + (n-1) + '/from'} />` and checkbox `Adjust final instalment for step <n>`; for advance `To for step <n>`; `Remove step <n>`; buttons "Add solve step" (`{kind:'solve', from:{source:'opened_on'}, adjust_final:true}`) and "Add advance step" (`{kind:'advance', to:{source:'opened_on'}}`). Diagnostics `/opening/steps/<n-1>` deep.

`SourcePicker` (one component, `<div role="group" aria-label={label}>`):
- A kind `<select aria-label={label}>`: for decimal — Not set (only when `allowUnset`), Field, Fixed value, Percent of field; for date — Not set, Field, Fixed date, Opening date, Opening date plus offset.
- Field kind: `<select aria-label={label + ' field'}>` over fields whose type fits (`decimal`/`integer` for decimal, `date` for date); empty choice "Choose a field" (writes nothing until chosen; until then the source is `{source:'field', field:''}` is NOT written — keep local state).
- Fixed: `<input aria-label={label + ' value'}>` (decimal text) or `type="date"`.
- Percent: field select as above → `{source:'percent', of:{source:'field', field}}`.
- Offset: `From` select (`label + ' from'`: Opening date, or a date field) and for each of years, months, days a select `label + ' years'` (None / Constant / a field over decimal and integer fields) plus, for Constant, an input `label + ' years constant'`. Writes `{source:'date_offset', from, years?, months?, days?}`.
- A source the picker cannot show (a nested shape other than those above, e.g. `from` is itself a date_offset, or an offset is a percent) renders `describeSource` text (from `src/lib/recipe-summary.ts`, with a context built from the fields) and the hint "Edit in Advanced (JSON)", and only offers changing the kind.
- `<DiagnosticText pointer={pointer} deep />` under it.

- [ ] **Step 1: Write the failing e2e test** — append to `e2e/presentation-editor.spec.ts` (this is the slice acceptance test):

```ts
test('the mortgage recipe is edited without JSON and opens an account with the new form', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByLabel('Label for field loan_amount').fill('Mortgage amount');
  await page.getByRole('button', { name: 'Add field' }).click();
  await page.getByLabel('Id for field field_1').fill('extra_months');
  await page.getByLabel('Id for field field_1').blur();
  await page.getByLabel('Label for field extra_months').fill('Extra months');
  await page.getByLabel('Type for field extra_months').selectOption('integer');
  await page.getByLabel('Unit for field extra_months').selectOption('months');
  await page.getByLabel('Default for field extra_months').fill('0');
  // Nothing uses the new field yet: the engine says so beside it.
  await expect(page.getByRole('table', { name: 'Fields' })).toContainText('No value of the opening uses the field extra_months.');
  await page.getByLabel('Source for date end_date months', { exact: true }).selectOption({ label: 'Extra months' });
  await expect(page.getByRole('table', { name: 'Fields' })).not.toContainText('No value of the opening uses the field');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Mortgage amount')).toBeVisible();
  await expect(preview.getByLabel('Extra months')).toBeVisible();
  await expect(page.getByLabel('Note')).toHaveValue(
    'Opening: renamed field Loan amount to Mortgage amount, added field Extra months, changed form sections, changed end_date');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fixed-rate mortgage · revision 2');
  await expect(page.getByText('Asks for: Mortgage amount (USD, required, at least 1), Term (years, 1–40, default 30), Extra months (months, default 0).')).toBeVisible();

  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account name').fill('Extended mortgage');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Mortgage amount').fill('200000');
  await page.getByLabel('Extra months').fill('6');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await page.getByRole('button', { name: 'Open account' }).click();
  await expect(page.getByText('Fixed-rate mortgage · revision 2')).toBeVisible();
});
```

(If the mortgage's opening page labels differ — check `e2e/presentation.spec.ts` for how a mortgage is opened — adapt the account-opening steps to match, keeping the assertions on the new labels.)

- [ ] **Step 2: Run** it — FAIL.
- [ ] **Step 3: Implement** the components.
- [ ] **Step 4: Run** `bunx tsc --noEmit`, `bun test src`, `bunx playwright test --project chromium e2e/presentation-editor.spec.ts e2e/studio.spec.ts e2e/presentation.spec.ts` — PASS.
- [ ] **Step 5: Commit** "Edit the opening recipe with structured controls".
