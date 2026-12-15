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

### Task 3: Dialog primitive and the posting modal

**Files:**
- Create: `src/components/ui/dialog.tsx`
- Create: `src/components/posting-dialog.tsx`
- Modify: `src/components/configured-accounts.tsx` (`select`, the inline editor and Preview panels for `kind === 'post'`)
- Modify: `src/styles.css` (dialog styles)
- Modify: `e2e/fixtures.ts` (add helper)
- Create: `e2e/posting-modal.spec.ts`
- Modify: every e2e that posts through the inline editor: `grep -rln "Apply preview" e2e` → `credit-card`, `smoke`, `workspace`, `keyboard`, `offline`, `presentation` (only the post-kind flows; property/advance/solve/override flows keep "Preview"/"Apply preview").

**Interfaces:**
- `ui/dialog.tsx` exports `Dialog` (= `Dialog.Root`), `DialogContent({ className, children, ...props })` (Portal + `Dialog.Overlay className="dialog-overlay"` + `Dialog.Content className="dialog-content"`), `DialogHeader`, `DialogTitle` (= `Dialog.Title`, `className="dialog-title"`), `DialogDescription`, `DialogBody` (`div.dialog-body`, scrolls), `DialogFooter` (`div.dialog-footer`), `DialogClose` (= `Dialog.Close`).
- `posting-dialog.tsx`:
  ```ts
  export function PostingDialog(props: {
    action: Display['actions'][number];       // kind === 'post'
    accountId: string; accountLabel: string; revision: number;
    display: Display; currency: string; businessDate?: string; openedOn: string;
    api: AccountApi;
    onPosted: (record: AccountResource) => void;   // parent stores the new record
    onOpenChange: (open: boolean) => void;         // false on Cancel / Escape / success
  }): JSX.Element
  ```
  It reuses `ActionFields` and `buildAction` from `./account-actions`, and needs `PostingTable` — export `PostingTable` from `configured-accounts.tsx` (or move it with `PagedRows` into `src/components/posting-table.tsx` and import it in both; prefer the move to avoid a circular import).
- e2e helper in `e2e/fixtures.ts`:
  ```ts
  export async function postThroughDialog(page: Page, button: string, fill: (dialog: Locator) => Promise<void>) {
    const opener = page.getByRole('button', { name: button, exact: true });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: button });
    await fill(dialog);
    await dialog.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
  ```

- [ ] **Step 1: Write the failing e2e** `e2e/posting-modal.spec.ts`:

```ts
import { expect, panel, postThroughDialog, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a payment posts through a modal that traps focus and hands it back', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  const opener = page.getByRole('button', { name: 'Payment', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Payment' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
  // Focus stays inside while tabbing.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByLabel('Amount', { exact: true }).fill('abc');
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);

  await postThroughDialog(page, 'Payment', async form => {
    await form.getByLabel('Amount', { exact: true }).fill('100');
    await form.getByLabel('Value date').fill('2027-02-10');
  });
  await expect(panel(page, 'Posting history').locator('tbody tr').filter({ hasText: 'Triggered postings (5)' })).toHaveCount(1);
});

test('the dialog previews before posting, and an edit drops the preview', async ({ page }) => {
  await page.goto('#/accounts/tiered-savings');
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deposit' });
  await dialog.getByLabel('Amount', { exact: true }).fill('250');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('cell', { name: 'Deposit', exact: true })).toBeVisible();
  await dialog.getByLabel('Amount', { exact: true }).fill('251');
  await expect(dialog.getByRole('table')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Deposit', exact: true })).toBeFocused();
});
```
Check that "abc" really yields a client or server error for amount (it is a text input with `inputMode="decimal"`, `required`); if the browser's native validation blocks submit instead, use a value the server rejects (e.g. `-1` or an amount over the limit) and assert the alert text appears inside the dialog. Native `required` stops submit with an empty field — that is fine; do not add `noValidate`.

- [ ] **Step 2:** Run it → FAIL (no dialog).
- [ ] **Step 3: `ui/dialog.tsx`:**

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
(Verify `src/lib/utils.ts` exports `cn`; `button.tsx` already imports it.)

- [ ] **Step 4: `posting-dialog.tsx`.** State: `preview?: PreviewResource`, `error: string`, `busy: boolean`. A `<form id="posting-form" onSubmit={post} onChange={() => setPreview(undefined)}>` wraps `ActionFields` with defaults `{ business_date: businessDate, opened_on: openedOn }`.
  - `request(form)`: `buildAction(action, new FormData(form))` (catch → `setError(String(e))`, return), then `api.previewAction(accountId, revision, built)`.
  - Preview button (`type="button"`): `form.reportValidity()` first; then `setPreview(await request(form))`.
  - `post(event)`: `preventDefault`; `const current = preview ?? await request(form)`; then `const record = await api.applyAction(accountId, revision, current.id)`; `setBusy(false)`; `onPosted(record)`; `onOpenChange(false)`.
  - Errors: `AccountHttpError` with diagnostics → join messages; `AccountRevisionConflict` → its message; anything else `String(failure)`. Show `<p className="notice error" role="alert">` inside `DialogBody`. Keep the dialog open.
  - Content: `<DialogContent aria-describedby={descId} onOpenAutoFocus={e => { e.preventDefault(); firstField.current?.focus(); }}>` — focus the first input of the form (query `form.querySelector('input, select')`). Header: `DialogTitle` = `action.label`; `DialogDescription` = `'Post to ' + accountLabel + (businessDate ? '. Business date ' + businessDate + '.' : '.')`. Body: form `field-grid`, then error, then, when `preview?.snapshot.mode === 'live'`, `<h3>Preview</h3>` and `PostingTable` with `rows = preview.snapshot.postings.slice(currentPostingCount)` (pass `currentPostingCount` as a prop, i.e. `snapshot.postings.length` of the live account). Footer: `<DialogClose asChild><Button variant="outline" type="button">Cancel</Button></DialogClose>`, `<Button variant="outline" type="button" onClick={previewNow}>Preview</Button>`, `<Button type="submit" form="posting-form">Post</Button>`; all `disabled={busy}`.
- [ ] **Step 5: Wire it in `configured-accounts.tsx`.**
  - `editor.kind === 'post'` → render `<Dialog open onOpenChange={open => { if (!open) closeEditor(); }}><PostingDialog …/></Dialog>`, and exclude `post` from the inline editor (`editor && !overriding && editor.kind !== 'post'`) and from the inline Preview panel (`preview && editor?.kind !== 'post'`).
  - `onPosted={record => setLoaded(current => current && { ...current, record })}`.
  - Focus return: Radix returns focus to the element focused when the dialog opened (the action button). The header action buttons use `disabled={busy}` with the page's `busy`; the dialog has its own `busy`, so the page's buttons stay enabled and focus can return. Verify with the e2e; if focus does not return, store the opener in a ref in `select` (`document.activeElement`) and call `.focus()` in `onCloseAutoFocus` (`event.preventDefault(); opener.current?.focus()`).
- [ ] **Step 6: Dialog CSS** appended to `src/styles.css`:

```css
.dialog-overlay { position: fixed; inset: 0; background: #0f22364d; z-index: 50; }
.dialog-content { position: fixed; z-index: 51; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(560px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); display: flex; flex-direction: column;
  background: #fff; border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 18px 50px #0f223640; }
.dialog-header { padding: 16px 18px 8px; }
.dialog-title { font-size: 17px; font-weight: 760; margin: 0; }
.dialog-description { color: var(--muted); margin: 4px 0 0; }
.dialog-body { padding: 8px 18px 12px; overflow: auto; display: grid; gap: 12px; }
.dialog-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--line); }
@media (max-width: 480px) { .dialog-footer { flex-wrap: wrap; } .dialog-footer > * { flex: 1 1 auto; } }
```
- [ ] **Step 7: Migrate existing e2e.** For each post-kind flow (Payment, Purchase, Cash advance, Balance transfer, Deposit, Withdrawal, "Post transaction", etc.) replace `panel(page, X)` + Preview + Apply preview with `postThroughDialog` or with `page.getByRole('dialog', { name: X })` where the test inspects the preview (e.g. `presentation.spec.ts` "a deposit posts through its own action…": preview table inside the dialog; editing the amount drops it). `credit-card.spec.ts`'s `applyAction` helper: keep it for "Run day ends" (advance kind, still inline) and make `pay` use `postThroughDialog`. `keyboard.spec.ts`: the keyboard flow must reach Post inside the dialog by Tab and press Enter. Do not weaken assertions; keep each test's intent.
- [ ] **Step 8:** `bunx tsc --noEmit`, `bun test src`, then the full Chromium suite `bunx playwright test --project chromium` (run in background; ~10+ min). All PASS.
- [ ] **Step 9:** Commit "Post transactions through an accessible modal dialog".

---

### Task 4: Studio readable configuration lists, and 375 px

**Files:**
- Modify: `src/components/studio/configuration-summary.tsx` (the `list(...)` helper, Rates, Schedules)
- Modify: `e2e/narrow.spec.ts` (a 375 px check of the posting dialog), any studio e2e asserting the old `Label (name)` list text (`grep -rn "summary-list\|(credit_limit)\|) (" e2e/studio.spec.ts e2e/configuration-editor.spec.ts`).

**Interfaces:** Consumes `TermSection`, `TermList`, `TermRow` from Task 2.

- [ ] **Step 1: Failing e2e** — add to `e2e/studio.spec.ts` (find the test that opens a revision's readable "Engine configuration" panel and reuse its navigation):

```ts
const config = panel(page, 'Engine configuration');
await expect(config.getByRole('heading', { name: /^Positions \(\d+\)$/, level: 3 })).toBeVisible();
await expect(config.getByRole('heading', { name: /^Transaction types \(\d+\)$/, level: 3 })).toBeVisible();
await expect(config.locator('.term-row dt').first()).not.toContainText('(');
```
And to `e2e/narrow.spec.ts`:

```ts
test('the posting dialog fits a narrow screen', async ({ page }) => {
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
- [ ] **Step 2:** Run → studio check FAILS.
- [ ] **Step 3: Implement.** `list(title, items)` becomes:

```tsx
const list = (title: string, items: { name: string; label: string }[]) =>
  <TermSection title={title} count={items.length}><TermList>{items.map(item =>
    <TermRow key={item.name} name={item.label} badges={item.label !== item.name ? <code className="term-id">{item.name}</code> : undefined} />)}</TermList></TermSection>;
```
Rates: `TermSection title="Rates"` with one `TermRow` per table (`name={displayModelName(table.name)}`, badge `<code className="term-id">{table.name}</code>`). Schedules: `TermSection title="Schedules" count=…` keeping `<Coded text={describeSchedule(schedule)} />` in a `TermRow` value (not numeric). Wrap the panel body in `className="panel-body terms-body"` for section spacing. Tables stay. CSS: `.term-id { font-size: 12px; color: var(--muted); }`.
- [ ] **Step 4:** Update any studio e2e that matched the old `Label (name)` text. Run `bunx tsc --noEmit`, `bun test src`, `bunx playwright test --project chromium e2e/studio.spec.ts e2e/narrow.spec.ts e2e/configuration-editor.spec.ts` → PASS.
- [ ] **Step 5:** Commit "Give the readable configuration headed lists with counts".
