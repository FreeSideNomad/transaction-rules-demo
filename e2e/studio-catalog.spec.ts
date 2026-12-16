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

const stored = (page: import('@playwright/test').Page) => page.evaluate(() =>
  Object.values(JSON.parse(localStorage.getItem('studio.drafts.v1') ?? '{}')) as { updated_at: string; last_validation?: unknown }[]);

test('recording a validation is not an edit', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  const bar = page.getByRole('region', { name: 'Draft actions' });
  await expect(bar).toContainText('Saved');
  const before = (await stored(page))[0].updated_at;
  await expect.poll(async () => (await stored(page))[0].last_validation).toBeTruthy();
  await expect(bar.locator('[data-tour="studio:draft-state"]')).toHaveText('Valid');
  await expect(bar).toContainText('Saved');
  await expect(bar).not.toContainText('Saving');
  expect((await stored(page))[0].updated_at).toBe(before);
  await page.goto('#/studio/account-types');
  expect((await stored(page))[0].updated_at).toBe(before);
});

test('two copies of one type are told apart by name, and cannot share a new name', async ({ page }) => {
  await page.goto('#/studio/account-types');
  for (const name of ['bonus_saver', 'rainy_day']) {
    await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
    const dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('Label').fill('Tiered savings copy');
    await dialog.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings copy');
    await page.goto('#/studio/account-types');
  }
  const drafts = page.getByRole('region', { name: 'Drafts in this browser' });
  await expect(drafts.getByText('bonus_saver', { exact: true })).toBeVisible();
  await expect(drafts.getByText('rainy_day', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:duplicate:tiered_savings"]').click();
  const dialog = page.getByRole('dialog', { name: 'Duplicate Tiered savings' });
  await dialog.getByLabel('Name').fill('bonus_saver');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(dialog.getByText('already exists')).toBeVisible();
});
