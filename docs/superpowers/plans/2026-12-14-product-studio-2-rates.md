# Product Studio slice 2: Rate revisions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit an Account Type's rate tables in a structured grid and publish the result as a new Account Type revision with the note "Rates: <changed tables>".

**Architecture:** Rates stay inside the Account Type configuration (`rates: [{name, tiers: {"YYYY-MM-DD": [{from, to, rate}]}}]`, decimal strings). A pure TypeScript module converts between that shape and an editable model in percentages using exact string arithmetic, validates it, and names the changed tables. A Studio page edits the model and publishes through the existing `publishType(configuration, {presentation, base_revision, note})`. No backend change.

**Tech Stack:** React 19 + TypeScript, `bun test` for the pure module, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-product-studio-design.md` (slice 2, "Rates" decision and the `account-types/<revision>/rates` screen).

## Global Constraints

- Never convert rates through JavaScript numbers: decimal strings only (the engine is exact; `0.0365` must round-trip as `0.0365`).
- The published configuration differs from the base only in `rates`; the presentation document is sent unchanged; `base_revision` is the edited revision.
- Note format exactly: `Rates: ` + changed table names joined by `, ` in configuration order (e.g. `Rates: interest`).
- Existing routes and pages from slice 1 keep working; the studio paths helper is `src/components/studio/studio-paths.ts`.
- Checks: `bun test`, `bun run build`, and `bunx playwright test --project chromium` (needs `bun run build:engine` once).
- Commit messages: imperative sentence, end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Rate table model with exact percentage conversion

**Files:**
- Create: `src/lib/rate-tables.ts`
- Create: `src/lib/rate-tables.test.ts`
- Modify: `.github/workflows/pages.yml` (run `bun test` after "Install dependencies")

**Interfaces:**
- Produces:
  ```ts
  export type TierRow = { from: string; to: string; percent: string };
  export type RateVersion = { date: string; tiers: TierRow[] };
  export type RateTable = { name: string; versions: RateVersion[] }; // versions sorted by date ascending
  export type RateProblem = { table: string; date?: string; row?: number; message: string };
  export function shiftDecimal(text: string, places: number): string; // exact; throws on non-decimal input
  export function toRateTables(rates: unknown): RateTable[];            // engine rates -> model (rate * 100 -> percent)
  export function fromRateTables(tables: RateTable[]): unknown[];       // model -> engine rates (percent / 100 -> rate)
  export function rateProblems(tables: RateTable[]): RateProblem[];     // [] when publishable
  export function changedTables(before: unknown, after: unknown): string[]; // names whose JSON differs, configuration order of `after`
  ```
  Decimal syntax accepted: optional `-`, digits, optional `.digits` (`/^-?\d+(\.\d+)?$/`). `shiftDecimal` strips leading zeros (keep one before the point) and trailing fractional zeros (drop the point when nothing remains), and returns `0` for zero.
  `rateProblems` messages (exact): `Use a date like 2027-01-01.` (date not `YYYY-MM-DD` or not a real date), `Each effective date can appear once.`, `Enter a number.` (from/to/percent not decimal), `The upper bound must be above the lower bound.` (to ≤ from, compared exactly via `compareDecimal`), `Add at least one tier.` (version without tiers).
  Also export `compareDecimal(a: string, b: string): -1 | 0 | 1` (exact, no `Number`).

- [ ] **Step 1: Write the failing tests** (`src/lib/rate-tables.test.ts`)

```ts
import { describe, expect, test } from 'bun:test';
import { changedTables, compareDecimal, fromRateTables, rateProblems, shiftDecimal, toRateTables } from './rate-tables';

const savings = [{ name: 'interest', tiers: { '2027-01-01': [
  { from: '0', to: '10000', rate: '0.01825' }, { from: '10000', to: '1000000', rate: '0.0365' },
] } }];

describe('shiftDecimal', () => {
  test('moves the point without floating error', () => {
    expect(shiftDecimal('0.0365', 2)).toBe('3.65');
    expect(shiftDecimal('3.65', -2)).toBe('0.0365');
    expect(shiftDecimal('0.01825', 2)).toBe('1.825');
    expect(shiftDecimal('4', -2)).toBe('0.04');
    expect(shiftDecimal('0.1', 2)).toBe('10');
    expect(shiftDecimal('-0.5', 2)).toBe('-50');
    expect(shiftDecimal('0', -2)).toBe('0');
    expect(shiftDecimal('007.50', 0)).toBe('7.5');
  });
  test('refuses text that is not a decimal', () => {
    expect(() => shiftDecimal('1e-3', 2)).toThrow();
    expect(() => shiftDecimal('', 2)).toThrow();
  });
});

test('compareDecimal is exact', () => {
  expect(compareDecimal('10000', '1000000')).toBe(-1);
  expect(compareDecimal('2.50', '2.5')).toBe(0);
  expect(compareDecimal('-1', '0')).toBe(-1);
  expect(compareDecimal('0.30000000000000004', '0.3')).toBe(1);
});

test('rates round-trip through percentages', () => {
  const tables = toRateTables(savings);
  expect(tables).toEqual([{ name: 'interest', versions: [{ date: '2027-01-01', tiers: [
    { from: '0', to: '10000', percent: '1.825' }, { from: '10000', to: '1000000', percent: '3.65' },
  ] }] }]);
  expect(fromRateTables(tables)).toEqual(savings);
});

test('versions are kept in date order', () => {
  const tables = toRateTables([{ name: 'r', tiers: { '2028-01-01': [{ from: '0', to: '1', rate: '0.02' }], '2027-01-01': [{ from: '0', to: '1', rate: '0.01' }] } }]);
  expect(tables[0].versions.map(v => v.date)).toEqual(['2027-01-01', '2028-01-01']);
});

test('problems name the table, date and row', () => {
  const tables = toRateTables(savings);
  tables[0].versions[0].tiers[1].to = '5000';
  tables[0].versions[0].tiers[0].percent = 'abc';
  tables[0].versions.push({ date: '2027-01-01', tiers: [] });
  tables[0].versions.push({ date: '2027-02-30', tiers: [{ from: '0', to: '1', percent: '1' }] });
  expect(rateProblems(tables)).toEqual([
    { table: 'interest', date: '2027-01-01', row: 0, message: 'Enter a number.' },
    { table: 'interest', date: '2027-01-01', row: 1, message: 'The upper bound must be above the lower bound.' },
    { table: 'interest', date: '2027-01-01', message: 'Each effective date can appear once.' },
    { table: 'interest', date: '2027-01-01', message: 'Add at least one tier.' },
    { table: 'interest', date: '2027-02-30', message: 'Use a date like 2027-01-01.' },
  ]);
  expect(rateProblems(toRateTables(savings))).toEqual([]);
});

test('changed tables are named in configuration order', () => {
  const after = fromRateTables(toRateTables(savings)) as typeof savings;
  expect(changedTables(savings, after)).toEqual([]);
  after[0].tiers['2027-01-01'][1].rate = '0.04';
  expect(changedTables(savings, after)).toEqual(['interest']);
});
```
Problems are reported per version in version order: row problems first (row order), then the duplicate-date problem (reported on the second and later occurrence only), then "Add at least one tier.", then the date-format problem. Make the implementation produce exactly the order the test expects.

- [ ] **Step 2: Run** `bun test src/lib/rate-tables.test.ts` — expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/lib/rate-tables.ts`. `shiftDecimal`: validate with the regex, split sign/integer/fraction, build the digit string, move the point index by `places`, pad with zeros on either side as needed, then normalise. `compareDecimal`: sign handling, then pad integer parts to equal length and fraction parts to equal length and compare strings. A real date check: `YYYY-MM-DD` regex and `new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date`. `toRateTables` reads `name` and `tiers` defensively (ignore entries that are not objects) and sorts dates with string compare. `fromRateTables` writes `tiers` with keys in version order and `rate = shiftDecimal(percent, -2)`. `changedTables` compares `JSON.stringify` of each table by name (a table missing in `before` counts as changed).
- [ ] **Step 4: Run** `bun test` — expected: all pass.
- [ ] **Step 5: CI.** In `.github/workflows/pages.yml` add after "Install dependencies":
  ```yaml
      - name: Test the front-end modules
        run: bun test src
  ```
- [ ] **Step 6: Commit** `git add src/lib/rate-tables.ts src/lib/rate-tables.test.ts .github/workflows/pages.yml && git commit -m "Convert rate tables to exact percentages for editing"`

---

### Task 2: Rate editor page

**Files:**
- Create: `src/components/studio/rate-editor.tsx`
- Modify: `src/components/studio/studio-paths.ts` (add `studioRatesPath`)
- Modify: `src/components/studio/account-type-revision.tsx` (an "Edit rates" link and a read-only rates summary)
- Modify: `src/main.tsx` (route `studio/account-types/<rev>/rates` → page `account-type-rates`, label `Edit rates`, highlighted under "Account types")
- Modify: `src/styles.css` (only what the grid needs)

**Interfaces:**
- Consumes: Task 1 module; `AccountApi.getType`, `AccountApi.publishType(configuration, { presentation, base_revision, note })`, `LineageConflict`, `AccountHttpError` (diagnostics) from `src/account-api.ts`; `studioRevisionPath` from `studio-paths.ts`; `PageTitle`, `Notice`, `Badge` from `src/components/page-chrome.tsx`.
- Produces: `export const studioRatesPath = (revision: string) => studioRevisionPath(revision) + '/rates';` and `export function RateEditor({ revision, api }: { revision: string; api: AccountApi })`.

Behaviour:
1. Title `"Rates · <label> revision N"` (h1), description "Rates are part of the Account Type. Publishing makes a new revision; accounts stay on the one they opened with."
2. One `section.panel` per rate table, heading = table name through `displayModelName` (from `src/components/configured-accounts.tsx` or `src/lib/model-name.ts`; use whichever exports it). Inside, one group per effective date: a date input labelled `Effective from` (one per version; give each an accessible name `Effective from` plus the table, e.g. `aria-label={'Effective from, ' + table}`), a table of tiers with columns From, To, Rate (%) and a remove button per row (`aria-label="Remove tier N"`), an "Add tier" button (new row: `from` = previous row's `to` or `0`, `to` empty, `percent` empty), and "Remove effective date". Below the groups, "Add effective date" copies the latest version's tiers with an empty date. Inputs are text inputs with `inputMode="decimal"`; the rate inputs have `aria-label={'Rate (%) tier ' + (row + 1) + ', ' + date + ', ' + table}`.
3. Problems from `rateProblems` show under the field group as a list in `role="alert"`; Publish is disabled while there are problems or nothing changed (`changedTables` empty). Show "No changes yet." as status when nothing changed.
4. A "Note" input prefilled with `Rates: <changed tables>` that updates as tables change until the user edits it.
5. "Publish revision" sends `{ ...baseConfiguration, rates: fromRateTables(tables) }`, `presentation: base.presentation ?? undefined`, `base_revision: revision`, `note`. On success navigate to `studioRevisionPath(published.product_revision)`. Errors as in the slice 1 editor: diagnostics list; `LineageConflict` message with link "Open the latest revision".
6. A type with no rate tables shows "This Account Type has no rate tables." and no publish button.
7. On the revision page: an "Edit rates" link (`studioRatesPath(id)`) next to "Edit as new revision" when the configuration has rates, and a "Rates" panel listing each table's versions as `<date>: <from>–<to> at <percent>%` lines (use `toRateTables`).

- [ ] **Step 1:** Add `studioRatesPath` and the route; create the component skeleton that loads the type; run `bun run build` (expected: pass).
- [ ] **Step 2:** Implement the editor behaviour above.
- [ ] **Step 3:** Revision page link and summary.
- [ ] **Step 4:** `bun run build` (expected: pass). `bun test` (expected: pass).
- [ ] **Step 5: Commit** `git add src && git commit -m "Edit Account Type rates in Product Studio"`

---

### Task 3: End-to-end rate revision

**Files:**
- Modify: `e2e/studio.spec.ts` (add a test; keep the slice 1 tests)

- [ ] **Step 1: Write the test**

```ts
test('a rate change publishes a new savings revision with a rates note', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2');
  await page.getByRole('link', { name: 'Edit rates' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rates · Tiered savings revision 1');
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
  const rate = page.getByLabel('Rate (%) tier 2, 2027-01-01, interest');
  await expect(rate).toHaveValue('3.65');
  await rate.fill('4');
  await expect(page.getByLabel('Note')).toHaveValue('Rates: interest');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 2');
  await expect(page.getByText('Rates: interest')).toBeVisible();
  await expect(page.getByText('2027-01-01: 10000–1000000 at 4%')).toBeVisible();
  // A bad bound blocks publishing.
  await page.getByRole('link', { name: 'Edit rates' }).click();
  await page.getByLabel('Rate (%) tier 1, 2027-01-01, interest').fill('x');
  await expect(page.getByRole('alert')).toContainText('Enter a number.');
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
});
```
Check the exact summary-line format against Task 2's implementation (`<date>: <from>–<to> at <percent>%`, en dash) and adjust the test only if the plan's format was implemented differently on purpose.

- [ ] **Step 2: Run** `bunx playwright test --project chromium` — expected: all pass.
- [ ] **Step 3: Commit** `git add e2e && git commit -m "Check rate revisions end to end"`
