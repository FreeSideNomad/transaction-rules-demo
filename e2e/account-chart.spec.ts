import { expect, resetWorkspace, test } from './fixtures';

// WebKit's persistent context shares one OPFS store per origin, so every spec starts from fresh demo data.
test.beforeEach(async ({ page }) => { await resetWorkspace(page); });

test('a mortgage chart shows its past and projection, and clicks jump to the evidence', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  const chart = page.getByTestId('account-chart');
  await expect(chart.getByRole('img')).toHaveAttribute('aria-label', /Projected to 2056/);
  await chart.getByRole('img').focus();
  await page.keyboard.press('ArrowRight');
  await expect(chart.getByRole('status')).toContainText('Projected');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/schedule\?at=2027-01-01$/);
  await expect(page.locator('tr[data-date^="2027-01"]').first()).toBeInViewport();
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await chart.getByRole('img').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?from=2026-01-16&to=2026-12-31$/);
  await expect(page.getByText('Showing 2026-01-16 to 2026-12-31')).toBeVisible();
});

test('a card chart ends today and has a limit', async ({ page }) => {
  await page.goto('./#/accounts/detail/credit-card');
  const chart = page.getByTestId('account-chart');
  await expect(chart.getByRole('img')).not.toHaveAttribute('aria-label', /Projected/);
  await expect(chart).toContainText('Limit');
});

// The seeded certificate of deposit matured before the business date, so it has no projected
// points; the personal loan matures on 2027-01-15, after it.
test('the table lists every point', async ({ page }) => {
  await page.goto('./#/accounts/detail/personal-loan');
  const chart = page.getByTestId('account-chart');
  await chart.getByRole('button', { name: 'Show as table' }).click();
  await expect(chart.getByRole('table').getByRole('row').nth(1)).toContainText('Posted');
  await expect(chart.getByRole('table')).toContainText('Projected');
});

test('at 375 px the chart fits', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await expect(page.getByTestId('account-chart')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
