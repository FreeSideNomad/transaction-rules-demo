# Tour Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dock every guided tour's instructions in a panel of their own (a right column at 1200 px and wider, a bottom sheet below that), with the page scrolling in the space left, so the panel never covers what a step points at.

**Architecture:** `TourOverlay` renders an `<aside aria-label="Guided tour" class="tour-card">` instead of a floating dialog, marks `<html data-tour-panel>` while it shows, and keeps its height in `--tour-dock`. CSS turns `body` into the scroll container, sized to the space beside or above the panel, and moves window-wide overlays out of the panel's way. Spec: `docs/superpowers/specs/2026-12-17-tour-panel-design.md`.

**Tech Stack:** React 19, TypeScript, plain CSS (`src/styles.css`), Playwright (`e2e/`), Bun.

## Global Constraints

- Breakpoint: right column at `min-width: 1200px`; bottom sheet at `max-width: 1199px`.
- Panel width: `--tour-panel-width: 340px`. Sheet height: at most `min(45dvh, 360px)`.
- The panel is `<aside aria-label="Guided tour">` (role complementary). Tests find it with `getByRole('complementary', { name: 'Guided tour' })`.
- The panel carries `data-anchor="<the step's anchor>"`. That is the test hook to find the step's target.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Playwright runs locally from a copy of `playwright.config.ts`, at `playwright.tour-panel.config.ts (untracked)`. The copy uses port 4391, the `dist-tour-panel` folder and `--mode e2e`. Run it with `bunx playwright test -c playwright.tour-panel.config.ts --project chromium <spec>`.
- Never edit files outside this worktree.

---

### Task 1: The docked panel, proven by an overlap check across every tour step

**Files:**
- Create: `e2e/tour-panel.spec.ts`
- Modify: `src/components/tour/tour-overlay.tsx` (the card markup, its placement, focus, scroll into view, the `data-tour-panel` mark)
- Modify: `src/styles.css`, the "Guided tour" block, lines 255-269 now
- Modify: `src/main.tsx:190`, where scroll-to-top on a new route also resets `body`

**Interfaces:**
- Produces: `<aside class="tour-card" aria-label="Guided tour" data-anchor=…>`; `html[data-tour-panel]`; CSS var `--tour-dock` (panel height in px) and `--tour-panel-width`.

- [ ] **Step 1: Write the failing test** in `e2e/tour-panel.spec.ts`:

```ts
import type { Locator, Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

// Every tour, and how many steps it has.
const TOURS: [string, number][] = [
  ['Back-value a deposit', 6], ["Change a mortgage's future", 8], ['Waive a late fee', 7],
  ['Build a savings account', 15], ['Build a term loan', 17],
];
const WIDTHS = [['desktop', undefined], ['375 px', { width: 375, height: 812 }]] as const;
const of = (step: number, steps: number) => new RegExp(`(^|\\D)${step} of ${steps}`);

/** The step's target, clipped to the page's visible area, against the panel's box. */
const measure = (panel: Locator) => panel.evaluate((element: HTMLElement) => {
  const anchor = element.dataset.anchor;
  const target = anchor ? document.querySelector(`[data-tour="${CSS.escape(anchor)}"]`) : null;
  if (!target) return { anchor, found: false };
  const box = (r: { left: number; top: number; right: number; bottom: number }) => r;
  const meet = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => box({
    left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
  });
  const empty = (r: ReturnType<typeof box>) => r.right <= r.left || r.bottom <= r.top;
  // While a tour runs the body scrolls the page: its client box is what can be seen.
  const body = document.body.getBoundingClientRect();
  const page = document.documentElement.hasAttribute('data-tour-panel')
    ? box({ left: body.left, top: body.top, right: body.left + document.body.clientWidth, bottom: body.top + document.body.clientHeight })
    : box({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  const seen = meet(target.getBoundingClientRect(), meet(page, box({ left: 0, top: 0, right: innerWidth, bottom: innerHeight })));
  return { anchor, found: true, shown: !empty(seen), covered: !empty(seen) && !empty(meet(seen, element.getBoundingClientRect())) };
});

async function walk(page: Page, title: string, steps: number) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: `Start ${title}` }).click();
  const panel = page.getByRole('complementary', { name: 'Guided tour' });
  for (let step = 1; step <= steps; step++) {
    await expect(panel).toContainText(of(step, steps), { timeout: 60_000 });
    await expect.poll(() => measure(panel), { message: `${title}, step ${step}` })
      .toMatchObject({ found: true, shown: true, covered: false });
    if (step < steps) await panel.getByRole('button', { name: 'Next' }).click();
  }
}

for (const [width, viewport] of WIDTHS) {
  for (const [title, steps] of TOURS) {
    test(`at ${width}, no step of ${title} has its target under the tour panel`, async ({ page }) => {
      test.setTimeout(420_000);
      if (viewport) await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await walk(page, title, steps);
    });
  }
}
```

- [ ] **Step 2: Run it, expect FAIL.** Run `bunx playwright test -c playwright.tour-panel.config.ts (untracked) --project chromium e2e/tour-panel.spec.ts -g "Back-value"`. It fails because there is no `complementary` named Guided tour.

- [ ] **Step 3: Implement the panel** in `tour-overlay.tsx`:
  - Change `card` to `useRef<HTMLElement>(null)` and render both cards (the step card and the load-failure card) as `<aside ref={card} tabIndex={-1} aria-label="Guided tour" className="tour-card" data-anchor={anchor} data-aside=…>`. Drop `role`, `aria-modal` and the `style={place}`. Delete the `place` / `pad`-based card placement, but keep `pad` for the spotlight.
  - Drop `:not(.tour-card)` from `openDialog` and `otherDialog`, because the panel is no longer a dialog.
  - Mark the document and move the scroll position, right after the `--tour-dock` effect:

```ts
  // While the panel shows, the body scrolls the page in the space beside or above it (see styles.css).
  // The reading position moves with it, there and back.
  useLayoutEffect(() => {
    if (!shown) return;
    const root = document.documentElement, body = document.body;
    const top = scrollY;
    root.setAttribute('data-tour-panel', '');
    body.scrollTop = top;
    return () => { const back = body.scrollTop; root.removeAttribute('data-tour-panel'); scrollTo(0, back); };
  }, [shown]);
```

  - Keep `--tour-dock` set from the panel's height whenever it shows. The existing `reserved` logic stays: it keeps the last height while a dialog is open.
  - Replace both `scrollIntoView({ block: 'nearest' })` calls with `reveal(anchor)`:

```ts
/** Brings a step's target into the page's visible area: all of it, or its start when it is taller than that area. */
function reveal(anchor: string) {
  const element = anchorElement(anchor);
  if (!element) return;
  const tall = element.getBoundingClientRect().height > document.body.clientHeight;
  element.scrollIntoView({ block: tall ? 'start' : 'nearest' });
}
```

  - Focus the panel without scrolling: `card.current?.focus({ preventScroll: true })`.

- [ ] **Step 4: Replace the tour card CSS** in `src/styles.css`. Replace the rules from `.tour-card {` through `.tour-card[data-aside] …` (the old 360 px card, the `<640px` dock, and the `main` padding rule) with:

```css
:root { --tour-panel-width: 340px; }
/* The tour's panel: a column on the right of a wide window, a sheet across the bottom of a narrower one. */
.tour-card { position: fixed; z-index: 61; inset: 0 0 0 auto; width: var(--tour-panel-width); overflow-y: auto;
  background: var(--surface); color: var(--ink); border-left: 1px solid var(--line); padding: 24px 20px 0;
  box-shadow: -8px 0 24px #172d4414; }
/* Its buttons stay in view when its text scrolls. */
.tour-card .tour-buttons { position: sticky; bottom: 0; background: var(--surface); padding-block: 12px 16px; }
/* An open dialog has the screen: the panel stays, under the dialog's backdrop. */
.tour-card[data-aside] { z-index: 49; }
/* While the panel shows, the body scrolls the page, in the space the panel leaves. */
html[data-tour-panel] { overflow: hidden; }
html[data-tour-panel] body { height: 100dvh; overflow: auto; }
html[data-tour-panel] .shell { min-height: 100%; }
@media (min-width: 1200px) {
  html[data-tour-panel] body { width: calc(100% - var(--tour-panel-width)); }
  html[data-tour-panel] .sheet { right: var(--tour-panel-width); }
  html[data-tour-panel] .dialog-content { left: calc(50% - var(--tour-panel-width) / 2); }
}
@media (max-width: 1199px) {
  .tour-card { inset: auto 0 0 0; width: auto; max-height: min(45dvh, 360px); border-left: 0; border-top: 1px solid var(--line);
    border-radius: 12px 12px 0 0; padding: 12px 16px 0; box-shadow: 0 -8px 24px #172d4422; }
  html[data-tour-panel] body { height: calc(100dvh - var(--tour-dock, 0px)); }
  html[data-tour-panel] .sheet, html[data-tour-panel] .studio-sheet { bottom: var(--tour-dock, 0px); }
  /* The Studio's action bar ends the draft rather than taking more of the little room left. */
  html[data-tour-panel] .studio-bar { position: static; }
}
@media (min-width: 641px) and (max-width: 1199px) {
  html[data-tour-panel] .sidebar { height: calc(100dvh - var(--tour-dock, 0px)); }
}
```

  Keep `.tour-progress`, `.tour-mismatch`, `.tour-buttons` (its flex rules), the spotlight and the reduced-motion rules.

- [ ] **Step 5: Reset both scrollers on a new route.** In `src/main.tsx:190`, write `useEffect(() => { window.scrollTo(0, 0); document.body.scrollTo(0, 0); }, [scrollKey]);`.

- [ ] **Step 6: Run the new spec, expect PASS, in Chromium and Firefox:** `bunx playwright test -c playwright.tour-panel.config.ts --project chromium --project firefox e2e/tour-panel.spec.ts`. If a step's target is genuinely absent at 375 px (`found: false`), find out why before changing the test. The usual cause is a Studio nav anchor that is replaced by a select on a phone. Fix the anchor in the app, not in the test.

- [ ] **Step 7: Run `bun run build` and `bun test src`**, then commit: `git add e2e/tour-panel.spec.ts src/components/tour/tour-overlay.tsx src/styles.css src/main.tsx && git commit` with the message "Dock the tour's instructions in a panel of their own, so they never cover the step's target".

### Task 2: Existing specs find the panel and check the new dock

**Files:**
- Modify: `e2e/tour.spec.ts`, `e2e/tour-list.spec.ts`, `e2e/intro.spec.ts`, `e2e/studio-play.spec.ts`, `e2e/studio-tour.spec.ts`, `e2e/studio-tour-savings.spec.ts`, `e2e/studio-tour-loan.spec.ts`

- [ ] **Step 1:** Replace every `getByRole('dialog', { name: 'Guided tour' })` with `getByRole('complementary', { name: 'Guided tour' })`. Update any comment that calls it a card that "follows its anchor".
- [ ] **Step 2:** In `e2e/tour.spec.ts`, rewrite the test "at 375 px the waterfall step leaves the ledger pager reachable above the docked card". It scrolls the body, not the window: `document.body.scrollTo(0, document.body.scrollHeight)`. Then it checks `pager.bottom <= dock.top`, where `dock` is `.tour-card`'s box. Add `expect(body.clientHeight + body top)` to equal the panel's top within 1 px. That shows the page's visible area ends at the sheet.
- [ ] **Step 3:** Run all of these in Chromium and Firefox: `tour.spec.ts tour-list.spec.ts intro.spec.ts studio-play.spec.ts studio-tour*.spec.ts narrow.spec.ts keyboard.spec.ts tour-panel.spec.ts`. Expect PASS. Then commit with the message "Find the tour panel as a landmark in the specs, and check the narrow dock's room".
