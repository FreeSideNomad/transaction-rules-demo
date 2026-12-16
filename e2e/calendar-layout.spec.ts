import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

async function openGb2026(page: Page) {
  await resetWorkspace(page);
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'GB', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^GB · revision \d+$/);
  await page.getByLabel('Year', { exact: true }).selectOption('2026');
  await page.getByLabel('Month', { exact: true }).selectOption('2026-01');
}

test('a holiday in the month grid is marked and named, unlike an ordinary day', async ({ page }) => {
  await openGb2026(page);
  const grid = page.getByRole('group', { name: 'Days of 2026-01' });
  const holiday = grid.getByRole('button', { name: '2026-01-01' });
  const ordinary = grid.getByRole('button', { name: '2026-01-02' });
  await expect(holiday).toHaveAttribute('aria-pressed', 'true');
  await expect(holiday).toHaveAttribute('title', "New Year's Day");
  await expect(ordinary).toHaveAttribute('aria-pressed', 'false');
  const background = (locator: typeof holiday) => locator.evaluate(node => getComputedStyle(node).backgroundColor);
  expect(await background(holiday)).not.toBe(await background(ordinary));
});

// At 800 px the sidebar leaves too little room for both panels side by side, so Holidays must fit beside or below the month.
test('at medium width the Holidays table sits beside or below the month and shows its dates', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await openGb2026(page);
  const month = page.getByRole('group', { name: 'Days of 2026-01' });
  const table = page.getByRole('table', { name: 'Holidays in 2026' });
  const section = page.locator('.studio-cal-body');
  const monthBox = (await month.boundingBox())!;
  const tableBox = (await table.boundingBox())!;
  const bodyBox = (await section.boundingBox())!;
  // Not on top of each other: one is wholly below or wholly beside the other.
  const below = tableBox.y >= monthBox.y + monthBox.height - 1;
  const beside = tableBox.x >= monthBox.x + monthBox.width - 1;
  expect(below || beside).toBe(true);
  const date = table.getByRole('cell', { name: '2026-01-01', exact: true });
  await expect(date).toBeVisible();
  const dateBox = (await date.boundingBox())!;
  expect(dateBox.x + dateBox.width).toBeLessThanOrEqual(bodyBox.x + bodyBox.width);
  expect(monthBox.x + monthBox.width).toBeLessThanOrEqual(bodyBox.x + bodyBox.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
