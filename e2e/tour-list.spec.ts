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

test('the tour list groups account and studio tours', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  const list = page.locator('#guided-tour');
  await expect(list.getByRole('heading', { name: 'Use an account', exact: true })).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Build a product', exact: true })).toBeVisible();
  const use = list.getByRole('region', { name: 'Use an account', exact: true });
  await expect(use.getByRole('button', { name: /^Start / })).toHaveCount(3);
  await expect(use.locator('.tour-list strong')).toHaveText([/Back-value a deposit/, /Change a mortgage's future/, /Waive a late fee/]);
  const build = list.getByRole('region', { name: 'Build a product', exact: true });
  await expect(build.getByRole('button', { name: /^Start / })).toHaveCount(2);
  await expect(build.getByRole('button', { name: 'Start Build a savings account' })).toBeVisible();
  await expect(build.getByRole('button', { name: 'Start Build a term loan' })).toBeVisible();
  await expectInside(list);
});

test('the Studio catalog offers the studio tours and starting one opens its draft', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  const card = page.getByRole('region', { name: 'Build a product, step by step' });
  await expect(card.getByRole('button', { name: 'Start Build a savings account' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Start Back-value a deposit' })).toHaveCount(0);
  // The catalog card lists one kind, so it has no group headings.
  await expect(card.getByRole('heading', { level: 3 })).toHaveCount(0);
  await card.getByRole('button', { name: 'Start Build a term loan' }).click();
  await expect(page).toHaveURL(/#\/studio\/drafts\//, { timeout: 30_000 });
  await expect(page.getByRole('complementary', { name: 'Guided tour' })).toContainText('1 of');
});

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
