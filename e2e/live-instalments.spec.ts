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

test('a forecast on a live account compares today with the projection and changes nothing', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await expect(page.getByText(/Business date 2026-12-31/)).toBeVisible();
  const before = await page.locator('.metrics').first().textContent();
  await page.getByRole('button', { name: 'Run forecast' }).click();
  const dialog = actionDialog(page, 'Run forecast');
  await expect(dialog).toContainText('Projects from business date 2026-12-31');
  await dialog.getByLabel('Forecast through').fill('2027-06-30');
  await dialog.getByRole('button', { name: 'Forecast', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'On 2027-06-30' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.metrics').first()).toHaveText(before ?? '');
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
