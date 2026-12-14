# Configuration editor 8 — Names with renames, Schedules, Instalment & constraints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every member of the Account Type configuration can be edited without JSON. The configuration tabs become Names, Schedules, Transactions, Instalment & constraints, and Advanced (JSON). Renaming a name rewrites every reference in the configuration, its expressions and the presentation document, or is refused with a message.

**Architecture:** Pure functions do the work. `src/lib/configuration-rename.ts` rewrites both documents with the slice 7 tokenizer (`src/lib/expression-text.ts`). `src/lib/configuration-edit.ts` gains name, schedule, instalment, constraint and settings edits. `configuration-note.ts` and `configuration-diagnostics.ts` gain the new sections. The new tabs reuse `ExpressionEditor`, `DiagnosticText` and the patterns of `transactions-editor.tsx`. A rename changes the presentation document too, so `ConfigurationEditor` is given the document and an `onPresentationChange` callback by `AccountTypeEditor`.

**Tech Stack:** React 19, TypeScript, radix-ui Tabs, `bun test`, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-account-type-configuration-editor-design.md` (Renames, Removing a referenced name, Editor structure, Playwright tests 3 and 4, slice 8).

## Global Constraints

- Types live in `src/lib/configuration-doc.ts`. Every edit keeps unknown members. A wrong-shaped configuration is caught by `configurationProblem`; extend it to the lists this slice maps over: `schedule_types` items, `calendar_names` arrays, `constraints` items and `rates` items.
- Names of positions, properties, dates and rates must match `^[A-Za-z_][A-Za-z0-9_]*$`. Positions, properties and dates must not be `start_date`. Names must be unique within their kind. A rename that breaks one of these rules is refused with the message the engine check uses: "Use letters, digits and _ only, starting with a letter or _.", "start_date is reserved.", or "Another <kind> is named <to>.". The documents are left unchanged.
- Renames by kind:
  - position: transaction type rules `[op, position]`; `instalment.solve_for_zero_position`; `replay_minimums` keys; expressions `account.<name>` (and `account.<name>[...]`); presentation `positions` label key, `overview.featured_positions`, `overview.summary_position`, `overview.chart.series[].position`, and `ledger.columns` entries `running:<name>`.
  - property: expressions `account.<name>`; presentation `properties` label key, `opening.properties` key, and `actions[].property`.
  - date: `instalment.solve_for_date`; expressions `account.<name>`; presentation `dates` label key, `opening.dates` key, and any action or opening member that names a date (grep the OpenAPI `Presentation*` schemas for members that name a date; the date action added in commit 006d7d7 is one).
  - rate: `rates[].name`; expressions `accountType.<name>.`.
  - transaction type: `scheduled_transactions[].transaction_type`, `triggered_transactions[].trigger` and `.generated`, `instalment.transaction_type`; presentation `transaction_types` label key, `actions[].transaction_type`, and the opening transaction's type (grep the schema for every member typed as a transaction type name).
  - schedule type: `scheduled_transactions[].schedule` and `instalment.schedule`.
  - scheduled or triggered transaction: the name only.
- An expression is rewritten by tokens, never by text search. An `ident` token equal to `from` is replaced when:
  - for account names, the two previous significant tokens are `account` and `.`, and the token before `account` is not `.`;
  - for rates, the previous two are `accountType` and `.`, and the next token is `.`.
  Whitespace is preserved because only the token's own range is replaced.
- Removing a referenced name is allowed. The engine check (`configuration_invalid`) then reports each dangling reference beside it.
- Copy: sentence case. Buttons: "Add position", "Rename", "Remove <name>", "Add schedule", "Add constraint". Tab names: "Names", "Schedules", "Transactions", "Instalment & constraints", "Advanced (JSON)".
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: `bun test src` and `bunx tsc --noEmit`. For e2e, use `bunx playwright test -c playwright.s2.config.ts --project=chromium <files>`, then the same files with `--project=firefox --project=webkit`. Port 4317 belongs to another session, so never use it.

---

### Task 1: renames (pure)

**Files:** Create `src/lib/configuration-rename.ts` and `src/lib/configuration-rename.test.ts`.

**Interfaces, produced:**
```ts
export type NameKind = 'position' | 'property' | 'date' | 'rate' | 'transaction_type' | 'schedule_type' | 'scheduled_transaction' | 'triggered_transaction';
export function renameInExpression(source: string, kind: 'position' | 'property' | 'date' | 'rate', from: string, to: string): string;
export function rename(configuration: Configuration, presentation: Presentation | undefined, kind: NameKind, from: string, to: string):
  { configuration: Configuration; presentation: Presentation | undefined } | { problem: string };
```
- [ ] Step 1: Write the failing tests, using the mortgage fixture and its presentation (`engine/fixtures/mortgage.json` and `engine/fixtures/mortgage.presentation.json`):
  - `renameInExpression('account.accrued + x.accrued + account . accrued[value_date]', 'position', 'accrued', 'accrued_interest')` gives `'account.accrued_interest + x.accrued + account . accrued_interest[value_date]'`.
  - `renameInExpression('accountType.interest.get_rate(value_date, account.interest)', 'rate', 'interest', 'base')` gives `'accountType.base.get_rate(value_date, account.interest)'`.
  - The position `accrued` renamed to `accrued_interest` on the mortgage:
    - the rules of `interestAccrued` and `interestCapitalized` change;
    - the `interestCapitalized` scheduled amount becomes `account.accrued_interest`;
    - the presentation `positions.accrued_interest` keeps the label "Accrued interest", and `positions.accrued` is gone;
    - no other member changes (compare with `same` after reverting the expected edits).
  - The transaction type `redemption` renamed to `repayment` changes `instalment.transaction_type` and the presentation `transaction_types` key.
  - The schedule type `interest` renamed to `monthly` changes the `interestCapitalized` schedule. Expressions are unchanged.
  - Refusals:
    - renaming to `principal` gives `{ problem: 'Another position is named principal.' }`;
    - renaming to `start_date` gives `'start_date is reserved.'`;
    - renaming to `1x` gives the identifier message;
    - renaming to the same name returns the documents unchanged.
  - Savings presentation (`engine/fixtures/tiered-savings.presentation.json`, configuration `tiered-savings-v2.json`): renaming the position `balance` to `savings` rewrites `ledger.columns` `running:balance` and `overview.summary_position`. Renaming the property `margin` rewrites `actions[3].property`.
- [ ] Step 2: Run the tests and watch them fail. Step 3: Implement. Step 4: Run `bun test src` and `bunx tsc --noEmit`; both pass. Step 5: Commit "Rename names everywhere they are used".

### Task 2: name, schedule, instalment, constraint and settings edits (pure)

**Files:** Modify `src/lib/configuration-edit.ts`, `src/lib/configuration-note.ts`, `src/lib/configuration-diagnostics.ts` and `src/lib/configuration-doc.ts` (`configurationProblem`), with their tests.

**Interfaces, produced** (each returns a new `Configuration` and keeps unknown members):
```ts
export type NameListKey = 'positions' | 'properties' | 'dates';
export function addName(c: Configuration, key: NameListKey): Configuration;          // 'position1' / 'property1' / 'date1', first unused number
export function removeName(c: Configuration, key: NameListKey, index: number): Configuration;
export function addRate(c: Configuration): Configuration;                            // { name: 'rate1', tiers: {} }
export function removeRate(c: Configuration, index: number): Configuration;
export function addSchedule(c: Configuration): Configuration;                        // { name: 'schedule1', frequency: 'Monthly', end_type: 'NoEnd', interval_expression: '1', start_date_expression: 'account.start_date' }
export function removeSchedule(c: Configuration, index: number): Configuration;
export function updateSchedule(c: Configuration, index: number, patch: Partial<ScheduleType>): Configuration; // undefined deletes; switching end_type away from EndDate/EndRepeats deletes the now unused expression; switching to them adds 'account.start_date' / '1'
export function setInstalment(c: Configuration, instalment: Instalment | null): Configuration;               // null keeps the member as null, as the template does
export function setConstraints(c: Configuration, rules: Rule[]): Configuration;                             // [] deletes `constraints`
export function setReplayMinimum(c: Configuration, position: string, value: string | undefined): Configuration; // undefined deletes the key; an empty map deletes `replay_minimums`
export function setSettings(c: Configuration, patch: { version?: number | null; compatible_versions?: number[] | null; max_back_value_days?: number | null }): Configuration; // null deletes
```
- `configurationNote` gains clauses in this order: `Names: added position fee; removed date x; renamed position accrued to accrued_interest` (a rename shows when exactly one name of a kind disappears and one appears at the same index), then `Schedules: …`, then the existing `Transactions: …`, then `Instalment: changed` and `Constraints: added cap; changed floor; removed x`, then `Settings: changed`. Clauses are joined by `; `.
- `locateConfiguration` gains:
  - `/configuration/positions/1` → `Names › position principal`
  - `/configuration/schedule_types/0/start_date_expression` → `Schedules › accrual › start date`
  - `/configuration/instalment/solve_for_date` → `Instalment › solve for date`
  - `/configuration/constraints/0/expression` → `Constraints › <name> › expression`
  - `/configuration/replay_minimums/balance` → `Names › replay minimum balance`
- [ ] Step 1: Write failing tests for each function, for the note with a rename plus additions across sections, and for each locate example.
- [ ] Step 2: Run them and watch them fail. Step 3: Implement. Step 4: Run `bun test src` and `bunx tsc --noEmit`; both pass. Step 5: Commit "Edit names, schedules, instalment and constraints".

### Task 3: Names tab with renames

**Files:**
- Create: `src/components/studio/names-editor.tsx`.
- Modify: `src/components/studio/configuration-editor.tsx` (tabs in the final order, default tab "Names"), `src/components/studio/account-type-editor.tsx` (pass `document` and `onPresentationChange`), and the e2e specs whose tests expect "Transactions" as the default tab.
- Test: `e2e/configuration-editor.spec.ts`.

Layout of the Names tab:
- **Positions**, **Properties** and **Dates**. Each is a list of rows with:
  - the name, as text;
  - a "Rename" button that turns the row into an input with Save and Cancel. Save calls `rename()`. A `problem` shows inline under the input (`role="alert"`), and the documents stay unchanged;
  - a "Remove <name>" button;
  - for positions only, a "Replay minimum" decimal input (`setReplayMinimum`).
  - Below each list: "Add position", "Add property", "Add date".
- **Rates**: the same rows with rename and remove, plus "Add rate" and a link "Edit rate tiers". It points to `studioRatesPath(base)` when editing an existing revision, and is hidden for a new Account Type. Tiers are edited only there.
- **Settings**: Version (integer), Compatible versions (comma-separated integers), and Back-value days (integer). Empty means absent.
- Every input and button has an accessible name that includes the name: "Rename position accrued", "New name for position accrued", "Remove position accrued", "Replay minimum for balance".
- `DiagnosticText` appears at each item's pointer (`/configuration/positions/<i>`, `/configuration/rates/<i>/name`, `/configuration/replay_minimums/<name>`).

- [ ] Step 1: Write the failing e2e test (the spec's Playwright test 3):
```ts
test('renaming a position follows its rules, expressions and labels, publishes and opens an account', async ({ page }) => {
  // open the mortgage edit page (route as in presentation-editor.spec.ts)
  await page.getByRole('button', { name: 'Rename position accrued' }).click();
  await page.getByRole('textbox', { name: 'New name for position accrued' }).fill('accrued_interest');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('tab', { name: 'Transactions' }).click();
  await expect(page.getByRole('textbox', { name: 'Amount of interestCapitalized' })).toHaveValue('account.accrued_interest');
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Labels' }).click();
  await expect(page.getByRole('textbox', { name: 'Label for position accrued_interest' })).toHaveValue('Accrued interest');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue(/renamed position accrued to accrued_interest/);
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { name: /revision 2/ })).toBeVisible();
  // open an account on the new revision through its "Open account" link and check that "Accrued interest" is shown on the account page
});
```
Also check that a refused rename (to `principal`) shows "Another position is named principal." and leaves the JSON unchanged.
- [ ] Step 2: Run the tests and watch them fail. Step 3: Implement. Step 4: Run tsc, `bun test src`, the full chromium suite, and Firefox and WebKit on `configuration-editor.spec.ts`. Everything passes. Step 5: Commit "Edit and rename names in a Names tab".

### Task 4: Schedules tab, and Instalment & constraints tab

**Files:**
- Create: `src/components/studio/schedules-editor.tsx` and `src/components/studio/instalment-editor.tsx`.
- Modify: `configuration-editor.tsx`.
- Test: `e2e/configuration-editor.spec.ts`.

**Schedules** shows one block per schedule type:
- name with Rename (`rename(..., 'schedule_type', ...)`) and "Remove <name>";
- Frequency select (Daily, Monthly, Month end);
- Interval `ExpressionEditor` (`schedule_interval`) and Start `ExpressionEditor` (`schedule_start`);
- End select (No end, End date, Number of repeats). It shows the End date `ExpressionEditor` (`schedule_end`) or the Repeats `ExpressionEditor` (`schedule_repeats`) as needed;
- Business-day adjustment select with the five engine values, in plain words, plus "Default (no adjustment)", which deletes the member;
- Calendars: checkboxes for each name in the configuration's `calendars[].name`. When there are none, a hint: "Calendars are chosen with the calendar selects."

"Add schedule" goes at the bottom. Accessible names: "Frequency of interest", "Start of interest", "End of interest", and so on.

**Instalment & constraints**:
- **Instalment**: a "Solve an instalment" checkbox. When on, show selects for Schedule, Transaction type, Position to bring to zero, and Date to reach zero on, plus a Timing select (Start of day / End of day). When off, the member is `null`.
- **Constraints**: rows with Name, Expression (`ExpressionEditor`, `constraint`), Reason, and Remove; "Add constraint" below.

- [ ] Step 1: Write the failing e2e test (the spec's Playwright test 4):
```ts
test('a month-end interest schedule and a savings constraint publish and read back', async ({ page }) => {
  // mortgage: Schedules tab → Frequency of interest = Month end → Publish → the revision page shows "interest: at month end every"
  // savings: Instalment & constraints tab → Add constraint → name "floor", expression "account.balance >= 0" (type it), reason "No overdraft" → Publish → the revision page's Constraints table shows floor
});
```
Write the steps as real locators following the earlier tests in the file.
- [ ] Step 2: Run the tests and watch them fail. Step 3: Implement. Step 4: Run tsc, `bun test src`, the full chromium suite, and Firefox and WebKit on `configuration-editor.spec.ts`. Everything passes. Step 5: Commit "Edit schedules, instalment and constraints without JSON".
