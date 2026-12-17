import { enableCharts, expect, resetWorkspace, test } from './fixtures';

declare global { interface Window { __chartRequests?: number } }

test.describe('charts off by default', () => {
  test.beforeEach(async ({ page }) => {
    // Requests go to the backend worker, out of reach of page.route: count the chart ones it is sent.
    await page.addInitScript(() => {
      window.__chartRequests = 0;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: never[]) {
        if (JSON.stringify(message ?? null).includes('/chart')) window.__chartRequests! += 1;
        return (post as (...args: unknown[]) => void).call(this, message, ...rest);
      } as typeof post;
    });
    await resetWorkspace(page);
  });

  test('the overview shows no chart, no skeleton and asks for none', async ({ page }) => {
    await page.goto('./#/accounts/detail/fixed-mortgage');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-tour="positions"]')).toBeVisible();
    // Once no skeleton is left, a chart that was asked for would be on screen.
    await expect(page.locator('.chart-skeleton')).toHaveCount(0);
    await expect(page.locator('.account-chart-panel')).toHaveCount(0);
    await expect(page.getByTestId('account-chart')).toHaveCount(0);
    expect(await page.evaluate(() => window.__chartRequests)).toBe(0);
  });

  test('?charts=1 turns them on for later pages too, and ?charts=0 off again', async ({ page }) => {
    await page.goto('./?charts=1#/accounts/detail/fixed-mortgage');
    await expect(page.getByTestId('account-chart')).toBeVisible();
    await page.goto('./#/accounts/detail/credit-card');
    await page.reload();
    await expect(page.getByTestId('account-chart')).toBeVisible();
    await page.goto('./?charts=0#/accounts/detail/fixed-mortgage');
    await expect(page.locator('[data-tour="positions"]')).toBeVisible();
    await expect(page.locator('.chart-skeleton')).toHaveCount(0);
    await expect(page.locator('.account-chart-panel')).toHaveCount(0);
    expect(await page.evaluate(() => window.__chartRequests)).toBe(0);
  });
});

test.describe('charts on', () => {
  // WebKit's persistent context shares one OPFS store per origin, so every spec starts from fresh demo data.
  test.beforeEach(async ({ page }) => { await enableCharts(page); await resetWorkspace(page); });

  test('a mortgage chart shows its past and projection, and clicks jump to the evidence', async ({ page }) => {
    await page.goto('./#/accounts/detail/fixed-mortgage');
    const chart = page.getByTestId('account-chart');
    await expect(chart.getByRole('group')).toHaveAttribute('aria-label', /Projected to 2056/);
    await chart.getByRole('group').focus();
    await page.keyboard.press('ArrowRight');
    await expect(chart.getByTestId('chart-live')).toContainText('Projected');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/schedule\?at=2027-01-01$/);
    await expect(page.locator('tr[data-date^="2027-01"]').first()).toBeInViewport();
    // A window little taller than the chart leaves the ledger below it: the jump must bring it into view.
    await page.setViewportSize({ width: 1280, height: 400 });
    await page.goto('./#/accounts/detail/fixed-mortgage');
    await chart.getByRole('group').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\?from=2026-01-16&to=2026-12-31$/);
    await expect(page.getByText('Showing 2026-01-16 to 2026-12-31')).toBeInViewport();
    // The same point again leaves the address as it is, and still brings the ledger back into view.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByText('Showing 2026-01-16 to 2026-12-31')).not.toBeInViewport();
    await chart.getByRole('group').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Showing 2026-01-16 to 2026-12-31')).toBeInViewport();
  });

  test('a card chart ends today and has a limit', async ({ page }) => {
    await page.goto('./#/accounts/detail/credit-card');
    const chart = page.getByTestId('account-chart');
    await expect(chart.getByRole('group')).not.toHaveAttribute('aria-label', /Projected/);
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
    const img = chart.getByRole('group');
    await expect(img).toHaveAttribute('aria-label', /Projected/);
    await expect(img).not.toHaveClass(/chart-navigable/);
    const url = page.url();
    await img.focus();
    await page.keyboard.press('ArrowRight');
    await expect(chart.getByTestId('chart-live')).toContainText('Projected');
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
    const img = page.getByTestId('account-chart').getByRole('group');
    await img.focus();
    await page.keyboard.press('ArrowRight');
    await expect(img).toHaveClass(/chart-navigable/);
  });

  test('reduced motion leaves no transitions on the chart', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#/accounts/detail/fixed-mortgage');
    const chart = page.getByTestId('account-chart');
    await expect(chart).toBeVisible();
    await chart.getByRole('group').focus();
    await page.keyboard.press('ArrowRight');
    const moving = await chart.evaluate(root =>
      [...root.querySelectorAll('*')].some(el => getComputedStyle(el).transitionDuration.split(',').some(d => parseFloat(d) > 0)));
    expect(moving).toBe(false);
  });

  test('the chart is one labelled group and announces the active point in a persistent live region', async ({ page }) => {
    await page.goto('./#/accounts/detail/fixed-mortgage');
    const chart = page.getByTestId('account-chart');
    await expect(chart.getByRole('group')).toHaveAttribute('aria-roledescription', 'chart');
    const live = chart.getByTestId('chart-live');
    await expect(live).toHaveText('');
    await chart.getByRole('group').focus();
    await page.keyboard.press('ArrowRight');
    await expect(live).toContainText('Projected');
    await expect(chart.locator('.chart-tooltip')).toHaveAttribute('aria-hidden', 'true');
  });
});
