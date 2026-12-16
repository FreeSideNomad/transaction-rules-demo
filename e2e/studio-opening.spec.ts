import type { Page } from '@playwright/test';
import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  // The switch goes first: its init script only runs on a page load, and the reset ends on a loaded page.
  await enableStudioNext(page);
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Opening section through the nav. */
async function openOpening(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Opening/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/opening/);
}

test('adding a field shows it in the real opening form preview', async ({ page }) => {
  await openOpening(page, 'tiered-savings-v2');
  await page.getByRole('button', { name: 'Add field' }).click();
  const fields = page.getByRole('table', { name: 'Fields' });
  const last = fields.getByRole('row').last();
  await last.getByLabel(/^Label/).fill('Referral code');
  await last.getByLabel(/^Label/).press('Enter');
  await last.getByLabel(/^Type/).selectOption('decimal');
  // The engine refuses a field no value uses, so the new field replaces the bonus margin as the margin's source.
  await fields.getByRole('row', { name: /Bonus margin/ }).getByRole('button', { name: /More for row/ }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const sources = page.getByRole('table', { name: 'Where values come from' });
  const margin = sources.getByRole('row', { name: /margin/i });
  await margin.getByLabel('Comes from').selectOption('field');
  await margin.getByLabel('Field for margin').selectOption({ label: 'Referral code' });
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Referral code')).toBeVisible();
});

test('modes offered are the engine modes, both for an instalment type', async ({ page }) => {
  await openOpening(page, 'fixed-mortgage-v1');
  await expect(page.getByLabel('Live', { exact: true })).toBeEnabled();
  await expect(page.getByLabel('Forecast', { exact: true })).toBeEnabled();
});

test('the last mode cannot be unchecked', async ({ page }) => {
  await openOpening(page, 'tiered-savings-v2');
  await page.getByLabel('Forecast', { exact: true }).uncheck();
  await expect(page.getByLabel('Live', { exact: true })).toBeDisabled();
  await page.getByLabel('Forecast', { exact: true }).check();
  await expect(page.getByLabel('Live', { exact: true })).toBeEnabled();
});

test('a property gets its value from a field', async ({ page }) => {
  await openOpening(page, 'tiered-savings-v2');
  const sources = page.getByRole('table', { name: 'Where values come from' });
  await expect(sources.getByRole('row', { name: /margin/i }).getByLabel('Comes from')).toBeVisible();
});

test('a field moves between groups and the preview follows', async ({ page }) => {
  await openOpening(page, 'tiered-savings-v2');
  // The first group gathers the fields the form listed by default; the second is empty.
  await page.getByRole('button', { name: 'Add group' }).click();
  await page.getByRole('button', { name: 'Add group' }).click();
  const groups = page.getByRole('table', { name: 'Groups' });
  await groups.getByLabel(/^Title/).last().fill('Extras');
  await groups.getByLabel(/^Title/).last().press('Enter');
  const row = page.getByRole('table', { name: 'Fields' }).getByRole('row', { name: /Bonus margin/ });
  await row.getByLabel(/^Group/).selectOption({ label: 'Extras' });
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByRole('group', { name: 'Extras' })).toContainText('Bonus margin');
});

test('a form the engine cannot describe says so and the link lists the problems', async ({ page }) => {
  await openOpening(page, 'tiered-savings-v2');
  // A field no value uses is a problem the engine reports.
  await page.getByRole('button', { name: 'Add field' }).click();
  const last = page.getByRole('table', { name: 'Fields' }).getByRole('row').last();
  await last.getByLabel(/^Label/).fill('Unused');
  await last.getByLabel(/^Label/).press('Enter');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByText('Fix the problems listed to see the form.')).toBeVisible();
  await preview.getByRole('button', { name: 'Show the problems' }).click();
  await expect(page.getByText(/No value of the opening uses the field/)).toBeVisible();
});
