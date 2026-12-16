import type { Page } from '@playwright/test';
import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  // The switch goes first: its init script only runs on a page load, and the reset ends on a loaded page.
  await enableStudioNext(page);
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Instalment section through the nav. */
async function openInstalment(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Instalment/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/instalment/);
}

test('the mortgage instalment fields are labelled inputs', async ({ page }) => {
  await openInstalment(page, 'fixed-mortgage-v1');
  const card = page.getByRole('region', { name: 'Instalment', exact: true });
  await expect(card.getByLabel('Instalment on')).toBeChecked();
  await expect(card.getByLabel('Paid on schedule')).not.toHaveValue('');
  await expect(card.getByLabel('Solve so this position reaches zero')).not.toHaveValue('');
  await expect(card.getByLabel('Solve for date')).not.toHaveValue('');
  await expect(card.getByLabel('Posts')).not.toHaveValue('');
});

test('savings shows instalment off and a constraint can be added and edited', async ({ page }) => {
  await openInstalment(page, 'tiered-savings-v2');
  await expect(page.getByLabel('Instalment on')).not.toBeChecked();
  const table = page.getByRole('table', { name: 'Constraints' });
  // The seeded savings type carries one constraint already: the header row plus that one.
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Add constraint' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);
  await table.getByLabel('Message of constraint 2').fill('Balance must stay positive');
  await table.getByLabel('Message of constraint 2').press('Enter');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('Balance must stay positive'))).toBe(true);
  await page.reload();
  await expect(page.getByRole('table', { name: 'Constraints' }).getByLabel('Message of constraint 2')).toHaveValue('Balance must stay positive');
});

test('turning instalment on fills the fields and off removes them', async ({ page }) => {
  await openInstalment(page, 'tiered-savings-v2');
  await page.getByLabel('Instalment on').check();
  await expect(page.getByLabel('Paid on schedule')).not.toHaveValue('');
  await page.getByLabel('Instalment on').uncheck();
  await expect(page.getByLabel('Paid on schedule')).toHaveCount(0);
});
