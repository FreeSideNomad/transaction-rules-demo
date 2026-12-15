import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

async function openGb2026(page: Page) {
  await resetWorkspace(page);
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'GB', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^GB · revision \d+$/);
  const select = page.getByLabel('Year', { exact: true });
  const label = (await select.locator('option', { hasText: /^2026/ }).textContent())!;
  await select.selectOption({ label });
}

test('a holiday in the month grid is marked and named, unlike an ordinary day', async ({ page }) => {
  await openGb2026(page);
  const holiday = page.getByRole('button', { name: /January 1st, 2026, holiday: New Year's Day$/ });
  await expect(holiday).toBeVisible();
  const ordinary = page.getByRole('button', { name: /^Friday, January 2nd, 2026$/ });
  const background = (locator: typeof holiday) => locator.evaluate(node => getComputedStyle(node).backgroundColor);
  expect(await background(holiday)).not.toBe(await background(ordinary));
  await expect(page.getByRole('list', { name: 'Legend' })).toContainText('Holiday');
});

// At 800 px the sidebar leaves too little room for both panels, so Holidays moves below the month.
test('at medium width the Holidays panel sits below the month and shows its dates', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await openGb2026(page);
  const month = page.getByRole('grid', { name: 'January 2026' });
  const sunday = page.getByRole('button', { name: /^Sunday, January 4th, 2026/ });
  const panel = page.locator('.calendar-details');
  const monthBox = (await month.boundingBox())!;
  const panelBox = (await panel.boundingBox())!;
  expect(panelBox.y).toBeGreaterThanOrEqual(monthBox.y + monthBox.height);
  await expect(sunday).toBeInViewport();
  const date = panel.getByRole('cell', { name: '2026-01-01', exact: true });
  await expect(date).toBeVisible();
  const dateBox = (await date.boundingBox())!;
  const panelRight = panelBox.x + panelBox.width;
  expect(dateBox.x + dateBox.width).toBeLessThanOrEqual(panelRight);
});
