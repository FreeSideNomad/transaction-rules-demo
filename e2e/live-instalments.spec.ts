import { actionDialog, expect, panel, resetWorkspace, test } from './fixtures';

// WebKit's persistent context shares one OPFS store per origin, so every spec starts from fresh demo data.
test.beforeEach(async ({ page }) => { await resetWorkspace(page); });

test('re-solving a live mortgage offers only future instalments', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await page.getByRole('button', { name: 'Re-solve instalments' }).click();
  const dialog = actionDialog(page, 'Re-solve instalments');
  await expect(dialog).toContainText('Posted instalments stay as they are.');
  await dialog.getByRole('button', { name: 'Fix an instalment' }).click();
  const options = dialog.getByLabel('Instalment 1').locator('option');
  await expect(options.first()).toHaveText('2027-01-15');
  const dates = await options.allTextContents();
  expect(dates.length).toBeGreaterThan(0);
  expect(dates.every(date => date > '2026-12-31')).toBe(true);
});

test('the schedule address of an account without a schedule shows its default section', async ({ page }) => {
  await page.goto('./#/accounts/detail/everyday-checking/schedule');
  await expect(page.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Schedule' })).toHaveCount(0);
});

test('a live forecast cannot end on or before the business date', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await expect(page.getByText(/Business date 2026-12-31/)).toBeVisible();
  await page.getByRole('button', { name: 'Run forecast' }).click();
  await expect(actionDialog(page, 'Run forecast').getByLabel('Forecast through')).toHaveAttribute('min', '2027-01-01');
});
