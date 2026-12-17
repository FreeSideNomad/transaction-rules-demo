import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Account screen section through the nav. */
async function openScreen(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Account screen/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/screen/);
}

test('reordering featured positions and relabelling an action shows in the preview', async ({ page }) => {
  await openScreen(page, 'tiered-savings-v2');
  const preview = page.getByRole('region', { name: 'Account screen preview' });
  await expect(preview.getByRole('button').first()).toBeVisible();
  const actions = page.getByRole('table', { name: 'Actions' });
  const label = actions.getByRole('row').nth(1).getByLabel(/^Label/);
  await label.fill('Pay in');
  await label.press('Enter');
  await expect(preview.getByRole('button', { name: 'Pay in' })).toBeVisible();
  // The seeded presentation labels the second featured position "Interest earned".
  await page.getByRole('button', { name: 'Move Interest earned up' }).click();
  await expect(preview.locator('[data-tour^="position:"]').first()).toContainText(/Interest earned/);
});

test('the schedule card and the summary instalment follow the engine, not the product kind', async ({ page }) => {
  await openScreen(page, 'tiered-savings-v2');
  await expect(page.getByRole('region', { name: 'Schedule', exact: true })).toHaveCount(0);
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('link', { name: /Account screen/ }).click();
  await expect(page.getByRole('region', { name: 'Schedule', exact: true })).toBeVisible();
  await expect(page.getByLabel('Summary instalment label')).toBeVisible();
  // The sample account opens from the type's own opening form defaults, whatever its kind.
  await expect(page.getByRole('region', { name: 'Account screen preview' }).locator('[data-tour^="position:"]').first()).toBeVisible();
});

test('the sample account never opens a real account', async ({ page }) => {
  const count = () => page.evaluate(async () => (await window.__getApi!('accounts')).body as unknown as unknown[]).then(list => list.length);
  const before = await count();
  await openScreen(page, 'tiered-savings-v2');
  const preview = page.getByRole('region', { name: 'Account screen preview' });
  await expect(preview.locator('[data-tour^="position:"]').first()).toBeVisible();
  expect(await count()).toBe(before);
});

test('the preview ledger follows the default filters, as the real account screen does', async ({ page }) => {
  await openScreen(page, 'tiered-savings-v2');
  const preview = page.getByRole('region', { name: 'Account screen preview' });
  // The sample account opens with an external posting, which the default filters show.
  await expect(preview.getByRole('row')).not.toHaveCount(0);
  await expect(preview.getByText('The sample account has no postings yet.')).toHaveCount(0);
  await page.getByLabel('Show External postings by default').uncheck();
  await expect(preview.getByText('The sample account has no postings yet.')).toBeVisible();
});

/** Breaks one rule amount, so the engine cannot describe the draft and the section has only the authored labels. */
async function breakRule(page: Page, rule: string) {
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await page.locator(`[data-tour="rule:${rule}"]`).click();
  const amount = page.locator(`[data-tour="rule:${rule}:amount"]`);
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.nothing * 2');
  await amount.getByRole('textbox').press('Enter');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
}

test('a running-balance column is named by its label while the draft is not valid', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await breakRule(page, 'interest');
  await page.getByRole('link', { name: /Account screen/ }).click();
  await expect(page.locator('[data-tour="screen-ledger"]')).toContainText('Running Interest earned');
});
