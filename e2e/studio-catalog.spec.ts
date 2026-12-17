import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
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

test('New Account Type opens a blank draft', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New Account Type');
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
