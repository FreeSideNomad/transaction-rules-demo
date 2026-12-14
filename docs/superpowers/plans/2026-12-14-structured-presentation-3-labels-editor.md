# Structured presentation 3 — labels, actions and screens editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The editor's Labels tab edits everything outside `opening`: the account type label, position/property/date/transaction type labels, overview, actions, ledger and schedule — so no part of the presentation document needs JSON.

**Architecture:** More pure update functions in `src/lib/presentation-edit.ts`; components `labels-editor.tsx`, `actions-editor.tsx`, `screens-editor.tsx` and a shared `ordered-picker.tsx` under `src/components/studio/`. `PresentationEditor` (slice 2) renders `LabelsEditor` in its Labels tab instead of the placeholder hint.

**Tech Stack:** React 19, TypeScript, `bun test`, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-structured-presentation-editor-design.md` (Editor › Tab Labels).

## Global Constraints

- Types from `src/lib/presentation-doc.ts` (`Presentation`, `Label`, `TransactionLabel`, `Action`, `EngineNames`) and `src/api/schema.d.ts`. Never write `null` or `""`; clearing a control deletes the key; every edit returns a pruned document.
- Allowed action inputs by kind: post → `amount`, `value_date`; advance and forecast → `to`; solve → `from`; property → `from`, `value`; override → none. Only post takes `transaction_type` (external types only); only property takes `property`.
- Ledger columns: `value_date`, `action_date`, `transaction_type`, `origin`, `amount` and `running:<position>`. Schedule columns: `due_date`, `status`, `amount`. Origins: `external`, `engine`, `adjustment`.
- Diagnostics: each control uses `useDiagnostics(pointer)` / `<DiagnosticText pointer deep?>` from `src/components/studio/diagnostics-context.tsx` with pointers built by `jsonPointer`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: `bun test src`, `bunx tsc --noEmit`, `bunx playwright test --project chromium <files>`.

---

### Task 1: label, action and screen edits

**Files:**
- Modify: `src/lib/presentation-edit.ts`
- Test: `src/lib/presentation-edit.test.ts` (append a `describe`)

**Interfaces — Produces:**
```ts
export type LabelKind = 'positions' | 'properties' | 'dates';
export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[]; // unchanged copy when out of range
export function setAccountType(doc: Presentation, patch: Partial<Label>): Presentation;
export function setLabel(doc: Presentation, kind: LabelKind, name: string, patch: Partial<Label>): Presentation;
export function setTransactionLabel(doc: Presentation, name: string, patch: Partial<TransactionLabel>): Presentation;
export function setOverview(doc: Presentation, patch: Partial<NonNullable<Presentation['overview']>>): Presentation;
export function setActions(doc: Presentation, actions: Action[] | undefined): Presentation; // undefined deletes the key; [] is kept (no actions)
export function setActionKind(action: Action, kind: Action['kind']): Action; // drops transaction_type/property/inputs the kind does not take
export const actionInputs: Record<Action['kind'], string[]>;
export function setLedger(doc: Presentation, patch: Partial<NonNullable<Presentation['ledger']>>): Presentation;
export function setSchedule(doc: Presentation, patch: Partial<NonNullable<Presentation['schedule']>>): Presentation;
```
Note: `prune` (slice 2) must not delete `actions: []` — an empty list means "no actions" and differs from absent. If `prune` currently deletes it, leave it alone; if a test shows it does, fix `prune` and its test.

- [ ] **Step 1: Write the failing tests** (append to `src/lib/presentation-edit.test.ts`):

```ts
import { actionInputs, moveItem, setAccountType, setActionKind, setActions, setLabel, setLedger, setOverview, setSchedule, setTransactionLabel } from './presentation-edit';

describe('label and screen edits', () => {
  const doc = (): Presentation => ({ presentation_version: 1, positions: { balance: { label: 'Balance', unit: 'currency' } },
    actions: [{ id: 'deposit', kind: 'post', label: 'Deposit', transaction_type: 'deposit', inputs: { amount: { label: 'Amount' } } }] });
  test('labels', () => {
    let next = setLabel(doc(), 'positions', 'balance', { label: 'Savings balance' });
    expect(next.positions!.balance).toEqual({ label: 'Savings balance', unit: 'currency' });
    next = setLabel(next, 'positions', 'balance', { label: undefined, unit: undefined });
    expect(next.positions).toBeUndefined();
    next = setLabel(next, 'dates', 'end_date', { label: 'Maturity' });
    expect(next.dates).toEqual({ end_date: { label: 'Maturity' } });
    next = setTransactionLabel(next, 'deposit', { accrual: false });
    expect(next.transaction_types).toEqual({ deposit: { accrual: false } });
    next = setAccountType(next, { label: 'Savings' });
    expect(next.account_type).toEqual({ label: 'Savings' });
  });
  test('actions', () => {
    expect(setActionKind(doc().actions![0], 'advance')).toEqual({ id: 'deposit', kind: 'advance', label: 'Deposit' });
    expect(actionInputs.property).toEqual(['from', 'value']);
    expect(setActions(doc(), []).actions).toEqual([]);
    expect('actions' in setActions(doc(), undefined)).toBe(false);
  });
  test('overview, ledger, schedule and moveItem', () => {
    let next = setOverview(doc(), { featured_positions: ['balance'], summary_position: 'balance' });
    expect(next.overview).toEqual({ featured_positions: ['balance'], summary_position: 'balance' });
    next = setOverview(next, { featured_positions: undefined, summary_position: undefined });
    expect(next.overview).toBeUndefined();
    next = setLedger(next, { columns: ['value_date', 'amount'], default_filters: { origins: ['external'], show_accruals: true } });
    expect(next.ledger!.columns).toEqual(['value_date', 'amount']);
    next = setSchedule(next, { fixable: false });
    expect(next.schedule).toEqual({ fixable: false });
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a'], 0, 1)).toEqual(['a']);
  });
});
```

- [ ] **Step 2: Run** `bun test src/lib/presentation-edit.test.ts` — FAIL. **Step 3: Implement.** **Step 4: Run** `bun test src` and `bunx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** "Edit labels, actions and screens with pure functions".

### Task 2: the Labels tab

**Files:**
- Create: `src/components/studio/labels-editor.tsx`, `src/components/studio/actions-editor.tsx`, `src/components/studio/screens-editor.tsx`, `src/components/studio/ordered-picker.tsx`
- Modify: `src/components/studio/presentation-editor.tsx` (Labels tab renders `<LabelsEditor document names display onChange disabled />`)

**Interfaces:**
- Consumes: Task 1 functions; `EngineNames`; `AccountTypeDisplay` (for default values and engine labels); diagnostics context.
- Produces:
```ts
export function LabelsEditor(props: { document: Presentation; names: EngineNames | undefined; display: AccountTypeDisplay | undefined; onChange: (next: Presentation) => void; disabled: boolean }): JSX.Element;
export function OrderedPicker(props: { label: string; items: string[]; options: { value: string; label: string }[]; onChange: (items: string[]) => void; disabled?: boolean }): JSX.Element;
```

`OrderedPicker`: `<div role="group" aria-label={label}>` with an `<ol>`; each item shows its option label and buttons `Move <item label> up in <label>`, `Move <item label> down in <label>`, `Remove <item label> from <label>`; a `<select aria-label={'Add to ' + label}>` with a placeholder "Add…" over options not yet listed (choosing one appends it).

`LabelsEditor` sections (`<fieldset>` + `<legend>`), with exact accessible names:
1. **Account type** — `Account type label`, `Account type description` (pointer `/account_type/label` etc.).
2. **Positions**, **Properties**, **Dates** — `<table aria-label="Position labels">` (`Property labels`, `Date labels`), one row per name in `names.positions` (etc.) plus any authored key not in names (so an unknown key and its diagnostic stay visible): name in `<code>`, inputs `Label for position <name>`, `Description for position <name>`, select `Unit for position <name>` (Default + currency, rate, percent, number, years, months, days). Placeholders show the resolved label from `display`. Same with `property` / `date`. Row diagnostics `/positions/<name>` deep.
3. **Transaction types** — `<table aria-label="Transaction type labels">`: `Label for transaction type <name>`, `Description for transaction type <name>`, select `Accrual for transaction type <name>` (Default / Yes / No → `accrual` undefined/true/false).
4. **Overview** (`screens-editor.tsx`) — featured positions: when the key is absent show the hint "Default: <resolved labels from display>." and a button "Choose featured positions" that writes the display's list; when present, `<OrderedPicker label="Featured positions">` over positions plus a button "Use default featured positions" (deletes the key). `Summary position` select (Default + positions). Chart series rows: `Position for series <n>`, `Label for series <n>`, `Remove series <n>`; "Add series" (first position); removing the last series deletes `chart`.
5. **Actions** (`actions-editor.tsx`) — when `actions` is absent: hint "Default actions: <display action labels>." and button "Customize actions" that writes the display's actions as authored ones (`id`, `kind`, `label`, `placement`, `transaction_type`, `property`, `inputs` — omit `modes`). When present, one block per action `n` (1-based): `Id for action <n>`, `Kind for action <n>` (post, advance, forecast, solve, property, override — via `setActionKind`), `Label for action <n>`, `Placement for action <n>` (Default / Header / Terms), for post `Transaction type for action <n>` (external types, labels from display), for property `Property for action <n>`; for each allowed input key `k`: `<k> label for action <n>`, `<k> help for action <n>`, `<k> default for action <n>`, `<k> type for action <n>` (Default/decimal/integer/date/choice), `<k> unit for action <n>` (Default + units), `<k> convert for action <n>` (None / Percent); buttons `Move action <n> up/down`, `Remove action <n>`, "Add action" (`{ id: 'action_<k>', kind: 'override', label: 'New action' }` with the first unused k), "Use default actions" (deletes the key). Block diagnostics `/actions/<n-1>` deep.
6. **Ledger** — `<OrderedPicker label="Ledger columns">` over the ledger column constants and `running:<position>` (option labels: `Value date`, `Action date`, `Transaction type`, `Origin`, `Amount`, `Running <position label>`); when `ledger.columns` is absent show the default from `display.ledger.columns` with "Choose ledger columns" (writes them). Default filters: checkboxes `Show <Origin label> postings by default` for each origin and `Show accruals by default`, initialised from `ledger.default_filters ?? display.ledger.default_filters`; any change writes the full `default_filters` object.
7. **Schedule** — `<OrderedPicker label="Schedule columns">` over due_date (`Due date`), status (`Status`), amount (`Amount`) with the same default/choose pattern; select `Instalments can be fixed` (Default / Yes / No).

- [ ] **Step 1: Write the failing e2e test** — append to `e2e/presentation-editor.spec.ts`:

```ts
test('savings labels and actions are edited without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('tab', { name: 'Labels' }).click();
  await page.getByLabel('Label for position balance').fill('Savings balance');
  await page.getByLabel('Label for action 1').fill('Pay in');
  await page.getByLabel('Instalments can be fixed').selectOption('Default');
  await expect(page.getByLabel('Note')).toHaveValue('Labels: balance; Actions: changed Pay in');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 2');
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('row', { name: /balance Savings balance/ })).toBeVisible();
  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account name').fill('Relabelled savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await page.getByRole('button', { name: 'Open account' }).click();
  await expect(page.getByRole('button', { name: 'Pay in', exact: true })).toBeVisible();
  await expect(page.getByText('Savings balance').first()).toBeVisible();
});
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run** `bunx tsc --noEmit`, `bun test src`, `bunx playwright test --project chromium e2e/presentation-editor.spec.ts e2e/studio.spec.ts e2e/presentation.spec.ts` — PASS.
- [ ] **Step 5: Commit** "Edit labels, actions and screens in the Labels tab".
