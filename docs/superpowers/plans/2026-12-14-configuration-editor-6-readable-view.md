# Configuration editor 6 — readable configuration view Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The revision page's "Engine configuration" panel reads the whole engine configuration — names, schedules, transaction types, scheduled and triggered transactions, instalment, constraints, and the demo settings — without JSON.

**Architecture:** `src/lib/configuration-doc.ts` declares TypeScript types for the configuration (hand-written from the Rust model, because the OpenAPI schema types it as a free object) and a safe reader `asConfiguration(value)`. `src/lib/configuration-summary.ts` turns it into sentences and rows. `ConfigurationSummary` in `src/components/studio/presentation-summary.tsx` moves to its own `configuration-summary.tsx` and renders them.

**Tech Stack:** React 19, TypeScript, `bun test`, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-account-type-configuration-editor-design.md` (Readable revision view).

## Global Constraints

- The engine model (transaction-rules 0.3.1 `model.rs`): enums are PascalCase strings (`Credit|Debit|Set`, `StartOfDay|EndOfDay`, `Daily|Monthly|MonthEnd`, `NoEnd|EndDate|EndRepeats`, `NoAdjustment|NextWorkingDay|PreviousWorkingDay|ClosestWorkingDay|NextWorkingDayThisMonthOrPrevious`); decimals are strings; `rules` is `[Op, position][]`; optional members may be absent or `null` (`end_date_expression`, `number_of_repeats_expression`, `instalment`).
- Expressions are shown verbatim in `<code>`, never paraphrased.
- Names display as `Label (engine_name)` using the revision's `display` labels when there are any.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commands: `bun test src`, `bunx tsc --noEmit`, `bunx playwright test --project=chromium <files>` (use a temporary config with another port if 4317 is busy; delete it afterwards).

---

### Task 1: configuration types and summary

**Files:**
- Create: `src/lib/configuration-doc.ts`, `src/lib/configuration-summary.ts`
- Test: `src/lib/configuration-summary.test.ts`

**Interfaces — Produces:**
```ts
// configuration-doc.ts
export type Op = 'Credit' | 'Debit' | 'Set';
export type Timing = 'StartOfDay' | 'EndOfDay';
export type Frequency = 'Daily' | 'Monthly' | 'MonthEnd';
export type EndType = 'NoEnd' | 'EndDate' | 'EndRepeats';
export type Adjustment = 'NoAdjustment' | 'NextWorkingDay' | 'PreviousWorkingDay' | 'ClosestWorkingDay' | 'NextWorkingDayThisMonthOrPrevious';
export interface Rule { name: string; expression: string; reason: string }
export interface TransactionType { name: string; rules: [Op, string][]; maximum_precision: boolean; frozen?: boolean; internal?: boolean; validations?: Rule[] }
export interface ScheduleType { name: string; frequency: Frequency; end_type: EndType; business_day_adjustment?: Adjustment; calendar_names?: string[];
  interval_expression: string; start_date_expression: string; end_date_expression?: string | null; number_of_repeats_expression?: string | null }
export interface ScheduledTransaction { name: string; schedule: string; timing: Timing; transaction_type: string; amount_expression: string }
export interface TriggeredTransaction { name: string; trigger: string; generated: string; amount_expression: string }
export interface Instalment { timing: Timing; schedule: string; transaction_type: string; solve_for_zero_position: string; solve_for_date: string }
export interface RateTier { from: string; to: string; rate: string }
export interface RateType { name: string; tiers: Record<string, RateTier[]> }
export interface Configuration {
  name: string; positions: string[]; properties: string[]; dates: string[]; rates: RateType[];
  transaction_types: TransactionType[]; schedule_types: ScheduleType[]; scheduled_transactions: ScheduledTransaction[];
  triggered_transactions: TriggeredTransaction[]; instalment?: Instalment | null; version?: number; compatible_versions?: number[];
  max_back_value_days?: number; constraints?: Rule[]; replay_minimums?: Record<string, string>; calendars?: unknown[];
  [key: string]: unknown;
}
/** Fills missing lists with [] so readers never crash on a partial draft. */
export function asConfiguration(value: Record<string, unknown>): Configuration;

// configuration-summary.ts
export type NameLabel = (kind: 'position' | 'property' | 'date' | 'transaction', name: string) => string; // "Label (name)" or "name"
export function describeSchedule(schedule: ScheduleType): string;
export function describeRules(rules: [Op, string][], label: NameLabel): string;
export function describeInstalment(instalment: Instalment, label: NameLabel): string;
export function describeSettings(configuration: Configuration): string[];
```

Wording:
- `describeSchedule`: `<name>: <frequency> every <interval> from <start> <end>; <adjustment>.` where frequency+interval reads `daily every 1 day(s)` → use: Daily → `every <i> day(s)`, Monthly → `every <i> month(s)`, MonthEnd → `at month end every <i> month(s)`; `<i>`, `<start>`, `<end>` are expressions wrapped in backticks in the string (the component renders backtick spans as `<code>`); end: NoEnd → `with no end`, EndDate → ``until `<end_date_expression>` ``, EndRepeats → ``for `<number_of_repeats_expression>` occurrences``; adjustment: NoAdjustment → `no business-day adjustment`, others → `moved to the next working day` / `previous working day` / `closest working day` / `next working day in the month, else the previous one`, followed by ` using <calendar names joined by ", ">` when `calendar_names` is non-empty, else ` using the account's calendars`.
- `describeRules`: `Credit Outstanding principal (principal), Debit Accrued interest (accrued)`; `Set` reads `Set`.
- `describeInstalment`: ``Solves the `<transaction label>` amount on schedule <schedule> (<timing words>) so that <position label> reaches zero on <date label>.`` Timing words: StartOfDay → `start of day`, EndOfDay → `end of day`.
- `describeSettings`: lines only for present members — `Version 2; compatible with 1.`, `Postings may be back-valued up to 5 days.`, `Replay keeps balance at least 0.00.` (one line per minimum: `Replay keeps <position label> at least <value>.` — label via the plain name here), and `Calendars: <names>` when `calendars` has entries with names.

- [ ] **Step 1: Write the failing tests** (`bun:test`), using the fixtures read with `import mortgage from '../../engine/fixtures/mortgage.json'` (enable `resolveJsonModule` only if the tsconfig lacks it; if importing outside `src` is blocked by the tsconfig `include`, copy the needed fixture objects inline instead):

```ts
import { describe, expect, test } from 'bun:test';
import mortgageJson from '../../engine/fixtures/mortgage.json';
import { asConfiguration } from './configuration-doc';
import { describeInstalment, describeRules, describeSchedule, describeSettings } from './configuration-summary';

const mortgage = asConfiguration(mortgageJson as Record<string, unknown>);
const label = (_kind: string, name: string) => ({ principal: 'Outstanding principal (principal)', accrued: 'Accrued interest (accrued)' } as Record<string, string>)[name] ?? name;

describe('configuration summary', () => {
  test('schedules read as sentences with expressions as code', () => {
    expect(describeSchedule(mortgage.schedule_types[1])).toBe(
      'interest: every `1` month(s) from `account.start_date + months(1)` until `account.end_date`; no business-day adjustment.');
    expect(describeSchedule({ ...mortgage.schedule_types[0], business_day_adjustment: 'NextWorkingDay', calendar_names: ['uk'] })).toBe(
      'accrual: every `1` day(s) from `account.start_date` with no end; moved to the next working day using uk.');
    expect(describeSchedule({ ...mortgage.schedule_types[0], frequency: 'MonthEnd', end_type: 'EndRepeats', number_of_repeats_expression: '12',
      business_day_adjustment: 'ClosestWorkingDay' })).toBe(
      "accrual: at month end every `1` month(s) from `account.start_date` for `12` occurrences; moved to the closest working day using the account's calendars.");
  });
  test('rules and instalment', () => {
    expect(describeRules(mortgage.transaction_types[1].rules, label)).toBe(
      'Credit interest_capitalized, Debit Accrued interest (accrued), Credit Outstanding principal (principal)');
    expect(describeInstalment(mortgage.instalment!, label)).toBe(
      'Solves the `redemption` amount on schedule redemption (start of day) so that Outstanding principal (principal) reaches zero on end_date.');
  });
  test('settings list only what is set', () => {
    expect(describeSettings(mortgage)).toEqual([]);
    expect(describeSettings({ ...mortgage, version: 2, compatible_versions: [1], max_back_value_days: 5, replay_minimums: { principal: '0' } })).toEqual(
      ['Version 2; compatible with 1.', 'Postings may be back-valued up to 5 days.', 'Replay keeps principal at least 0.']);
  });
  test('asConfiguration fills missing lists', () => {
    const partial = asConfiguration({ name: 'x' });
    expect(partial.positions).toEqual([]);
    expect(partial.schedule_types).toEqual([]);
  });
});
```
(Check the mortgage fixture's actual instalment timing and transaction type before trusting the expected instalment string; correct the expectation to the fixture and note it in your report.)
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `bun test src`, `bunx tsc --noEmit` — PASS. **Step 5: Commit** "Summarise the engine configuration".

### Task 2: the Engine configuration panel

**Files:**
- Create: `src/components/studio/configuration-summary.tsx` (move `ConfigurationSummary` out of `presentation-summary.tsx`)
- Modify: `src/components/studio/presentation-summary.tsx`, `src/components/studio/account-type-revision.tsx`, `e2e/presentation-editor.spec.ts` (or a new `e2e/configuration-editor.spec.ts`)

Render, inside the existing `<section>` with `<h2>Engine configuration</h2>`:
1. **Names**: the four lists already shown (positions, properties, dates, transaction types) plus Rates (`interest` with a link "Edit rates" to `studioRatesPath(revision.product_revision)` when there are rate tables).
2. **Schedules** (`<h3>`): `<ul>` of `describeSchedule` sentences; text between backticks renders as `<code>`.
3. **Transaction types**: `<table>` caption `Transaction types` — columns Name (label + `<code>` name), Rules (`describeRules`), Precision (`Full` / `Rounded to cents`), Kind (`Frozen`, `Internal`, or `—`), Validations (each `name: <code>expression</code> — reason`).
4. **Scheduled transactions**: table caption `Scheduled transactions` — Name, Schedule, Timing (`Start of day`/`End of day`), Transaction type (label), Amount (`<code>`).
5. **Triggered transactions**: table caption `Triggered transactions` — Name, When (trigger label), Posts (generated label), Amount (`<code>`).
6. **Instalment**: a paragraph from `describeInstalment` (backticks → `<code>`), or nothing.
7. **Constraints**: table caption `Constraints` — Name, Expression (`<code>`), Reason; omitted when none.
8. **Settings**: `describeSettings` lines as a list, omitted when empty.

Labels: `NameLabel` built from `revision.display` (`positions`, `properties`, `dates`, `transaction_types`): `Label (name)` when the label differs from the name, else `name`.

- [ ] **Step 1: Write the failing e2e test**:
```ts
test('the mortgage configuration reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  const engine = panel(page, 'Engine configuration');
  await expect(engine).toContainText('interest: every 1 month(s) from account.start_date + months(1) until account.end_date; no business-day adjustment.');
  const scheduled = page.getByRole('table', { name: 'Scheduled transactions' });
  await expect(scheduled.getByRole('row', { name: /interestAccrued/ })).toContainText(
    'account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await expect(page.getByRole('table', { name: 'Transaction types' }).getByRole('row', { name: /interestCapitalized/ }))
    .toContainText('Debit Accrued interest (accrued)');
  await expect(engine).toContainText('reaches zero on');
});
```
(Read the mortgage fixture's scheduled transactions to confirm the interestAccrued amount text before relying on it.)
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `bunx tsc --noEmit`, `bun test src`, and the e2e specs `presentation-editor`, `studio` — PASS. **Step 5: Commit** "Read the engine configuration on the revision page".
