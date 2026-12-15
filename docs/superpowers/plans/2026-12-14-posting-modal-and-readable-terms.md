# Posting modal and readable Terms — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Post transactions through an accessible modal dialog, and render the Terms tab (and the Studio readable configuration lists) as headed, grouped label/value sections.

**Architecture:** A shadcn-style `ui/dialog.tsx` over Radix `Dialog` (from the existing `radix-ui` package) hosts a new `PostingDialog` for every `post`-kind action. A small `term-list.tsx` component set (section, group, row, badge) replaces the `A · B · C` strings on the Terms tab. Pure helpers (`ruleLabel`, `groupRules`) live in `src/lib/presentation.ts` and are unit-tested with `bun test`.

**Tech Stack:** React 19, TypeScript, Tailwind 4 + `src/styles.css`, `radix-ui` 1.x, Playwright (Chromium gate), `bun test`.

Spec: `docs/superpowers/specs/2026-12-14-posting-modal-and-readable-terms-design.md`.

## Global Constraints

- No new npm dependencies. Use `import { Dialog } from 'radix-ui'` (umbrella package already installed; `DropdownMenu` and `Slot` are already imported the same way).
- No new money formatter. Money goes through `formatAccountAmount` / `formatUnitValue` (`src/lib/account-money.ts`, `src/lib/presentation.ts`). A parallel session is changing their output to `USD 1,000.00`; new tests must NOT assert money strings (assert headings, counts, labels, dates, roles instead).
- Do not touch `engine/src/presentation/`, opening recipes, the studio recipe editor, or calendar code/fixtures (other sessions own them).
- Values are right-aligned (`numeric` class / `text-align: right`, tabular figures).
- Must fit 375 px: `document.documentElement.scrollWidth - innerWidth <= 0`.
- Commands: unit `bun test src`; types `bunx tsc --noEmit`; e2e Chromium `bunx playwright test --project chromium [file]` (builds the app itself, ~3 min first time; run in background if long). Rust: `cargo test --manifest-path engine/Cargo.toml` (not expected to change).
- Commit messages: plain sentence subject, end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never force-push; never push (the controller pushes).

---

### Task 1: Rule labels and grouping helpers

**Files:**
- Modify: `src/lib/presentation.ts`
- Test: `src/lib/presentation-rules.test.ts` (create)

**Interfaces:**
- Produces:
  - `export type RuleKind = 'schedule' | 'scheduled_transaction' | 'trigger' | 'rate'`
  - `export const ruleKindTitles: Record<RuleKind, string>` = `{ schedule: 'Schedules', scheduled_transaction: 'Scheduled transactions', trigger: 'Triggers', rate: 'Rates' }`
  - `export function ruleLabel(display: Display, name: string): string` — strips a leading `account:`; returns the label of the first of `transaction_types`, `properties`, `positions`, `dates` whose `name` equals it; else `displayModelName(name)`.
  - `export function sourceLabel(source: string): string` — `'product'`→`'Product'`, `'account'`/`'account_override'`/anything starting with `account` → `'Account override'`, else `displayModelName(source)`.
  - `export function groupRules<T extends { kind: string }>(rules: T[]): { kind: RuleKind; title: string; rules: T[] }[]` — groups in the fixed order schedule, scheduled_transaction, trigger, rate; omits empty groups; keeps input order within a group.

- [ ] **Step 1: Write the failing test** `src/lib/presentation-rules.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { groupRules, ruleLabel, sourceLabel } from './presentation';
import type { Display } from './presentation';

const display = {
  transaction_types: [{ name: 'late_fee', label: 'Late fee charged' }],
  properties: [{ name: 'credit_limit', label: 'Credit limit' }],
  positions: [], dates: [],
} as unknown as Display;

describe('ruleLabel', () => {
  test('uses a presentation label for the same name', () => {
    expect(ruleLabel(display, 'late_fee')).toBe('Late fee charged');
    expect(ruleLabel(display, 'account:late_fee')).toBe('Late fee charged');
  });
  test('humanises an id without a label', () => {
    expect(ruleLabel(display, 'accrue_purch')).toBe('Accrue purch');
  });
});

test('sourceLabel', () => {
  expect(sourceLabel('product')).toBe('Product');
  expect(sourceLabel('account')).toBe('Account override');
});

test('groupRules keeps a fixed kind order and drops empty kinds', () => {
  const groups = groupRules([
    { kind: 'rate', name: 'a' }, { kind: 'schedule', name: 'b' }, { kind: 'schedule', name: 'c' },
  ]);
  expect(groups.map(group => [group.title, group.rules.length])).toEqual([['Schedules', 2], ['Rates', 1]]);
});
```

- [ ] **Step 2:** Run `bun test src/lib/presentation-rules.test.ts` — expect FAIL (exports missing). First check the real `source` values the backend sends: `grep -rn "source" src/api/*.rs backend 2>/dev/null | grep -i "product\|account" | head` or inspect `api/openapi.yaml` `AccountTerms.rules.source`; adapt `sourceLabel` to the actual values while keeping the test's two cases true (add a case per real value).
- [ ] **Step 3: Implement** in `src/lib/presentation.ts` (import `displayModelName` from `./model-name`):

```ts
export type RuleKind = 'schedule' | 'scheduled_transaction' | 'trigger' | 'rate';
export const ruleKindTitles: Record<RuleKind, string> = {
  schedule: 'Schedules', scheduled_transaction: 'Scheduled transactions', trigger: 'Triggers', rate: 'Rates',
};
const ruleKindOrder = Object.keys(ruleKindTitles) as RuleKind[];

/** A presentation label when one names the same thing, else the humanised id. Rules have no labels of their own. */
export function ruleLabel(display: Display, name: string): string {
  const bare = name.replace(/^account:/, '');
  for (const list of [display.transaction_types, display.properties, display.positions, display.dates]) {
    const found = list.find(item => item.name === bare);
    if (found) return found.label;
  }
  return displayModelName(bare);
}

export const sourceLabel = (source: string) =>
  source === 'product' ? 'Product' : source.startsWith('account') ? 'Account override' : displayModelName(source);

export function groupRules<T extends { kind: string }>(rules: T[]) {
  return ruleKindOrder.flatMap(kind => {
    const matching = rules.filter(rule => rule.kind === kind);
    return matching.length ? [{ kind, title: ruleKindTitles[kind], rules: matching }] : [];
  });
}
```

- [ ] **Step 4:** `bun test src` and `bunx tsc --noEmit` pass.
- [ ] **Step 5:** Commit "Label and group resolved rules for the Terms tab".

---

### Task 2: Term list components and the readable Terms tab

**Files:**
- Create: `src/components/term-list.tsx`
- Modify: `src/components/configured-accounts.tsx` (Terms panel body, currently lines ~450–468)
- Modify: `src/components/effective-terms.tsx`
- Modify: `src/styles.css` (append term-list styles)
- Create: `e2e/terms.spec.ts`
- Modify: existing e2e that read the old strings: `e2e/presentation.spec.ts` (`'Bonus margin · 1.25%'`, the `/^\d{4}-\d{2}-\d{2} · .../` list items), `e2e/credit-card.spec.ts` (`'Account overrides'` heading), plus anything `grep -rn " · \|Account overrides\|Resolved rules\|Effective rates" e2e` finds that targets the Terms tab.

**Interfaces:**
- Consumes: `ruleLabel`, `sourceLabel`, `groupRules` from Task 1.
- Produces (`src/components/term-list.tsx`):
  - `TermSection({ title, count?, children, actions? })` → `<section className="term-section" aria-labelledby={id}><h3 id={id}>{title}{count !== undefined && <span className="term-count"> ({count})</span>}</h3>…</section>` (use `useId`).
  - `TermGroup({ title, count, children })` → `<div className="term-group"><h4>{title} <span className="term-count">({count})</span></h4>{children}</div>`. Accessible name is e.g. `Schedules (3)`.
  - `TermList({ children })` → `<dl className="term-list">`.
  - `TermRow({ name, badges?, value?, numeric? })` → `<div className="term-row"><dt>{name}</dt>{badges && <dd className="term-badges">{badges}</dd>}{value !== undefined && <dd className={numeric ? 'term-value numeric' : 'term-value'}>{value}</dd>}</div>`.
  - `Badge({ children, tone?: 'muted' | 'positive' })` → `<span className={'badge badge-' + (tone ?? 'muted')}>`.

- [ ] **Step 1: Write the failing e2e** `e2e/terms.spec.ts`:

```ts
import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('the Terms tab has headed sections and rules grouped by kind with counts', async ({ page }) => {
  await page.goto('#/accounts/credit-card/terms');
  const terms = panel(page, 'Account terms');
  for (const name of ['Account properties', 'Resolved rules', 'Effective rates']) {
    await expect(terms.getByRole('heading', { name, level: 3 })).toBeVisible();
  }
  for (const name of [/^Schedules \(\d+\)$/, /^Scheduled transactions \(\d+\)$/, /^Triggers \(\d+\)$/, /^Rates \(\d+\)$/]) {
    await expect(terms.getByRole('heading', { name, level: 4 })).toBeVisible();
  }
  // Counts add up to the rows listed under Resolved rules.
  const rules = terms.locator('section.term-section').filter({ has: page.getByRole('heading', { name: 'Resolved rules' }) });
  const headings = await rules.getByRole('heading', { level: 4 }).allTextContents();
  const total = headings.reduce((sum, text) => sum + Number(/\((\d+)\)/.exec(text)![1]), 0);
  await expect(rules.locator('.term-row')).toHaveCount(total);
  await expect(rules.locator('.term-row').first().locator('.badge')).toHaveText('Product');
  // No "A · B · C" lines remain in the rules.
  await expect(rules.getByText(' · ')).toHaveCount(0);

  // A property row still expands to its timeline.
  const limit = terms.locator('details').filter({ hasText: 'Credit limit' });
  await limit.locator('summary').click();
  await expect(limit.locator('li').first()).toContainText('2027-');
});
```
Check the real seeded dates with the page before fixing the last assertion; adjust only the date literal.

- [ ] **Step 2:** `bunx playwright test --project chromium e2e/terms.spec.ts` → FAIL (no headings).
- [ ] **Step 3: Implement `term-list.tsx`** exactly per the Interfaces block.
- [ ] **Step 4: Rewrite the Terms panel body** in `configured-accounts.tsx` (replace the `{terms && <div className="panel-body">…</div>}` block):

```tsx
{terms && <div className="panel-body terms-body">
  <TermSection title="Account properties">
    <div className="term-details">{terms.properties.map(property => {
      const unit = display.properties.find(item => item.name === property.name)?.unit;
      const shown = (value: string) => formatUnitValue(value, unit, snapshot.currency);
      return <details key={property.name} className="term-detail">
        <summary><span className="term-name">{propertyLabel(display, property.name)}</span>
          <span className="term-value numeric">{property.active ? shown(property.active.value) : '—'}</span></summary>
        <dl className="term-list term-timeline">{property.timeline.map(value => <div className="term-row" key={value.effectiveFrom}>
          <dt>From <span className="date-text">{value.effectiveFrom}</span></dt>
          <dd className="term-value numeric">{shown(value.value)}</dd>
        </div>)}</dl>
      </details>;
    })}</div>
  </TermSection>
  {terms.overrides.length > 0 && <TermSection title="Overrides" count={terms.overrides.length}><TermList>
    {terms.overrides.map(rule => <TermRow key={rule.id} name={ruleLabel(display, rule.name)}
      badges={<><Badge>{displayModelName(rule.kind)}</Badge>
        <Badge tone={rule.active ? 'positive' : 'muted'}>{rule.active ? 'In effect' : 'Outside effective period'}</Badge></>}
      value={<span className="date-text">{rule.to ? rule.from + ' to ' + rule.to + ' (exclusive)' : 'From ' + rule.from + ' onward'}</span>} />)}
  </TermList></TermSection>}
  <TermSection title="Resolved rules" count={terms.rules.length}>
    {groupRules(terms.rules).map(group => <TermGroup key={group.kind} title={group.title} count={group.rules.length}>
      <TermList>{group.rules.map(rule => <TermRow key={rule.kind + ':' + rule.name}
        name={ruleLabel(display, rule.name)} badges={<Badge>{sourceLabel(rule.source)}</Badge>} />)}</TermList>
    </TermGroup>)}
  </TermSection>
  <EffectiveTerms terms={terms} display={display} />
</div>}
```
Note the property timeline changes from `<ul><li>` to `<dl>` rows: update the Step 1 test's last assertion to `limit.locator('.term-row').first()` accordingly, and update `e2e/presentation.spec.ts` (`'Bonus margin · 1.25%'` → locate `details` filtered by `hasText: 'Bonus margin'` and assert its `.term-value` contains `1.25%`; the timeline assertion becomes the `.term-row` texts, e.g. `toHaveText([/2027-01-01.*0%/, /2027-01-04.*1\.25%/])`).

- [ ] **Step 5: `effective-terms.tsx`** — add a `display: Display` prop; wrap rates in `<TermSection title="Effective rates" count={effectiveRates.length}>`; each rate becomes `<TermGroup>`-like header: `<div className="term-group"><h4>{ruleLabel(display, rate.name)} <Badge>{sourceLabel(rate.source)}</Badge></h4>…table…</div>` (no count for rates); right-align the Rate column (already `numeric`). Calendar bindings: wrap in `<TermSection title="Calendar bindings">`, keep the table, render `calendars.registered` as `TermList` rows: name = `displayModelName(calendar.name)`, badges = `Fixture data` badge when `name.endsWith('_fixture')`, value = `{holidays} holiday(s)` + `· from–to` dates. Grep e2e for the old `· Fixture data` / `holidays` strings and update those assertions to the new structure.
- [ ] **Step 6: CSS** appended to `src/styles.css`:

```css
.terms-body { display: grid; gap: 28px; }
.term-section > h3 { font-size: 15px; font-weight: 760; margin: 0 0 10px; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
.term-count { color: var(--muted); font-weight: 600; }
.term-group { margin-top: 14px; }
.term-group > h4 { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: var(--ink); margin: 0 0 6px; }
.term-list { margin: 0; display: grid; }
.term-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, auto); align-items: center; gap: 4px 12px; padding: 7px 0; border-bottom: 1px solid #e4ecf4; }
.term-row:last-child { border-bottom: 0; }
.term-row dt { font-weight: 650; min-width: 0; overflow-wrap: anywhere; }
.term-row dd { margin: 0; }
.term-badges { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.term-value { text-align: right; font-variant-numeric: tabular-nums; }
.badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; line-height: 18px; white-space: nowrap; }
.badge-muted { background: var(--sidebar); color: var(--muted); }
.badge-positive { background: #dcefe3; color: #1f5f3a; }
.term-details { display: grid; }
.term-detail { border-bottom: 1px solid #e4ecf4; }
.term-detail > summary { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; cursor: pointer; }
.term-detail > summary .term-name { font-weight: 650; }
.term-timeline { padding: 0 0 8px 18px; }
@media (max-width: 480px) {
  .term-row { grid-template-columns: minmax(0, 1fr) auto; }
  .term-row .term-badges { grid-column: 1 / -1; grid-row: 2; justify-content: flex-start; }
}
```
- [ ] **Step 7:** Run `bunx tsc --noEmit`, `bun test src`, then `bunx playwright test --project chromium e2e/terms.spec.ts e2e/presentation.spec.ts e2e/credit-card.spec.ts e2e/narrow.spec.ts` — all PASS. Add `{ path: '#/accounts/detail/credit-card/terms', ready: 'Revolving card' }` to the `pages` list in `e2e/narrow.spec.ts` (check the actual route: the accounts detail hash used elsewhere in e2e, e.g. `#/accounts/credit-card/terms`) and make it pass.
- [ ] **Step 8:** Commit "Give the Terms tab headed sections, grouped rules and label-value rows".

---


> Tasks 3–6 replace the original Tasks 3–4 after the spec addendum (section 3): every state-changing
> action opens the shared `ActionDialog`.

### Task 3: Dialog primitive, ActionDialog, and every non-override account action in it

**Files:**
- Create: `src/components/ui/dialog.tsx`, `src/components/action-dialog.tsx`, `src/components/account-action-dialog.tsx`, `src/components/posting-table.tsx`
- Create: `src/lib/action-summary.ts`, `src/lib/action-summary.test.ts`
- Modify: `src/components/configured-accounts.tsx` (move `PagedRows` + `PostingTable` to `posting-table.tsx` and import them; remove the inline editor `<section>` for non-override actions and the inline Preview `<section>` for them; render `AccountActionDialog` instead)
- Modify: `src/styles.css` (dialog styles)
- Modify: `e2e/fixtures.ts` (helpers), every e2e that uses an inline editor for post/advance/forecast/solve/property/date (`grep -rln "Apply preview\|panel(page, 'Preview')" e2e`), Create: `e2e/action-dialog.spec.ts`

**Interfaces:**
- `ui/dialog.tsx` exports `Dialog` (= Radix `Dialog.Root`), `DialogClose`, `DialogContent` (Portal + `Overlay.dialog-overlay` + `Content.dialog-content`), `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogBody`, `DialogFooter`:

```tsx
import * as React from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cn } from '../../lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;
export function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="dialog-overlay" />
    <DialogPrimitive.Content className={cn('dialog-content', className)} {...props}>{children}</DialogPrimitive.Content>
  </DialogPrimitive.Portal>;
}
export const DialogHeader = ({ className, ...props }: React.ComponentProps<'div'>) => <div className={cn('dialog-header', className)} {...props} />;
export const DialogBody = ({ className, ...props }: React.ComponentProps<'div'>) => <div className={cn('dialog-body', className)} {...props} />;
export const DialogFooter = ({ className, ...props }: React.ComponentProps<'div'>) => <div className={cn('dialog-footer', className)} {...props} />;
export const DialogTitle = ({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) =>
  <DialogPrimitive.Title className={cn('dialog-title', className)} {...props} />;
export const DialogDescription = ({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) =>
  <DialogPrimitive.Description className={cn('dialog-description', className)} {...props} />;
```

- `action-dialog.tsx` — the one shell every state-changing action uses (Tasks 4–5 reuse it):

```tsx
export function ActionDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;    // false on Cancel / Escape; callers also close on success
  title: string;
  summary: ReactNode;                       // one line: what will happen, from the current inputs
  children?: ReactNode;                     // inputs, preview results
  error?: string;                           // shown as <p className="notice error" role="alert"> inside the body
  busy?: boolean;                           // disables every button
  primary?: { label: string; form?: string; onClick?: () => void; variant?: 'default' | 'destructive' };  // omitted → only a Close button
  secondary?: { label: string; onClick: () => void };   // e.g. Preview
  initialFocus?: 'first-field' | 'primary'; // default 'first-field' (first input/select in the body, else primary)
}): JSX.Element
```
  Footer order: Cancel (outline; label "Close" when there is no primary), secondary (outline), primary (submit when `form` given). Summary renders as `DialogDescription` (`aria-describedby`). Implement initial focus in `onOpenAutoFocus` (preventDefault, then focus the first `input, select, textarea` inside the body, else the primary button).

- `src/lib/action-summary.ts` (pure, unit-tested):

```ts
/** Calendar days from `from` (exclusive) to `to` (inclusive); 0 when to <= from. Dates are YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number;
export function dayEndsSummary(businessDate: string, to: string): string;
// e.g. dayEndsSummary('2027-01-01', '2027-01-31') -> one of the two forms below, decided in Step 2.
```
  Decide the day-end semantics from evidence before writing the test: in the app, open `#/accounts/credit-card`, preview "Run day ends" from business date 2027-02-10 to 2027-02-12 and read which value dates the accrual postings carry (the inline form still exists at that point; or read the backend `advance` handling under `src/api/`). If day ends run for `businessDate .. to-1` the summary is `Runs day ends from ${businessDate} to ${to - 1 day} (${n} days)`; if for `businessDate+1 .. to`, it is `Runs day ends from ${businessDate + 1 day} to ${to} (${n} days)`. `n` is the count of days processed; `n === 1` says `1 day`; `n <= 0` returns `'The business date is already ' + businessDate + '.'`. Record the evidence in the report.

  Other summaries (in `action-summary.ts`, unit-tested, plain strings; callers pass already-formatted labels/amounts):
  - `postSummary(typeLabel, amountText, valueDate)` → `Posts ${typeLabel} of ${amountText} on ${valueDate}.` (when amount is empty: `Posts ${typeLabel} on ${valueDate}.`)
  - `propertySummary(label, valueText, from)` → `Sets ${label} to ${valueText} from ${from}.`
  - `dateSummary(label, value, from)` → `Moves ${label} to ${value} from ${from}.`
  - `forecastSummary(to)` → `Projects the account through ${to}.`
  - `solveSummary(from, fixedCount)` → `Solves instalments from ${from}` + (fixedCount ? `, keeping ${fixedCount} fixed` : '') + `.`

- `account-action-dialog.tsx`:

```tsx
export function AccountActionDialog(props: {
  action: Display['actions'][number];          // any kind except 'override'
  account: AccountDetailResource;              // loaded.record + loaded.product
  api: AccountApi;
  asOf?: string;                               // the Terms tab as-of date
  onApplied: (record: AccountResource) => void;
  onClose: () => void;
}): JSX.Element
```
  It owns: form state (controlled values for the summary — keep `ActionFields` uncontrolled but read `new FormData(form)` in the form's `onChange` into a `values` state used for the summary), `preview?: PreviewResource`, `error`, `busy`, and for `solve` the `fixed` instalment rows and the "Adjust final instalment" checkbox (moved verbatim from `configured-accounts.tsx` lines ~483–499, with the duplicate-date check from `propose`). Primary labels by kind: post → `Post`, advance → `Run`, property/date → `Apply`, solve → `Solve`, forecast → `Forecast` (forecast never applies: primary runs the preview and the results show in the dialog; after a result, the primary stays so a changed date can be re-run). Secondary `Preview` for every kind but forecast. Primary for applying kinds: `form.reportValidity()`, build the action (`buildAction`; errors → `error`), preview if there is no current preview, then `api.applyAction(id, revision, preview.id)`, then `onApplied(record)` and `onClose()`. Errors: `AccountHttpError` with diagnostics → messages joined; `AccountRevisionConflict` → its message, drop the preview and ask the parent to reload by calling `onApplied` with a fresh `api.getAccount(id)` record (keep the dialog open). Preview content in the body: `<h3>Preview</h3>`, `PositionSummary`-like metrics are optional — show the `PostingTable` of new rows (`preview.snapshot.postings.slice(currentCount)` for live; for forecast the projection postings, plus the "Regular payment / Final payment / Ending position" line and, for solve, the changed instalments using the existing `OverrideSchedule`-style before/after table if simple; otherwise the instalment count). Keep whatever the existing preview panel showed for each kind — the e2e tests that inspect preview content must still find it, now inside the dialog.
- In `configured-accounts.tsx`: `select(action)` stores the action id (as now). Render `{editor && editor.kind !== 'override' && <AccountActionDialog key={editor.id} … onApplied={record => setLoaded(l => l && { ...l, record })} onClose={closeEditor} />}`. Delete the inline editor `<section>` and make the inline Preview `<section>` render only for `overriding` (Task 4 removes it). Remove state that only the moved code used (`fixed`, `propose`). Header/terms action buttons must not be disabled while a dialog is open, so focus can return to them.
- e2e helper in `e2e/fixtures.ts`:

```ts
export const actionDialog = (page: Page, title: string) => page.getByRole('dialog', { name: title });
export async function runInDialog(page: Page, button: string, primary: string, fill: (dialog: Locator) => Promise<void> = async () => {}) {
  const opener = page.getByRole('button', { name: button, exact: true });
  await opener.click();
  const dialog = actionDialog(page, button);
  await fill(dialog);
  await dialog.getByRole('button', { name: primary, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
}
```
  (Dialog titles equal the action labels, so `getByRole('dialog', { name: label })` works.)

- [ ] **Step 1: Unit tests first** `src/lib/action-summary.test.ts` covering every function above, including `daysBetween('2027-01-31','2027-02-01') === 1`, month/leap boundaries (`daysBetween('2028-02-28','2028-03-01') === 2`), `n === 1` singular, `n <= 0`. Run `bun test src/lib/action-summary.test.ts` → FAIL; implement; → PASS. (Use UTC date arithmetic: `Date.UTC(y, m-1, d)`; never local time.)
- [ ] **Step 2: Failing e2e** `e2e/action-dialog.spec.ts`:

```ts
import type { Page } from '@playwright/test';
import { actionDialog, expect, panel, resetWorkspace, runInDialog, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a payment posts through a dialog that traps focus and hands it back', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  const opener = page.getByRole('button', { name: 'Payment', exact: true });
  await opener.click();
  const dialog = actionDialog(page, 'Payment');
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByLabel('Amount', { exact: true }).fill('100');
  await dialog.getByLabel('Value date').fill('2027-02-10');
  await expect(dialog).toContainText('Posts Payment of');
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(panel(page, 'Posting history').locator('tbody tr').filter({ hasText: 'Triggered postings (5)' })).toHaveCount(1);
});

test('a rejected post shows its error inside the dialog', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  const dialog = actionDialog(page, 'Payment');
  await dialog.getByLabel('Amount', { exact: true }).fill('100');
  await dialog.getByLabel('Value date').fill('2020-01-01');   // before the account opened: the server refuses it
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toBeVisible();
});

test('run day ends goes through a dialog that says what it will run', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await page.getByRole('button', { name: 'Run day ends', exact: true }).click();
  const dialog = actionDialog(page, 'Run day ends');
  await dialog.getByLabel('Run through').fill('2027-02-12');
  await expect(dialog).toContainText(/Runs day ends from \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \(2 days\)/);
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Business date 2027-02-12/)).toBeVisible();
});

test('a deposit previews inside the dialog and an edit drops the preview', async ({ page }) => {
  await page.goto('#/accounts/tiered-savings');
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  const dialog = actionDialog(page, 'Deposit');
  await dialog.getByLabel('Amount', { exact: true }).fill('250');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('cell', { name: 'Deposit', exact: true })).toBeVisible();
  await dialog.getByLabel('Amount', { exact: true }).fill('251');
  await expect(dialog.getByRole('table')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

/** Every action button on every seeded account opens a dialog; none acts inline. */
test('every account action opens a dialog', async ({ page }) => {
  await page.goto('#/accounts');
  const links = await page.locator('main a[href*="#/accounts/"]').evaluateAll(nodes =>
    [...new Set(nodes.map(node => (node as HTMLAnchorElement).hash).filter(hash => /^#\/accounts\/(?!new\/)[^/]+$/.test(hash)))]);
  expect(links.length).toBeGreaterThan(2);
  for (const link of links) {
    for (const tab of ['', '/terms']) {
      await page.goto(link + tab);
      await expect(page.locator('header.page-title h1')).toBeVisible();
      const buttons = page.locator('header.page-title .actions button, section.panel .panel-head > button');
      if (tab) await expect(panel(page, 'Account terms')).toBeVisible();
      const names = await buttons.allTextContents();
      for (const name of names) {
        const button = page.getByRole('button', { name, exact: true }).first();
        await button.click();
        await expect(page.getByRole('dialog'), `${link}${tab} ${name}`).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(button).toBeFocused();
      }
    }
  }
});
```
  Adjust selectors to the real markup (e.g. how the accounts list links to accounts, and whether the "Trace positions" menu button lives in a panel-head — exclude non-action controls such as `Trace positions`, `Previous`, `Next` by limiting to `header.page-title .actions` and the Terms panel-head action buttons). Fix the "Run through" label and the rejected-date literal to whatever the real form and server use. Run `bunx playwright test --project chromium e2e/action-dialog.spec.ts` → FAIL.
- [ ] **Step 3:** Implement `ui/dialog.tsx`, `action-dialog.tsx`, `posting-table.tsx` (move), `account-action-dialog.tsx`, wire into `configured-accounts.tsx`. Dialog CSS appended to `src/styles.css`:

```css
.dialog-overlay { position: fixed; inset: 0; background: #0f22364d; z-index: 50; }
.dialog-content { position: fixed; z-index: 51; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(640px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); display: flex; flex-direction: column;
  background: #fff; border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 18px 50px #0f223640; }
.dialog-header { padding: 16px 18px 8px; }
.dialog-title { font-size: 17px; font-weight: 760; margin: 0; }
.dialog-description { color: var(--muted); margin: 4px 0 0; }
.dialog-body { padding: 8px 18px 12px; overflow: auto; display: grid; gap: 12px; min-height: 0; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--line); }
@media (max-width: 480px) { .dialog-footer { flex-wrap: wrap; } .dialog-footer > * { flex: 1 1 auto; } }
```
  The inventory test will still fail for `Account override` (Task 4) — mark that one with a `test.fixme`-free approach: temporarily skip names equal to `'Account override'` with a comment `// Task 4 moves the override into the dialog` and Task 4 removes the skip.
- [ ] **Step 4: Migrate existing e2e** that drive post/advance/forecast/solve/property/date through the inline editor (`credit-card`, `smoke`, `workspace`, `keyboard`, `offline`, `presentation`, `narrow`, and any other `grep` hit). Use `runInDialog` or `actionDialog(page, label)`; where a test inspects the preview, do it inside the dialog. Keep every assertion's intent; do not delete assertions. `keyboard.spec.ts` must still drive the flow by keyboard (Tab to the primary, Enter).
- [ ] **Step 5:** `bunx tsc --noEmit`, `bun test src`, then the full Chromium suite `bunx playwright test --project chromium` → all PASS.
- [ ] **Step 6:** Commit "Open every account action in one accessible dialog".

---

### Task 4: Account overrides in the dialog

**Files:** Modify `src/components/configured-accounts.tsx`, `src/components/account-override-form.tsx`; e2e that use `Preview override` / `Apply preview` for overrides (`credit-card`, `presentation`, …); remove the Task 3 skip in `e2e/action-dialog.spec.ts`.

**Interfaces:** Consumes `ActionDialog` (Task 3).

- [ ] **Step 1:** Change the override e2e flows to the dialog first: `Account override` opens `actionDialog(page, 'Account override')`; inside it the existing fields (`Override type`, rule selects, `Effective from`, `Ends before (optional)`), a `Preview` secondary button (was "Preview override") and an `Apply` primary. The summary line is the override period, e.g. `From 2027-02-10 to 2027-03-01 (exclusive).` / `From 2027-02-10 onward.` After Apply the dialog closes and the page shows the existing `Override applied` panel and the Terms `Overrides` section. Remove the skip in the inventory test. Run → FAIL.
- [ ] **Step 2:** Implement: render the override editor inside `ActionDialog` (the `AccountOverrideForm` body without its own Preview/Cancel buttons — add a `formId` prop and expose submit through `<form id>` so `ActionDialog`'s secondary/primary drive it; primary previews if needed, then applies, as in Task 3). The preview (posting table, "This effective period changes no posted transactions.", `OverrideSchedule`) renders inside the dialog. Delete the page-level Preview `<section>` entirely; `ConfiguredAccountDetail` keeps only the `Override applied` result panel. The `selects keep what is chosen at the keyboard while a preview is open` test in `presentation.spec.ts` must still pass inside the dialog.
- [ ] **Step 3:** `bunx tsc --noEmit`, `bun test src`, full Chromium suite → PASS. Commit "Open account overrides in the action dialog".

---

### Task 5: Opening an account and workspace reset/import through ActionDialog

**Files:** Modify `src/components/configured-accounts.tsx` (`OpenConfiguredAccount`), `src/components/workspace-page.tsx`; e2e that open accounts (`grep -rn "'Open account'" e2e`) and reset/import (`workspace.spec.ts`).

- [ ] **Step 1: e2e first.** Opening: after the opening preview, `Open account` opens `actionDialog(page, 'Open account')` with summary `Opens "<label>" as <account type label>.` (add `, opened <date>` when the preview has an opened-on date) and primary `Open account`; success navigates to the account as today. Workspace: `Reset to demo data` opens a dialog titled `Reset to demo data` with primary `Reset` (destructive variant), summary `Deletes every account and revision in this browser and restores the demo data.`; Import: choosing a file then `Import…` opens a dialog titled `Import workspace` with summary `Replaces everything in this browser with <file name>.` and primary `Import` (destructive). Errors show inside the dialog (`role="alert"`); success closes it and shows the existing page message. Add these buttons to a second inventory test (`every state-changing workspace and opening action opens a dialog`). Update the existing e2e that click `Confirm reset` / `Confirm import`. Run → FAIL.
- [ ] **Step 2:** Implement with `ActionDialog`. Remove the inline confirm rows.
- [ ] **Step 3:** tsc, unit, full Chromium → PASS. Commit "Confirm opening, reset and import in the action dialog".

---

### Task 6: Studio readable configuration lists, and 375 px

**Files:** Modify `src/components/studio/configuration-summary.tsx`, `src/styles.css`, `e2e/studio.spec.ts`, `e2e/narrow.spec.ts`.

**Interfaces:** Consumes `TermSection`, `TermList`, `TermRow` from Task 2.

- [ ] **Step 1: Failing e2e.** In `e2e/studio.spec.ts`, in the test that opens a revision's readable "Engine configuration" panel (reuse its navigation):

```ts
const config = panel(page, 'Engine configuration');
await expect(config.getByRole('heading', { name: /^Positions \(\d+\)$/, level: 3 })).toBeVisible();
await expect(config.getByRole('heading', { name: /^Transaction types \(\d+\)$/, level: 3 })).toBeVisible();
await expect(config.locator('.term-row dt').first()).not.toContainText('(');
```
  In `e2e/narrow.spec.ts` (375 × 812):

```ts
test('the action dialog fits a narrow screen', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deposit' });
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await expect(dialog.getByRole('button', { name: 'Post', exact: true })).toBeInViewport();
});
```
- [ ] **Step 2: Implement.** `list(title, items)` becomes:

```tsx
const list = (title: string, items: { name: string; label: string }[]) =>
  <TermSection title={title} count={items.length}><TermList>{items.map(item =>
    <TermRow key={item.name} name={item.label} badges={item.label !== item.name ? <code className="term-id">{item.name}</code> : undefined} />)}</TermList></TermSection>;
```
  Rates: `TermSection title="Rates" count=…` with a `TermRow` per table (`name={displayModelName(table.name)}`, badge `<code className="term-id">{table.name}</code>`). Schedules: `TermSection title="Schedules" count=…`, one `TermRow` each with `name={displayModelName(schedule.name)}` and `value={<Coded text={describeSchedule(schedule)} />}` (not numeric; let the value wrap: add `.term-value.term-text { text-align: left; }` and use that class). Panel body gets `className="panel-body terms-body"`. Tables stay. CSS: `.term-id { font-size: 12px; color: var(--muted); background: none; }`. Update any studio e2e that matched the old `Label (name)` text.
- [ ] **Step 3:** tsc, unit, `bunx playwright test --project chromium e2e/studio.spec.ts e2e/narrow.spec.ts e2e/configuration-editor.spec.ts` → PASS. Commit "Give the readable configuration headed lists with counts".
