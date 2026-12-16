import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await enableStudioNext(page);
  await resetWorkspace(page);
});

test('drafts are listed above the published types', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await page.goto('#/studio/account-types');
  const drafts = page.getByRole('region', { name: 'Drafts in this browser' });
  await expect(drafts.getByRole('link', { name: /Tiered savings/ })).toBeVisible();
  const row = page.getByRole('row', { name: /Tiered savings/ });
  await expect(row.getByRole('link', { name: 'Continue draft' })).toBeVisible();
});

test('with no drafts the drafts region is absent', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await expect(page.getByRole('row', { name: /Tiered savings/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Drafts in this browser' })).toHaveCount(0);
});

test('duplicate asks for a new lineage name and opens the copy', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
  const dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
  await dialog.getByLabel('Name').fill('tiered_savings');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(dialog.getByText('already exists')).toBeVisible();
  await dialog.getByLabel('Name').fill('bonus_saver');
  await dialog.getByLabel('Label').fill('Bonus Saver');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bonus Saver');
  await expect(page.getByText('Copy of Tiered savings revision 1')).toBeVisible();
});

test('Enter in the duplicate name does not submit', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
  const dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
  await dialog.getByLabel('Name').fill('bonus_saver');
  await dialog.getByLabel('Name').press('Enter');
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/account-types$/);
});

test('New Account Type opens a blank draft', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New Account Type');
});

test('with the switch off the old list is shown', async ({ page }) => {
  await page.evaluate(() => localStorage.removeItem('studio.next'));
  await page.goto('#/studio/account-types?studio=old');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Account types' })).toBeVisible();
  await expect(page.locator('[data-tour="studio:duplicate:tiered_savings"]')).toHaveCount(0);
});
