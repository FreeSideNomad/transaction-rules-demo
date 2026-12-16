import { confirmOpening, expect, panel, resetWorkspace, runInDialog, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a new balloon mortgage opens with its balloon as the fixed last instalment', async ({ page }) => {
  await page.goto('#/accounts/new/balloon-mortgage-v1');
  await page.getByLabel('Account mode').selectOption('forecast');
  await page.getByLabel('Account name').fill('Opened balloon');
  await page.getByLabel('Opening date').fill('2025-01-31');
  await page.getByLabel('Loan amount').fill('500000');
  await page.getByLabel('Maturity date').fill('2030-06-30');
  await expect(page.getByLabel('Balloon payment')).toHaveValue('150000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('heading', { name: 'Opened balloon', level: 1 })).toBeVisible();

  const schedule = panel(page, 'Instalment schedule');
  const rows = schedule.locator('tbody tr');
  // 65 instalments, 20 to a page.
  await expect(schedule.getByText('Page 1 of 4')).toBeVisible();
  await expect(rows.first()).toContainText('2025-02-28');
  await expect(rows.first()).toContainText('USD 6,944.60');
  await expect(rows.first().getByRole('cell', { name: 'Fixed', exact: true })).toHaveCount(0);
  for (let page = 1; page < 4; page++) await schedule.getByRole('button', { name: 'Next' }).click();
  await expect(schedule.getByText('Page 4 of 4')).toBeVisible();
  await expect(rows).toHaveCount(5);
  await expect(rows.last()).toContainText('2030-06-28');
  await expect(rows.last()).toContainText('USD 150,000.00');
  await expect(rows.last().getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();
});

test('a new revolving credit facility bills its negotiated interest and commitment fee', async ({ page }) => {
  await page.goto('#/accounts/new/revolving-credit-facility-v1');
  await page.getByLabel('Account name').fill('Opened facility');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Facility limit').fill('1000000');
  await page.getByLabel('Initial drawdown').fill('400000');
  await expect(page.getByLabel('Negotiated drawn rate')).toHaveValue('3.65');
  await expect(page.getByLabel('Utilisation fee')).toHaveValue('0.365');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('heading', { name: 'Opened facility', level: 1 })).toBeVisible();

  await runInDialog(page, 'Run day ends', 'Run', async dialog => {
    await dialog.getByLabel('Run through').fill('2027-03-01');
  });

  const metrics = page.locator('.metrics').first();
  const figure = (label: string) => metrics.locator('section').filter({ hasText: label });
  await expect(figure('Interest billed')).toContainText('USD 2,500.00');
  await expect(figure('Commitment fee billed')).toContainText('USD 672.00');
  await expect(figure('Drawn balance')).toContainText('USD 400,000.00');
});
