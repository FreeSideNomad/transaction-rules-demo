# Currency Display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show every money amount as `USD 1,000.00` (ISO code, never `$`), on one line with room for 15 integer digits, at most 6 decimals, right-aligned with tabular figures.

**Architecture:** One formatting module (`src/lib/account-money.ts`: `formatMoney`, `formatDecimal`), one component (`src/components/money.tsx`: `<Money>`), and CSS in `src/styles.css`. Every call site moves to them; a bun guard test forbids the old patterns. Spec: `docs/superpowers/specs/2026-12-14-currency-display-design.md`.

**Tech Stack:** React 19, TypeScript, Bun test (`bun test src`), Playwright Chromium (`bunx playwright test --project=chromium`), Vite.

## Global Constraints

- Format: `CODE` + U+00A0 + number, e.g. `USD 1,000.00`, `USD -1,000.00`, signed `USD +12.50`. Never `$`.
- Standard money: exactly 2 decimals. Full precision money: 2 to 6 decimals, trailing zeros past the 2nd trimmed. Nothing anywhere shows more than 6 decimals.
- Rounding: half away from zero (`roundingMode: 'halfExpand'`), applied to the decimal string (never `Number(...)`).
- Every money amount: right-aligned, `font-variant-numeric: tabular-nums`, `white-space: nowrap`.
- `USD -999,999,999,999,999.00` must fit on one line in an overview tile at desktop and at 375 px.
- Do not touch `*.presentation.json`, `engine/src/presentation/`, the studio recipe editor's opening logic, or calendar code (other sessions own them).
- Playwright's `toHaveText`/`toContainText`/`getByText` normalise U+00A0 to a space, so e2e strings may be written `USD 1,000.00`. Bun unit tests must use ` `.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Formatter

**Files:**
- Modify: `src/lib/account-money.ts`
- Create: `src/lib/account-money.test.ts`

**Interfaces:**
- Produces:
  - `formatMoney(amount: string, currency?: string, options?: { precision?: 'standard' | 'full'; signed?: boolean }): string`
  - `formatDecimal(value: string, maxDecimals?: number): string` (default 6; no grouping change: uses `en-US` grouping, min 0 decimals)
  - keeps `normalizeDecimal`, `accountCurrencies` unchanged.
  - Leaves `formatAccountAmount` / `formatPreciseAmount` in place for now (Task 2 deletes them).

- [ ] **Step 1: Write the failing tests** in `src/lib/account-money.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { formatDecimal, formatMoney } from './account-money';

const nb = ' ';

describe('formatMoney', () => {
  test('prefixes the ISO code, not a symbol', () => expect(formatMoney('1000', 'USD')).toBe(`USD${nb}1,000.00`));
  test('defaults to USD', () => expect(formatMoney('5')).toBe(`USD${nb}5.00`));
  test('upper-cases the code', () => expect(formatMoney('5', 'eur')).toBe(`EUR${nb}5.00`));
  test('groups 15 integer digits', () =>
    expect(formatMoney('-999999999999999', 'USD')).toBe(`USD${nb}-999,999,999,999,999.00`));
  test('keeps digits beyond float precision', () =>
    expect(formatMoney('123456789012345.67', 'USD')).toBe(`USD${nb}123,456,789,012,345.67`));
  test('puts the sign on the number', () => expect(formatMoney('-12.5', 'CAD')).toBe(`CAD${nb}-12.50`));
  test('rounds standard amounts half away from zero to cents', () => {
    expect(formatMoney('12.345', 'USD')).toBe(`USD${nb}12.35`);
    expect(formatMoney('-12.345', 'USD')).toBe(`USD${nb}-12.35`);
  });
  test('shows negative zero as zero', () => expect(formatMoney('-0.001', 'USD')).toBe(`USD${nb}0.00`));
  test('full precision keeps at least 2 decimals', () =>
    expect(formatMoney('4.5', 'USD', { precision: 'full' })).toBe(`USD${nb}4.50`));
  test('full precision trims trailing zeros past the 2nd decimal', () =>
    expect(formatMoney('4.501200', 'USD', { precision: 'full' })).toBe(`USD${nb}4.5012`));
  test('full precision caps at 6 decimals, rounding half away from zero', () => {
    expect(formatMoney('0.1234565', 'USD', { precision: 'full' })).toBe(`USD${nb}0.123457`);
    expect(formatMoney('-0.0000005', 'USD', { precision: 'full' })).toBe(`USD${nb}-0.000001`);
    expect(formatMoney('1.123456789012', 'USD', { precision: 'full' })).toBe(`USD${nb}1.123457`);
  });
  test('signed marks positives and leaves zero unmarked', () => {
    expect(formatMoney('12.5', 'USD', { signed: true })).toBe(`USD${nb}+12.50`);
    expect(formatMoney('-3', 'USD', { signed: true })).toBe(`USD${nb}-3.00`);
    expect(formatMoney('0', 'USD', { signed: true })).toBe(`USD${nb}0.00`);
  });
  test('never contains a dollar sign', () => expect(formatMoney('1', 'USD')).not.toContain('$'));
});

describe('formatDecimal', () => {
  test('caps at 6 decimals', () => expect(formatDecimal('0.12345678')).toBe('0.123457'));
  test('keeps short values as they are', () => expect(formatDecimal('5.25')).toBe('5.25'));
  test('honours a smaller cap', () => expect(formatDecimal('1.23456', 2)).toBe('1.23'));
  test('groups thousands', () => expect(formatDecimal('1234567.5')).toBe('1,234,567.5'));
});
```

- [ ] **Step 2: Run, expect failure:** `bun test src/lib/account-money.test.ts` → FAIL (`formatMoney` not exported).

- [ ] **Step 3: Implement** in `src/lib/account-money.ts` (add above the existing functions):

```ts
const NBSP = ' ';

type MoneyOptions = { precision?: 'standard' | 'full'; signed?: boolean };

/** Money as `CODE 1,234.56`: the ISO code, a no-break space, then the signed number. At most 6 decimals. */
export function formatMoney(amount: string, currency = 'USD', options: MoneyOptions = {}) {
  const full = options.precision === 'full';
  const number = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: full ? 6 : 2,
    roundingMode: 'halfExpand',
    signDisplay: options.signed ? 'exceptZero' : 'negative',
  // Intl accepts decimal strings without converting their digits to a binary float.
  } as Intl.NumberFormatOptions).format(amount as unknown as number);
  return currency.toUpperCase() + NBSP + number;
}

/** A plain decimal, grouped, with at most `maxDecimals` (6) decimals. */
export function formatDecimal(value: string, maxDecimals = 6) {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxDecimals, roundingMode: 'halfExpand',
  } as Intl.NumberFormatOptions).format(value as unknown as number);
}
```

  If `signDisplay: 'negative'` is rejected by Bun's Intl, use `'auto'` and strip a leading `-` when the formatted number is all zeros (`/^-0(\.0+)?$/`). Verify the `-0.001` test either way.

- [ ] **Step 4: Run, expect pass:** `bun test src/lib/account-money.test.ts` → all pass. Also `bunx tsc --noEmit` passes.

- [ ] **Step 5: Commit** `git add src/lib/account-money.ts src/lib/account-money.test.ts && git commit -m "Format money as an ISO code amount with at most 6 decimals"` (plus Co-Authored-By trailer).

---

### Task 2: Move every call site to the formatter, add `<Money>`, CSS and the guard

**Files:**
- Create: `src/components/money.tsx`, `src/lib/money-guard.test.ts`
- Modify: `src/lib/account-money.ts` (delete `formatAccountAmount`, `formatPreciseAmount`), `src/lib/position-amount.ts`, `src/lib/position-amount.test.ts`, `src/lib/presentation.ts` (`formatUnitValue`), `src/lib/comparison.ts` + `src/lib/comparison.test.ts` (`signedDifference`), `src/main.tsx` (Accounts list), `src/components/configured-accounts.tsx`, `src/components/account-comparison.tsx`, `src/components/studio/revision-comparison.tsx`, `src/components/account-actions.tsx`, `src/components/opening-form.tsx`, `src/styles.css`, and any other file `grep -rn "formatAccountAmount\|formatPreciseAmount" src` lists.

**Interfaces:**
- Consumes: `formatMoney`, `formatDecimal` from Task 1.
- Produces:
  - `export function Money({ amount, currency, precision, signed }: { amount: string; currency?: string; precision?: 'standard' | 'full'; signed?: boolean })` → `<span className="money">{formatMoney(...)}</span>`
  - `formatPositionAmount(display, name, amount, currency, fullPrecision): string` keeps its signature. New rules: not full precision → `formatMoney(amount, currency)`; full precision and unit `currency` or no unit/unknown position → `formatMoney(amount, currency, { precision: 'full' })`; full precision with another unit → `formatDecimal(amount)`.
  - `signedDifference(difference: string | null, format: (amount: string, signed: boolean) => string)`: returns `'—'` for null, else `format(difference, true)` (no `+` prefixing; the formatter signs).
  - CSS classes `.money`, `.numeric-input`.

- [ ] **Step 1: Write failing tests.**

  Replace the body of `src/lib/position-amount.test.ts` `describe` with:

```ts
const nb = ' ';
describe('formatPositionAmount', () => {
  test('rounds a currency position to cents', () =>
    expect(formatPositionAmount(display, 'interest', '12.3456', 'USD', false)).toBe(`USD${nb}12.35`));
  test('shows an unrounded currency position with up to 6 decimals', () =>
    expect(formatPositionAmount(display, 'interest', '12.34567891', 'USD', true)).toBe(`USD${nb}12.345679`));
  test('shows a non-currency unit as money when rounded', () =>
    expect(formatPositionAmount(display, 'rate', '0.045', 'USD', false)).toBe(`USD${nb}0.05`));
  test('shows an unrounded non-currency position as a capped decimal', () =>
    expect(formatPositionAmount(display, 'rate', '0.045123456', 'USD', true)).toBe('0.045123'));
  test('shows an unknown or unit-less position as money', () => {
    expect(formatPositionAmount(display, 'plain', '5', 'USD', false)).toBe(`USD${nb}5.00`);
    expect(formatPositionAmount(display, 'plain', '5.123456', 'USD', true)).toBe(`USD${nb}5.123456`);
    expect(formatPositionAmount(display, 'missing', '5', 'USD', false)).toBe(`USD${nb}5.00`);
  });
});
```

  In `src/lib/comparison.test.ts` replace the `signedDifference` block's helper and expectations:

```ts
  const money = (amount: string, signed: boolean) => formatMoney(amount, 'USD', { signed });
  test('marks positive differences', () => expect(signedDifference('12.5', money)).toBe('USD +12.50'));
  test('leaves negative and zero differences unmarked', () => {
    expect(signedDifference('-3', money)).toBe('USD -3.00');
    expect(signedDifference('0.00', money)).toBe('USD 0.00');
  });
```
  (import `formatMoney` from `./account-money`.)

  Create `src/lib/unit-value.test.ts`:

```ts
import { expect, test } from 'bun:test';
import { formatUnitValue } from './presentation';
test('currency unit values use the code', () => expect(formatUnitValue('1500', 'currency', 'USD')).toBe('USD 1,500.00'));
test('rates never show more than 6 decimals', () => expect(formatUnitValue('0.0412345678', 'rate', 'USD')).toBe('4.123457%'));
test('percent values never show more than 6 decimals', () => expect(formatUnitValue('1.12345678', 'percent', 'USD')).toBe('1.123457%'));
```
  (Check how `hundredfold` currently renders `0.045` → `4.5%`; keep that output for short rates: run the existing presentation tests to confirm nothing else changes.)

  Create `src/lib/money-guard.test.ts`:

```ts
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !path.endsWith('schema.d.ts') ? [path] : [];
  });
}

const rules: [string, RegExp][] = [
  ['currency style formatting', /style:\s*['"]currency['"]/],
  ['Intl.NumberFormat outside account-money.ts', /Intl\.NumberFormat/],
  ['toFixed', /\.toFixed\(/],
  ['a dollar sign before an amount', /['"`]\$['"`]|['"`]\$\d|`\$\$\{/],
  ['the removed formatters', /formatAccountAmount|formatPreciseAmount/],
];

test('money is formatted only through account-money.ts', () => {
  const offences = sources(join(import.meta.dir, '..')).flatMap(path => {
    const text = readFileSync(path, 'utf8');
    return rules.filter(([name, pattern]) =>
      pattern.test(text) && !(path.endsWith('account-money.ts') && name.startsWith('Intl'))).map(([name]) => `${path}: ${name}`);
  });
  expect(offences).toEqual([]);
});
```

- [ ] **Step 2: Run, expect failure:** `bun test src` → the new/changed tests fail (old `$` output, guard lists call sites).

- [ ] **Step 3: Implement.**
  1. `src/components/money.tsx`:
     ```tsx
     import { formatMoney } from '../lib/account-money';

     /** A money amount: ISO code and number on one line, in tabular figures. */
     export function Money({ amount, currency, precision, signed }: {
       amount: string; currency?: string; precision?: 'standard' | 'full'; signed?: boolean;
     }) {
       return <span className="money">{formatMoney(amount, currency, { precision, signed })}</span>;
     }
     ```
  2. `src/lib/position-amount.ts` implements the rules in Interfaces with `formatMoney`/`formatDecimal`.
  3. `src/lib/presentation.ts` `formatUnitValue`: `currency` → `formatMoney(value, currency)`; `rate` → `formatDecimal(percent) + '%'` where `percent` is the `hundredfold` result (fall back to `formatDecimal(value)`); `percent` → `formatDecimal(value) + '%'`; `number` / default → `formatDecimal(value)` only when `value` parses as a decimal (`/^-?\d+(\.\d+)?$/`), else unchanged; years/months/days unchanged.
  4. `src/lib/comparison.ts` `signedDifference` per Interfaces; update its callers (`grep -rn signedDifference src`) to pass `(amount, signed) => formatMoney(amount, currency, { signed })` or the position-aware equivalent.
  5. Replace every `formatAccountAmount(x, c)` with `formatMoney(x, c)`, and `formatAccountAmount(x, c, fullPrecision)` with `formatMoney(x, c, { precision: fullPrecision ? 'full' : 'standard' })`. In `configured-accounts.tsx` posting table, a running column uses `formatPositionAmount(display, position.name, amount, currency, position.fullPrecision)`. Where the amount is rendered alone in JSX (`<strong>`, `<td>`, `<dd>`), wrap with `<Money …/>` or put the formatted string inside `<span className="money">`; string concatenations (labels, `Previously … · Recalculated …` details, the forecast `<p>` sentence) keep `formatMoney` strings — the no-break space keeps code and number together. The forecast sentence's three amounts: wrap each in `<Money>`.
     `PositionSummary` tiles: `<strong className="money">`.
     Accounts list (`src/main.tsx` ~line 122): `formatMoney(...)`; the cell already has `className="numeric"`.
  6. Delete `formatAccountAmount` and `formatPreciseAmount` from `account-money.ts`.
  7. Inputs: in `account-actions.tsx` add `className={unit === currency || input.name === 'amount' ? 'numeric-input' : undefined}` to the `<input>`; in `opening-form.tsx` add `className="numeric-input"` when the field's unit is `currency` (the `unit` variable there holds the currency code for currency fields — read the lines above line 40 to confirm the condition).
  8. `src/styles.css`:
     ```css
     .money { white-space: nowrap; font-variant-numeric: tabular-nums; }
     .numeric { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
     .numeric-input { text-align: right; font-variant-numeric: tabular-nums; }
     .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-bottom: 17px; }
     .metrics section { min-width: 0; padding: 14px 17px; container-type: inline-size; }
     .metrics strong { display: block; text-align: right; white-space: nowrap; font: 600 clamp(14px, 6.5cqi, 30px)/1.25 ui-monospace, monospace; letter-spacing: -.05em; font-variant-numeric: tabular-nums; }
     ```
     (edit the existing rules at lines ~88–92 and ~114; keep `.metrics span` as is). At ≤ 375 px, the `260px` minimum must not exceed the panel: use `minmax(min(260px, 100%), 1fr)`.
     Also right-align `dd` values that are money: `.posting-facts dd .money` needs no change if the `dd` itself is not right-aligned — add `.posting-facts dd:has(> .money) { text-align: right; }`.

- [ ] **Step 4: Run:** `bun test src` → all pass (guard reports `[]`); `bunx tsc --noEmit` passes.

- [ ] **Step 5: Commit** all touched files: `"Show every money amount through one formatter and component"` (+ trailer).

---

### Task 3: End-to-end tests

**Files:**
- Create: `e2e/currency-display.spec.ts`
- Modify: `e2e/catalog.spec.ts`, `e2e/configuration-editor.spec.ts`, `e2e/credit-card.spec.ts`, `e2e/offline.spec.ts`, `e2e/presentation.spec.ts`, `e2e/smoke.spec.ts` (every `$`-amount assertion)

**Interfaces:**
- Consumes: the rendered output of Task 2: tiles are `.metrics section strong.money`; table money cells `td.numeric`; headers `th.numeric`; Accounts list amount `td.numeric`.

- [ ] **Step 1: Update existing assertions.** For each match of `grep -n '\$[0-9-]' e2e/*.ts`, change `$1,000.00` → `USD 1,000.00`, `-$5.00` → `USD -5.00`, `+$12.50` → `USD +12.50`. Regexes like `/\$[\d,]+\.\d\d/` become `/USD [\d,]+\.\d\d/` (Playwright normalises U+00A0 to a space for text matchers; for `textContent()` comparisons use `\s`). Full-precision values that used to print all decimals now print at most 6.
- [ ] **Step 2: Write `e2e/currency-display.spec.ts`.** Read `e2e/credit-card.spec.ts` first for how it opens the app and the credit-card account (`#/accounts/detail/credit-card`) and waits for it to load; reuse its helpers/pattern. Tests:
  1. Credit-card overview: every `.metrics section strong` matches `/^USD -?[\d,]+\.\d{2,6}$/` (after replacing U+00A0 with a space), has computed `text-align` `right` and `white-space` `nowrap`, and its `scrollWidth <= clientWidth` and `getBoundingClientRect().height` < 1.6 × computed line height (one line). The Purchases tile reads `USD 1,000.00`.
  2. Same page: set the first tile's text to `USD -999,999,999,999,999.00` via `evaluate`, then assert `scrollWidth <= clientWidth` and one line; repeat after `page.setViewportSize({ width: 375, height: 812 })`.
  3. Accounts list (`#/accounts`): the credit-card row's amount cell (`td.numeric`) text starts with `USD ` and has computed `text-align: right` and `font-variant-numeric` containing `tabular-nums`.
  4. Credit-card History postings table: the `th.numeric` amount header and its `td.numeric` cells have `text-align: right`; no visible text on the page contains `$` followed by a digit (`expect(page.locator('body')).not.toContainText(/\$\d/)`).
- [ ] **Step 3: Run** `bunx playwright test --project=chromium` → all pass (≈ several minutes; run in background). Fix any failures by correcting assertions only where the new format is the intended output; anything else is a Task 2 bug to fix.
- [ ] **Step 4: Commit** `"Pin ISO-code money display in end-to-end tests"` (+ trailer).
