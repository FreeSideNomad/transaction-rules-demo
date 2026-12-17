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
  // A window little taller than the chart leaves the ledger below it: the jump must bring it into view.
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await chart.getByRole('img').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?from=2026-01-16&to=2026-12-31$/);
  await expect(page.getByText('Showing 2026-01-16 to 2026-12-31')).toBeInViewport();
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

test('a forecast chart shows values without jumping, and an open-ended forecast has none', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage-forecast');
  const chart = page.getByTestId('account-chart');
  const img = chart.getByRole('img');
  await expect(img).toHaveAttribute('aria-label', /Projected/);
  await expect(img).not.toHaveClass(/chart-navigable/);
  const url = page.url();
  await img.focus();
  await page.keyboard.press('ArrowRight');
  await expect(chart.getByRole('status')).toContainText('Projected');
  await page.keyboard.press('Enter');
  const box = (await img.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(page.url()).toBe(url);

  await page.goto('./#/accounts/detail/tiered-savings-forecast');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-tour="nav:history"]')).toHaveText('Forecast');
  await expect(page.locator('.chart-skeleton')).toHaveCount(0);
  await expect(page.getByTestId('account-chart')).toHaveCount(0);
  await expect(page.locator('.account-chart-panel')).toHaveCount(0);
});

test('a live chart points at what it leads to', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  const img = page.getByTestId('account-chart').getByRole('img');
  await img.focus();
  await page.keyboard.press('ArrowRight');
  await expect(img).toHaveClass(/chart-navigable/);
});
