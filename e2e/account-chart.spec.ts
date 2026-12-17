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

  test('the overview shows no chart, no skeleton and asks for none; ?charts=1 turns them on for later pages too, and ?charts=0 off again', async ({ page }) => {
    await page.goto('./#/accounts/detail/fixed-mortgage');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-tour="positions"]')).toBeVisible();
    // Once no skeleton is left, a chart that was asked for would be on screen.
    await expect(page.locator('.chart-skeleton')).toHaveCount(0);
    await expect(page.locator('.account-chart-panel')).toHaveCount(0);
    await expect(page.getByTestId('account-chart')).toHaveCount(0);
    expect(await page.evaluate(() => window.__chartRequests)).toBe(0);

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

  test('a mortgage chart shows its past and projection, clicks jump to the evidence, and a forecast chart does not jump', async ({ page }) => {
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

    // A forecast chart shows values without jumping: a real click at the middle of the drawn chart leaves the address
    // alone (its keys and the open-ended forecast without a chart are in src/components/account-chart.test.tsx).
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('./#/accounts/detail/fixed-mortgage-forecast');
    const forecast = chart.getByRole('group');
    await expect(forecast).toHaveAttribute('aria-label', /Projected/);
    await expect(forecast).not.toHaveClass(/chart-navigable/);
    const url = page.url();
    await forecast.focus();
    await page.keyboard.press('ArrowRight');
    await expect(chart.getByTestId('chart-live')).toContainText('Projected');
    await page.keyboard.press('Enter');
    const box = (await forecast.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect(page.url()).toBe(url);
  });

  test('at 375 px the chart fits, and reduced motion leaves no transitions on it', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#/accounts/detail/fixed-mortgage');
    const chart = page.getByTestId('account-chart');
    await expect(chart).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await chart.getByRole('group').focus();
    await page.keyboard.press('ArrowRight');
    const moving = await chart.evaluate(root =>
      [...root.querySelectorAll('*')].some(el => getComputedStyle(el).transitionDuration.split(',').some(d => parseFloat(d) > 0)));
    expect(moving).toBe(false);
  });
});
