# Configuration editor 7 — expression editor and Transactions tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Account Type configuration panel becomes tabs. The Transactions tab edits transaction types (rules, precision, frozen/internal, validations), scheduled transactions and triggered transactions without JSON. Every expression is written in a reusable `ExpressionEditor` with a clickable palette from the engine and a Validate button that highlights the failing span.

**Architecture:** `AccountTypeEditor` keeps the configuration as JSON text (unchanged contract with calendars and publishing). A new `ConfigurationEditor` gets the parsed object and an `onChange(next)`. It shows the tabs **Transactions** and **Advanced (JSON)**; slice 8 adds Names, Schedules and Instalment & constraints. Edits are pure functions in `src/lib/configuration-edit.ts` that keep unknown members. `ExpressionEditor` gets its palette from `api.expressionVocabulary(configuration)`, fetched once per change of the configuration's names and shared through a hook. It validates through `api.validateExpression(configuration, expression, place)`. Configuration diagnostics (`configuration_invalid`, paths `/configuration/...`) from Validate and Publish show beside controls through the phase 1 `DiagnosticsProvider`.

**Tech Stack:** React 19, TypeScript, radix-ui Tabs, `bun test`, Playwright, Rust (Task 1 only).

Spec: `docs/superpowers/specs/2026-12-14-account-type-configuration-editor-design.md` (Expression editor, Editor structure, slice 7).

## Global Constraints

- The engine model is described in `src/lib/configuration-doc.ts` (`Configuration`, `TransactionType`, `ScheduledTransaction`, `TriggeredTransaction`, `Rule`, `Op`, `Timing`). Enums are PascalCase strings. Unknown members are kept on every edit.
- API (already in `src/account-api.ts`): `validateExpression(configuration, expression, place: ExpressionPlace): Promise<ExpressionValidation>` gives `{ valid, type?, diagnostics }`. Diagnostic `span {start,end}` holds **UTF-8 byte offsets** into the expression and must be converted to UTF-16 string indices before highlighting. `expressionVocabulary(configuration): Promise<ExpressionVocabulary>` gives `{ variables, account, rates, functions, operators }`. Each item is `{ insert, label, detail, places? }`, and `places` absent means every place. Both return 422 `configuration_invalid` when names do not build a scope.
- Places: `schedule_interval`, `schedule_start`, `schedule_end`, `schedule_repeats`, `scheduled_amount`, `triggered_amount`, `validation`, `constraint`. ValueType words for the result line: `number` → "number", `whole_number` → "whole number", `bool` → "true/false", `date` → "date", `period` → "period", `string` → "text".
- A function or method item's `insert` looks like `round(value, places)` or `accountType.interest.get_rate(date, amount)`. Inserting it selects the first parameter (`value`, `date`).
- Configuration diagnostics from describe or publish come with paths under `/configuration`. Phase 1's `splitDiagnostics` puts them in `other`. This slice adds `configuration` to its result.
- Existing e2e tests that type into the "Account Type configuration JSON" textarea must first click the configuration tab "Advanced (JSON)". The tablist is `aria-label="Configuration sections"`, distinct from "Presentation sections".
- Copy: sentence case, no exclamation marks, buttons say what they do ("Add transaction type", "Remove interestAccrued", "Validate expression").
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: `bun test src`, `bunx tsc --noEmit`, `cargo test --locked --manifest-path engine/Cargo.toml`, `bun run build:engine`. For e2e use `bunx playwright test -c playwright.s2.config.ts --project=chromium <files>`. Port 4317 belongs to another session, so never start it.

---

### Task 1: extension variables in the vocabulary (Rust)

**Files:** Modify `engine/src/configuration/vocabulary.rs` and `engine/src/accounts.rs` (expose the extension field list). Test in `vocabulary.rs`.

The runtime registers a per-account namespace `customer` with field `loyalty_boost` (`accounts.rs` `with_extensions`). The palette must offer it. Add a `pub(crate) const EXTENSION_FIELDS: &[(&str, &str)] = &[("customer.loyalty_boost", "Per-account loyalty boost, set when the account opens")];` in `accounts.rs` next to `with_extensions`. In `vocabulary()`, push one `variables` item per entry with `places: None`.

- [ ] Step 1: Write the failing test. `vocabulary(&mortgage).variables` contains an item with `insert == "customer.loyalty_boost"`. Also, every `EXTENSION_FIELDS` entry compiles in a `Scope` built from the mortgage fixture, so the list cannot drift from `with_extensions`.
- [ ] Step 2: Run the test and watch it fail.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `cargo test --locked --manifest-path engine/Cargo.toml` and `bun run build:engine`. Both pass.
- [ ] Step 5: Commit "Offer extension fields in the expression palette".

### Task 2: expression text helpers (TS, pure)

**Files:** Create `src/lib/expression-text.ts`. Test it in `src/lib/expression-text.test.ts`.

**Interfaces, produced:**
```ts
export interface Token { kind: 'number' | 'string' | 'ident' | 'op' | 'punct'; text: string; start: number; end: number } // UTF-16 indices
export function tokenize(source: string): Token[];          // skips whitespace; never throws: an unknown character becomes an 'op' token of length 1
export function utf16Span(source: string, start: number, end: number): [number, number]; // byte offsets → string indices, clamped to source
export function insertAt(value: string, selection: [number, number], insert: string): { value: string; selection: [number, number] };
```
Rules:
- The lexer mirrors `engine/src/configuration/lexer.rs` (read it). Identifiers are `[A-Za-z_][A-Za-z0-9_]*`. Numbers are digits with an optional fraction. Strings use single or double quotes. Operators: `== != <= >= && || + - * / % ^ < > ! ? :`. Punctuation: `( ) [ ] , .`.
- `insertAt` replaces the selection with `insert`:
  - It adds a single space before `insert` when the character before the selection is not a space, `(`, `[` or the start of the value, and the text being inserted is an operator. Likewise after.
  - Non-operators (names, functions, numbers) get no padding.
  - When `insert` matches `/^([\w.]+)\(([^,)]+)/` (a call with parameters), the returned selection covers the first parameter. Otherwise the caret is placed after the inserted text.

- [ ] Step 1: Write the failing tests:
```ts
import { describe, expect, test } from 'bun:test';
import { insertAt, tokenize, utf16Span } from './expression-text';

describe('expression text', () => {
  test('tokenize keeps positions', () => {
    expect(tokenize('account.principal * 2').map(t => [t.kind, t.text, t.start])).toEqual([
      ['ident', 'account', 0], ['punct', '.', 7], ['ident', 'principal', 8], ['op', '*', 18], ['number', '2', 20]]);
    expect(tokenize("a >= 'x y'").map(t => t.text)).toEqual(['a', '>=', "'x y'"]);
  });
  test('byte spans become string indices', () => {
    expect(utf16Span('a + b', 4, 5)).toEqual([4, 5]);
    expect(utf16Span("'é' + x", 7, 8)).toEqual([6, 7]);
    expect(utf16Span('ab', 1, 99)).toEqual([1, 2]);
  });
  test('insert replaces the selection and selects the first parameter of a call', () => {
    expect(insertAt('', [0, 0], 'account.principal')).toEqual({ value: 'account.principal', selection: [17, 17] });
    expect(insertAt('account.principal', [17, 17], '*')).toEqual({ value: 'account.principal * ', selection: [20, 20] });
    const call = insertAt('account.principal * ', [20, 20], 'accountType.interest.get_rate(date, amount)');
    expect(call.value).toBe('account.principal * accountType.interest.get_rate(date, amount)');
    expect(call.value.slice(...call.selection)).toBe('date');
    const replaced = insertAt(call.value, call.selection, 'value_date');
    expect(replaced.value).toBe('account.principal * accountType.interest.get_rate(value_date, amount)');
    expect(insertAt('x', [0, 1], 'round(value, places)').value).toBe('round(value, places)');
  });
});
```
- [ ] Step 2: Run the tests and watch them fail.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `bun test src` and `bunx tsc --noEmit`. Both pass.
- [ ] Step 5: Commit "Tokenise expressions and insert palette items at the cursor".

### Task 3: transaction edits, note and diagnostics split (TS, pure)

**Files:** Create `src/lib/configuration-edit.ts` and `src/lib/configuration-note.ts`. Modify `src/lib/presentation-diagnostics.ts` (`splitDiagnostics` also returns `configuration`). Add a `locateConfiguration` function in a new `src/lib/configuration-diagnostics.ts`. Tests go in the matching `.test.ts` files.

**Interfaces, produced:**
```ts
// configuration-edit.ts — every function returns a new Configuration and keeps unknown members
export type ListKey = 'transaction_types' | 'scheduled_transactions' | 'triggered_transactions';
export function addItem(c: Configuration, key: ListKey): Configuration;      // appends a blank item with a unique default name: 'transaction1', 'scheduled1', 'triggered1' (first unused number)
export function removeItem(c: Configuration, key: ListKey, index: number): Configuration;
export function updateItem<K extends ListKey>(c: Configuration, key: K, index: number, patch: Partial<Configuration[K][number]>): Configuration; // patch value undefined deletes the member
export function setRules(c: Configuration, index: number, rules: [Op, string][]): Configuration;
export function setValidations(c: Configuration, index: number, rules: Rule[]): Configuration; // [] deletes `validations`
```
Blank items:
- transaction type: `{ name, rules: [], maximum_precision: false }`
- scheduled: `{ name, schedule: <first schedule_types name or ''>, timing: 'EndOfDay', transaction_type: <first transaction type name or ''>, amount_expression: '0' }`
- triggered: `{ name, trigger: <first type or ''>, generated: <first type or ''>, amount_expression: 'transaction.amount' }`

```ts
// configuration-note.ts
export function configurationNote(before: Configuration | undefined, after: Configuration): string;
// "Transactions: added fee; removed bonus; changed interestAccrued" — one clause per list in the order transaction types, scheduled, triggered, matched by name; '' when nothing changed. Phrases are joined by "; " after the single "Transactions: " prefix.
// configuration-diagnostics.ts
export function locateConfiguration(pointer: string, c: Configuration | undefined): string;
// '/configuration/transaction_types/1/rules/0/1' → 'Transactions › interestCapitalized › rule 1'
// '/configuration/scheduled_transactions/0/amount_expression' → 'Scheduled › interestAccrued › amount'
// '/configuration/triggered_transactions/0/amount_expression' → 'Triggered › <name> › amount'
// '/configuration/transaction_types/2/validations/0/expression' → 'Transactions › <name> › validation 1'
// anything else → 'Configuration' followed by the decoded segments joined by ' › '
// presentation-diagnostics.ts
export function splitDiagnostics(code, diagnostics): { presentation: Diagnostic[]; configuration: Diagnostic[]; other: Diagnostic[] };
// configuration: paths equal to or under '/configuration', kept as they are; other no longer contains them.
```
- [ ] Step 1: Write failing tests that use the mortgage fixture:
  - Add, remove and update on each list, including that unknown members survive (`{ ...mortgage, extra: 1 }`).
  - A default-name collision gives `transaction2` when `transaction1` exists.
  - `setValidations(c, 0, [])` deletes the member.
  - The note for adding `fee`, removing `interestCapitalized` from transaction types, and changing the `interestAccrued` scheduled amount is `Transactions: added fee; removed interestCapitalized; changed interestAccrued`.
  - Each `locateConfiguration` example above.
  - `splitDiagnostics(undefined, [{path:'/configuration/positions/1',…}, {path:'/presentation/x',…}, {path:'',…}])` returns one item in each bucket.
- [ ] Step 2: Run the tests and watch them fail.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `bun test src` and `bunx tsc --noEmit`. Both pass.
- [ ] Step 5: Commit "Edit transactions and describe configuration changes".

### Task 4: configuration tabs and the Transactions tab (without expressions)

**Files:**
- Create: `src/components/studio/configuration-editor.tsx` and `src/components/studio/transactions-editor.tsx`.
- Modify: `src/components/studio/account-type-editor.tsx`, `e2e/studio.spec.ts`, and the other e2e specs that fill "Account Type configuration JSON" (grep for them). Add new tests to `e2e/configuration-editor.spec.ts`.

`ConfigurationEditor({ text, onText, diagnostics, busy })`:
- `text` is the JSON string `AccountTypeEditor` already holds.
- The component parses it with `asConfiguration`. Structured edits call `onText(JSON.stringify(next, null, 2))`.
- The tabs are `Tabs.Root defaultValue="transactions"` with `aria-label="Configuration sections"`: "Transactions" and "Advanced (JSON)".
- The Advanced tab holds the existing textarea, with the same aria-label "Account Type configuration JSON" and the calendar hint.
- When the text does not parse, the Transactions tab shows "Fix the JSON in Advanced (JSON) to edit here." instead of controls.
- Wrap the tabs in `DiagnosticsProvider` with the configuration diagnostics. Above the tabs, a Problems list (`role="alert"`) shows `locateConfiguration(path) + ' ' + message` for each one.

`AccountTypeEditor`:
- Replace the configuration textarea section with `<section className="panel">` "Account Type configuration" containing `ConfigurationEditor`.
- Pass `split.configuration` as the diagnostics.
- The generated note becomes `joinNotes([calendarNote…, configurationNote(baseConfiguration, current), presentationNote…])`, where `baseConfiguration` is the configuration as loaded.

`TransactionsEditor({ configuration, onChange, busy })`, three fieldsets:
1. **Transaction types**. One block per type:
   - name input ("Name of transaction type <name>"), with `DiagnosticText` at `/configuration/transaction_types/<i>/name`;
   - a rules table (columns Op, Position, with move up, move down and remove per rule; "Add rule"). The Op select offers Credit, Debit and Set. The Position select lists `configuration.positions`. Diagnostics go at `…/rules/<j>/1`;
   - a "Full precision" checkbox (`maximum_precision`);
   - a kind select labelled "Kind" with options External (neither flag), Frozen and Internal;
   - a validations list in this task: name, reason and a plain text input for the expression (Task 5 swaps that for `ExpressionEditor`), plus "Add validation";
   - a "Remove <name>" button.
   - Under the fieldset, an "Add transaction type" button.
2. **Scheduled transactions**: a table with Name, Schedule (select of schedule type names), Timing (Start of day / End of day), Transaction type (select), Amount (plain text input in this task), and Remove. "Add scheduled transaction" goes under it.
3. **Triggered transactions**: a table with Name, When (select of transaction types), Posts (select), Amount (text) and Remove. "Add triggered transaction" goes under it.

All inputs need accessible names that include the item name, e.g. "Amount of interestAccrued", "Rule 1 position of interestCapitalized".

- [ ] Step 1: Write the failing e2e test in `e2e/configuration-editor.spec.ts` (reuse the edit-page navigation from `e2e/presentation-editor.spec.ts`):
```ts
test('a transaction type is added with a rule and appears in the JSON', async ({ page }) => {
  // open the savings Account Type edit page as presentation-editor.spec.ts does
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await expect(config.getByRole('tab', { name: 'Transactions', selected: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add transaction type' }).click();
  await page.getByRole('textbox', { name: 'Name of transaction type transaction1' }).fill('bonus');
  await page.getByRole('button', { name: 'Add rule to bonus' }).click();
  await page.getByRole('combobox', { name: 'Rule 1 position of bonus' }).selectOption('balance');
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(page.getByRole('textbox', { name: 'Account Type configuration JSON' })).toContainText('"bonus"');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue(/Transactions: added bonus/);
});
```
- [ ] Step 2: Run it and watch it fail.
- [ ] Step 3: Implement. Then update the existing e2e specs that type into the configuration textarea so they click the Advanced (JSON) configuration tab first.
- [ ] Step 4: Run `bunx tsc --noEmit`, `bun test src`, and the full chromium e2e suite with the temporary config. Everything passes.
- [ ] Step 5: Commit "Edit transactions in a Transactions tab".

### Task 5: ExpressionEditor wired into every expression on the Transactions tab

**Files:**
- Create: `src/components/studio/expression-editor.tsx` and `src/components/studio/use-vocabulary.ts`.
- Modify: `src/components/studio/transactions-editor.tsx`, `src/components/studio/configuration-editor.tsx`, `src/styles.css`, and `e2e/configuration-editor.spec.ts`.

```ts
// use-vocabulary.ts
export function useVocabulary(api: AccountApi, configuration: Configuration | undefined): { vocabulary?: ExpressionVocabulary; failure?: string };
// refetches only when positions/properties/dates/rates names change (compare a key string); 400 ms debounce; ignores stale replies.
// expression-editor.tsx
export function ExpressionEditor(props: {
  label: string;                 // accessible name of the input, e.g. "Amount of interestAccrued"
  value: string; onChange: (next: string) => void;
  place: ExpressionPlace; pointer: string;     // pointer for DiagnosticText from the whole-configuration describe
  configuration: Record<string, unknown>; api: AccountApi; vocabulary?: ExpressionVocabulary; disabled?: boolean;
}): JSX.Element;
```
Behaviour:
- A one-line `<input>` with `aria-label={label}` and `spellCheck={false}`, using a monospace class.
- A "Palette" disclosure button, `aria-expanded` and labelled "Show palette for <label>", toggles the palette below the input. Hide it by default to keep tables compact.
- The palette groups appear in this order, each a `role="group"` with `aria-label`: Account, Account type, Variables, Operators, Functions.
  - Items whose `places` exclude this `place` are left out.
  - Each item is a `<button type="button">` showing `label`, with `title={detail}` and an accessible name equal to `label`.
  - Operators are buttons for each string in `vocabulary.operators`, plus `(` and `)` if they are absent.
- Clicking an item uses `insertAt(value, selection, item.insert)` with the input's current selection, which is remembered on select, keyup and click because buttons steal focus. It calls `onChange`, then refocuses the input and sets the selection from the result (in a `requestAnimationFrame` after React commits).
- A "Validate expression" button, plus an automatic validation on blur and 600 ms after the last change, calls `api.validateExpression(configuration, value, place)`. Ignore stale replies.
- A result line with `role="status"` and `aria-live="polite"`:
  - When valid: `Valid · <type word>`.
  - When invalid: the first diagnostic's message, then the expression echoed in `<code>` with the span (converted by `utf16Span`) wrapped in `<mark>`. Use the whole expression when there is no span.
  - On a transport error or 422: "Could not validate the expression." Never block typing.
- `DiagnosticText pointer={pointer}` sits under the result line.

Wire it in for:
- validation expressions (`validation`, pointer `/configuration/transaction_types/<i>/validations/<j>/expression`);
- scheduled amounts (`scheduled_amount`);
- triggered amounts (`triggered_amount`).

`ConfigurationEditor` gains an `api` prop and calls `useVocabulary` once, passing `vocabulary` down.

CSS: palette buttons are small chips that wrap; `mark` uses the existing warning or error colour variables from `styles.css`.

- [ ] Step 1: Write the failing acceptance test (the spec's Playwright test 2) in `e2e/configuration-editor.spec.ts`:
```ts
test('an expression is built from the palette, validated, broken and highlighted', async ({ page }) => {
  // open the mortgage Account Type edit page (see presentation-editor.spec.ts for the mortgage route)
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued' });
  await amount.fill('');
  await page.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  const palette = (group: string) => page.getByRole('group', { name: group });
  await palette('Account').getByRole('button', { name: 'account.principal', exact: true }).click();
  await palette('Operators').getByRole('button', { name: '*', exact: true }).click();
  await palette('Account type').getByRole('button', { name: /^accountType\.interest\.get_rate/ }).click();
  await palette('Variables').getByRole('button', { name: 'value_date', exact: true }).click();   // replaces the selected first parameter
  await amount.press('Tab');  // blur only; then put the caret on the second parameter:
  await amount.evaluate((input: HTMLInputElement) => { const at = input.value.indexOf('amount'); input.focus(); input.setSelectionRange(at, at + 'amount'.length); input.dispatchEvent(new Event('select', { bubbles: true })); });
  await palette('Account').getByRole('button', { name: 'account.principal', exact: true }).click();
  await amount.press('End');
  await palette('Operators').getByRole('button', { name: '/', exact: true }).click();
  await amount.press('End');
  await amount.pressSequentially('365');
  await expect(amount).toHaveValue('account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await page.getByRole('button', { name: 'Validate expression' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Valid · number' }).first()).toBeVisible();
  await amount.fill('account.principal * accountType.interest.get_rate(value_date, account.principal / 365');
  await page.getByRole('button', { name: 'Validate expression' }).first().click();
  const result = page.getByRole('status').filter({ has: page.locator('mark') }).first();
  await expect(result).toBeVisible();
  await expect(result.locator('mark')).not.toHaveText('');
});
```
(The "Validate expression" button belongs to the editor of the amount. If several editors are on the page, scope the locators to the row of `interestAccrued` in the Scheduled transactions table instead of using `.first()`.)
- [ ] Step 2: Run it and watch it fail.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `bunx tsc --noEmit`, `bun test src`, and the full chromium e2e suite. Everything passes.
- [ ] Step 5: Commit "Write transaction expressions with a palette and engine validation".
