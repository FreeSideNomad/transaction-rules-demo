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
