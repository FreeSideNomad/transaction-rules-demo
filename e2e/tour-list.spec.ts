import type { Locator } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

// Every tour row sits inside its card, clear of the card's edges, so nothing touches the border.
async function expectInside(card: Locator) {
  const box = (await card.boundingBox())!;
  const rows = await card.locator('.tour-list li').all();
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    const item = (await row.boundingBox())!;
    expect(item.x).toBeGreaterThanOrEqual(box.x + 8);
    expect(item.x + item.width).toBeLessThanOrEqual(box.x + box.width - 8);
  }
}

test('both entry points keep their tours inside the card on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  const list = page.locator('#guided-tour');
  await expect(list.getByRole('button', { name: 'Start Build a term loan' })).toBeVisible();
  await expectInside(list);
  await page.goto('#/studio/account-types');
  const card = page.getByRole('region', { name: 'Build a product, step by step' });
  await expect(card.getByRole('button', { name: 'Start Build a term loan' })).toBeVisible();
  await expectInside(card);
});
