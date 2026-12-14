# Catalog and polish 5: browser compatibility, keyboard, narrow layout, offline — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Playwright suite proves the app works in Chromium, WebKit and Firefox. It also covers keyboard-only use, a 375 px viewport, and use after going offline.

**Architecture:** Firefox becomes a Playwright project, and CI runs all three browsers. Three new specs cover keyboard, narrow layout and offline use. CSS and markup are fixed wherever a spec exposes a defect.

**Tech Stack:** Playwright, React, CSS (`src/styles.css`), GitHub Actions (`.github/workflows/pages.yml`).

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-14-catalog-and-polish-design.md`, decision D8.
- The narrow viewport is 375×812. Its check is `document.documentElement.scrollWidth <= window.innerWidth` on each page visited.
- Offline means `context.setOffline(true)` after the workspace is ready. Reloading while offline is out of scope.
- Do not weaken existing tests. Only fix a test for a selector made ambiguous by new markup.
- Commit messages are imperative, plain English, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.superpowers/`.

---

### Task 1: Firefox project and the three browsers in CI

**Files:**
- Modify: `playwright.config.ts` (add `{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }`)
- Modify: `.github/workflows/pages.yml` (`bunx playwright install --with-deps chromium webkit firefox` and `bunx playwright test`, all projects)
- Modify: `e2e/fixtures.ts` only if Firefox needs a context tweak

- [ ] **Step 1:** Add the project. Run `bunx playwright install firefox webkit`, then `bunx playwright test --project firefox`.
- [ ] **Step 2:** If any test fails in Firefox, investigate with superpowers:systematic-debugging. Fix app defects, such as OPFS behaviour or date-input differences, in the app. Fix test-only timing issues in the test with web-first assertions. Never skip a test unless the failure is a documented Playwright or Firefox limitation unrelated to the app. In that case use a `test.skip(browserName === 'firefox', '<reason with link>')` and record it in the report.
- [ ] **Step 3:** Run `bunx playwright test --project webkit` locally too. It must pass.
- [ ] **Step 4:** Update the CI workflow as described.
- [ ] **Step 5:** Commit with the message "Run the browser suite in Firefox and WebKit as well".

### Task 2: Keyboard-only flow

**Files:**
- Create: `e2e/keyboard.spec.ts`
- Modify: components where a control is unreachable or has no visible focus

- [ ] **Step 1: Write the test.** It starts from `resetWorkspace(page)` and uses only `page.keyboard`:
  1. Tab until the skip link is focused, press Enter, and expect `#workspace-content` to be focused.
  2. Tab to the "Open Tiered Savings" link, which the `savingsLink` helper locates, and press Enter. Expect the Tiered Savings heading.
  3. Tab to the "Deposit" button and press Enter. Type an amount, Tab to "Value date" and type a date, Tab to Preview and press Enter, then Tab to "Apply preview" and press Enter.
  4. Expect the new posting row in History.

  Write a helper `tabTo(page, locator, max = 80)` that presses Tab until `locator` is focused (`await locator.evaluate(el => el === document.activeElement)`), and fails after `max` presses.
- [ ] **Step 2: Run it** in chromium. Fix what fails: missing `tabIndex`, `div` click handlers that should be buttons, or focus lost after a dialog. Also add a `:focus-visible` outline in `styles.css` if interactive elements have none.
- [ ] **Step 3:** Run the whole chromium suite and commit with the message "Check the account flow with the keyboard alone".

### Task 3: Narrow layout

**Files:**
- Create: `e2e/narrow.spec.ts`
- Modify: `src/styles.css` (and markup if needed)

- [ ] **Step 1: Write the test:**

```ts
import { expect, resetWorkspace, test } from './fixtures';

test.use({ viewport: { width: 375, height: 812 } });

const pages = [
  { path: '#/accounts', ready: 'Accounts' },
  { path: '#/accounts/tiered-savings', ready: 'Tiered Savings' },
  { path: '#/accounts/fixed-mortgage', ready: 'Fixed Mortgage' },
  { path: '#/studio/account-types', ready: 'Account types' },
  { path: '#/workspace', ready: 'Workspace' },
];

test('pages fit a 375 px screen', async ({ page }) => {
  await resetWorkspace(page);
  for (const { path, ready } of pages) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: ready, level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('account actions stay reachable on a narrow screen', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  const deposit = page.getByRole('button', { name: 'Deposit', exact: true });
  await deposit.scrollIntoViewIfNeeded();
  await expect(deposit).toBeInViewport();
});
```

Check the heading names against the real pages first. Also add the opening form of the savings revision (`#/accounts/new/tiered-savings-v2`).
- [ ] **Step 2: Run it and fix the CSS.** Tables must scroll inside `.table-scroll` and never widen the page. Long figures and toolbars wrap. The sidebar becomes a top bar under the existing media query.
- [ ] **Step 3:** Run the whole chromium suite and commit with the message "Fit the workspace to a 375 px screen".

### Task 4: Offline after load

**Files:**
- Create: `e2e/offline.spec.ts`
- Modify: whatever the test proves still fetches after load (for example a lazily fetched asset)

- [ ] **Step 1: Write the test:**

```ts
import { expect, resetWorkspace, savingsLink, test } from './fixtures';

test('the workspace keeps working offline after it loads', async ({ page, context }) => {
  await resetWorkspace(page);
  const failed: string[] = [];
  page.on('requestfailed', request => failed.push(request.url()));
  await context.setOffline(true);
  await savingsLink(page).click();
  // Post a deposit with the steps from e2e/smoke.spec.ts and expect its History row.
  await page.goto('#/studio/account-types');
  await expect(page.getByRole('heading', { name: 'Account types', level: 1 })).toBeVisible();
  await page.goto('#/accounts/fixed-mortgage');
  await expect(page.getByRole('heading', { name: 'Fixed Mortgage', level: 1 })).toBeVisible();
  expect(failed).toEqual([]);
  await context.setOffline(false);
});
```

`page.goto` with a hash on the same document does not hit the network. If Playwright treats it as a navigation, click the sidebar links instead.
- [ ] **Step 2: Run it** in all three projects and fix any request made after load.
- [ ] **Step 3:** Update `README.md` with a short "Offline" note: the app keeps working after it loads, and reloading needs the network. Commit with the message "Check that the workspace works offline after loading".
