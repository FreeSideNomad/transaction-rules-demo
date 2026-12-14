# Structured presentation 1 — readable revision view Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Account Type revision page (`#/studio/account-types/<rev>`) reads as prose and tables instead of JSON; the JSON moves under a collapsed "Advanced (JSON)" section.

**Architecture:** A pure `src/lib/recipe-summary.ts` turns a resolved opening (`AccountTypeDisplay['opening']`) into plain sentences; `src/components/studio/presentation-summary.tsx` renders the recipe, label tables, screens and engine configuration lists from `PublishedAccountType`. `account-type-revision.tsx` uses them.

**Tech Stack:** React 19, TypeScript, `bun test` for `src/lib`, Playwright (`bunx playwright test --project chromium`).

Spec: `docs/superpowers/specs/2026-12-14-structured-presentation-editor-design.md` (section "Revision page").

## Global Constraints

- Types come from `src/account-api.ts` / `src/api/schema.d.ts` (`AccountTypeDisplay`, `PublishedAccountType`); do not hand-write duplicate shapes.
- No engine (Rust) or OpenAPI changes.
- Copy is plain English, sentence case, no jargon beyond engine names shown in `code`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Run unit tests with `bun test src`, type-check with `bunx tsc --noEmit`, e2e with `bunx playwright test --project chromium <file>` (builds the app; takes ~2–3 min).

---

### Task 1: `recipe-summary.ts`

**Files:**
- Create: `src/lib/recipe-summary.ts`
- Test: `src/lib/recipe-summary.test.ts`

**Interfaces:**
- Produces:
  ```ts
  import type { AccountTypeDisplay } from '../account-api';
  export type Opening = AccountTypeDisplay['opening'];
  export type Source = Opening['properties'][string];
  export interface SummaryContext { currency: string; fieldLabel: (id: string) => string; transactionLabel: (name: string) => string }
  export interface RecipeSummary { offers: string; asks: string[]; sets: string[]; transaction?: string; then: string[]; sections: string[] }
  export function contextOf(display: AccountTypeDisplay): SummaryContext;
  export function describeField(field: Opening['fields'][number], currency: string): string;
  export function describeSource(source: Source, context: SummaryContext): string;
  export function describeRecipe(opening: Opening, context: SummaryContext): RecipeSummary;
  ```

Rules (from the spec):
- `describeField`: `Label (parts)` where parts in order: unit word (`currency` → the currency code, `percent` → `%`, `rate` → `rate`, `number` → omitted, `years`/`months`/`days` → the word), type word for `date` (`date`) and `choice` (`one of A, B` using option labels), `required`, range (`min`–`max` with an en dash when both, `at least min`, `at most max`), `default X`, `fixed at X`. No parts → just the label.
- `describeSource`: field → its label; fixed → the value; opened_on → `opening date`; percent → `<of> ÷ 100`; date_offset → `<from> + <years> years + <months> months + <days> days`, each offset only when present, offsets that are fields read `<label> years`, constants `30 years`.
- `describeRecipe`:
  - `offers`: `Offers: Forecast. Currency: USD (default).` — modes joined with ` and ` using `modeLabels` from `src/lib/presentation.ts`; currency `USD (fixed)` when `currency_fixed` else `<currency_default> (default)`; append ` Opening date defaults to today.` / `… to 2027-01-01.` when `opened_on_default` is set.
  - `asks`: `describeField` for each field in layout order (layout covers every field in a display).
  - `sets`: `name = <describeSource>` for properties then dates (object key order).
  - `transaction`: when `opening_transaction` exists: `<type> of <amount> (live only)`, type is `transactionLabel(name)` for a string, `the type chosen in <field label>` for a field source.
  - `then`: solve → `solves instalments from <from>` plus `, adjusting the final instalment` when `adjust_final`; advance → `runs day ends to <to>`.
  - `sections`: `Title (Label A, Label B)`; a group without title reads `Untitled (…)`.
- `contextOf(display)`: currency = `currency_fixed ?? currency_default`; fieldLabel from `display.opening.fields` (falls back to id); transactionLabel via `labelOf(display.transaction_types, name)`.

- [ ] **Step 1: Write the failing tests** — `src/lib/recipe-summary.test.ts` (import with `bun:test`, like `src/lib/revisions.test.ts`):

```ts
import { describe, expect, test } from 'bun:test';
import type { AccountTypeDisplay } from '../account-api';
import { describeField, describeRecipe, describeSource, type Opening, type SummaryContext } from './recipe-summary';

const mortgage: Opening = {
  modes: ['forecast'], currency_default: 'USD',
  fields: [
    { id: 'loan_amount', label: 'Loan amount', type: 'decimal', unit: 'currency', required: true, min: '1', help: 'x', modes: ['forecast'] },
    { id: 'term_years', label: 'Term', type: 'integer', unit: 'years', default: '30', min: '1', max: '40', modes: ['forecast'] },
  ],
  layout: [{ title: 'Loan', fields: ['loan_amount', 'term_years'] }],
  properties: { advance: { source: 'field', field: 'loan_amount' }, payment: { source: 'fixed', value: '0' } },
  dates: { end_date: { source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'field', field: 'term_years' } } },
  steps: [{ kind: 'solve', from: { source: 'opened_on' }, adjust_final: true }],
  calendars: { available: [], default: [] },
};
const context: SummaryContext = {
  currency: 'USD',
  fieldLabel: id => mortgage.fields.find(f => f.id === id)?.label ?? id,
  transactionLabel: name => ({ deposit: 'Deposit' } as Record<string, string>)[name] ?? name,
};

describe('recipe summary', () => {
  test('fields read with unit, required, range and default', () => {
    expect(describeField(mortgage.fields[0], 'USD')).toBe('Loan amount (USD, required, at least 1)');
    expect(describeField(mortgage.fields[1], 'USD')).toBe('Term (years, 1–40, default 30)');
    expect(describeField({ id: 'p', label: 'Margin', type: 'decimal', unit: 'percent', max: '5', fixed: '1', modes: [] }, 'USD'))
      .toBe('Margin (%, at most 5, fixed at 1)');
    expect(describeField({ id: 'c', label: 'Kind', type: 'choice', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], modes: [] }, 'USD'))
      .toBe('Kind (one of A, B)');
    expect(describeField({ id: 'd', label: 'Start', type: 'date', modes: [] }, 'USD')).toBe('Start (date)');
    expect(describeField({ id: 'n', label: 'Count', type: 'integer', unit: 'number', modes: [] }, 'USD')).toBe('Count');
  });

  test('sources read as expressions', () => {
    expect(describeSource({ source: 'opened_on' }, context)).toBe('opening date');
    expect(describeSource({ source: 'percent', of: { source: 'field', field: 'term_years' } }, context)).toBe('Term ÷ 100');
    expect(describeSource({ source: 'date_offset', from: { source: 'opened_on' }, years: { source: 'fixed', value: '2' },
      months: { source: 'field', field: 'term_years' } }, context)).toBe('opening date + 2 years + Term months');
  });

  test('the mortgage recipe reads as sentences', () => {
    expect(describeRecipe(mortgage, context)).toEqual({
      offers: 'Offers: Forecast. Currency: USD (default).',
      asks: ['Loan amount (USD, required, at least 1)', 'Term (years, 1–40, default 30)'],
      sets: ['advance = Loan amount', 'payment = 0', 'end_date = opening date + Term years'],
      transaction: undefined,
      then: ['solves instalments from opening date, adjusting the final instalment'],
      sections: ['Loan (Loan amount, Term)'],
    });
  });

  test('opening transaction, fixed currency, advance step and default date', () => {
    const savings: Opening = { ...mortgage, modes: ['live', 'forecast'], currency_fixed: 'EUR', opened_on_default: 'today',
      opening_transaction: { transaction_type: 'deposit', amount: { source: 'field', field: 'loan_amount' } },
      steps: [{ kind: 'advance', to: { source: 'fixed', value: '2027-02-01' } }], layout: [{ fields: ['loan_amount'] }] };
    const summary = describeRecipe(savings, context);
    expect(summary.offers).toBe('Offers: Live and Forecast. Currency: EUR (fixed). Opening date defaults to today.');
    expect(summary.transaction).toBe('Deposit of Loan amount (live only)');
    expect(summary.then).toEqual(['runs day ends to 2027-02-01']);
    expect(summary.sections).toEqual(['Untitled (Loan amount)']);
    const chosen = describeRecipe({ ...savings, opening_transaction: { transaction_type: { source: 'field', field: 'term_years' },
      amount: { source: 'field', field: 'loan_amount' } } }, context);
    expect(chosen.transaction).toBe('the type chosen in Term of Loan amount (live only)');
  });
});
```

- [ ] **Step 2: Run** `bun test src/lib/recipe-summary.test.ts` — expect FAIL (module not found).
- [ ] **Step 3: Implement** `src/lib/recipe-summary.ts` following the rules above (import `modeLabels`, `labelOf` from `./presentation`). If `DisplayField` lacks `modes` in a test literal TypeScript will complain — the tests above include it.
- [ ] **Step 4: Run** `bun test src/lib/recipe-summary.test.ts` and `bunx tsc --noEmit` — expect PASS.
- [ ] **Step 5: Commit** `git add src/lib/recipe-summary.* && git commit -m "Summarise an opening recipe as sentences"` (with the Co-Authored-By trailer).

### Task 2: readable revision page

**Files:**
- Create: `src/components/studio/presentation-summary.tsx`
- Modify: `src/components/studio/account-type-revision.tsx` (replace the two `<pre>` panels)
- Modify: `src/styles.css` (small additions only if needed, e.g. `.summary-list`, `details.advanced`)
- Create: `e2e/presentation-editor.spec.ts`

**Interfaces:**
- Consumes: `describeRecipe`, `contextOf` from `src/lib/recipe-summary.ts`; `PublishedAccountType` from `src/account-api.ts`; `panel()` helper from `e2e/fixtures.ts`.
- Produces: `export function PresentationSummary({ revision }: { revision: PublishedAccountType }): JSX.Element` (returns a fragment of `section.panel`s) and `export function ConfigurationSummary({ revision }: { revision: PublishedAccountType })`.

Page order after Facts and Rates: **Opening**, **Labels**, **Screens**, **Engine configuration**, **Advanced (JSON)**, History.

- **Opening** panel (`<h2>Opening</h2>`): paragraphs `offers`; `Asks for: a, b.`; `Sets: x; y.`; `Opening transaction: …` when present; `Then: …` when present (join with `; `); `Form sections: …` (join `; `). Every sentence ends with `.`.
- **Labels** panel (`<h2>Labels</h2>`): account type label + description as a sentence; then tables with `<caption>`: `Positions`, `Properties`, `Dates` (columns Engine name, Label, Description, Unit) built from `revision.descriptor.positions/properties/dates`, taking label/description/unit from `revision.presentation?.positions?.[name]` etc. (the authored document, so unlabelled names show `—`); `Transaction types` (Engine name, Label, Description, Accrual — `Yes`/`No` from authored `accrual`, `—` when absent). Engine names in `<code>`.
- **Screens** panel (`<h2>Screens</h2>`), from the resolved `revision.display`: `Overview: features Outstanding principal, Interest charged; summary Outstanding principal; chart Principal.` (position labels via `positionLabel`); an Actions table (Label, Kind, Placement, Target, Inputs) — Target is the transaction type label or property label or `—`, Inputs the input keys with their labels `to (Run through)`; `Ledger columns: …; shows External, Engine, Adjustment; accruals hidden.`; `Schedule columns: due_date, status, amount; instalments can be fixed.` (or `cannot be fixed`).
- Without `revision.presentation`: Opening, Labels and Screens collapse into one panel with `<p className="empty">No presentation document. Screens use engine names.</p>`.
- **Engine configuration** panel: four `<ul>` lists with `<h3>` Positions, Properties, Dates, Transaction types; each item `Label (engine_name)` using the display labels.
- **Advanced (JSON)**: `<details className="panel advanced"><summary>Advanced (JSON)</summary>` holding two `<h3>` + `<pre className="code-field">` blocks: Configuration and Presentation document (or "No presentation document.").

- [ ] **Step 1: Write the failing e2e test** `e2e/presentation-editor.spec.ts`:

```ts
import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('the mortgage revision reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fixed-rate mortgage · revision 1');
  const opening = panel(page, 'Opening');
  await expect(opening).toContainText('Asks for: Loan amount (USD, required, at least 1), Term (years, 1–40, default 30).');
  await expect(opening).toContainText('Sets: advance = Loan amount; payment = 0; end_date = opening date + Term years.');
  await expect(opening).toContainText('Then: solves instalments from opening date, adjusting the final instalment.');
  const positions = page.getByRole('table', { name: 'Positions' });
  await expect(positions.getByRole('row', { name: /principal Outstanding principal/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Actions' }).getByRole('row', { name: /Re-solve instalments/ })).toBeVisible();
  await expect(page.getByText('"presentation_version"')).toBeHidden();
  await page.getByText('Advanced (JSON)').click();
  await expect(page.getByText('"presentation_version": 1')).toBeVisible();
});
```

- [ ] **Step 2: Run** `bunx playwright test --project chromium e2e/presentation-editor.spec.ts` — expect FAIL (no Opening panel).
- [ ] **Step 3: Implement** `presentation-summary.tsx` and wire it into `account-type-revision.tsx` per the bullets above. Keep `account-type-revision.tsx` small: it renders `<PresentationSummary revision={revision} />`, `<ConfigurationSummary revision={revision} />` and the `<details>`.
- [ ] **Step 4: Run** `bunx tsc --noEmit`, `bun test src`, then `bunx playwright test --project chromium e2e/presentation-editor.spec.ts e2e/studio.spec.ts` — all PASS. If an existing e2e looked for the JSON `<pre>`, update it to open Advanced first.
- [ ] **Step 5: Commit** `git add -A src e2e && git commit -m "Show Account Type revisions as readable summaries"` (with trailer).
