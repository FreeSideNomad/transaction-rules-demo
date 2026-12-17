import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Rules section through the nav. */
async function openRules(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/rules/);
}

test('transaction type labels are edited next to the type', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  const row = page.locator('[data-tour="transaction-type:deposit"]');
  await row.getByLabel('Label of deposit').fill('Money in');
  await row.getByLabel('Label of deposit').press('Enter');
  const stored = () => page.evaluate(() => JSON.parse(localStorage['studio.drafts.v1'])).then(JSON.stringify);
  await expect.poll(stored).toContain('Money in');
  await page.reload();
  await expect(page.locator('[data-tour="transaction-type:deposit"]').getByLabel('Label of deposit')).toHaveValue('Money in');
});

test('a transaction type opens its details and a rule is added to it', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="transaction-type:deposit"]').getByRole('button', { name: 'Details of deposit' }).click();
  const panel = page.getByRole('complementary', { name: 'Transaction type deposit' });
  await panel.getByRole('button', { name: 'Add position rule' }).click();
  await expect(panel.getByLabel('Position of rule 2')).toBeVisible();
});

test('a scheduled rule can be added and its schedule start is an expression field', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByRole('menuitem', { name: 'Scheduled' }).click();
  await expect(page.getByRole('complementary', { name: /Rule scheduled1/ })).toBeVisible();
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(page.locator('[data-tour="schedule:daily"]').getByRole('button', { name: 'Show as text' }).first()).toBeVisible();
});
