import { confirmOpening, actionDialog, expect, panel, resetWorkspace, runInDialog, savingsLink, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('lists the seeded demo accounts', async ({ page }) => {
  for (const name of ['Tiered Savings', 'Tiered savings · forecast', 'Fixed Mortgage', 'Fixed Mortgage · forecast', 'Calendar Mortgage', 'Revolving card', 'Revolving card · twin']) {
    await expect(page.getByRole('link', { name: 'Open ' + name, exact: true })).toBeVisible();
  }
  // Catalog products add accounts; every seeded account is listed, none filtered.
  await expect(page.getByText(/^(\d+) of \1 accounts$/)).toBeVisible();
});

test('live mortgages list their next payment, not a paid-off balance', async ({ page }) => {
  const row = (name: string) => page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Open ' + name, exact: true }) });
  const fixed = row('Fixed Mortgage');
  await expect(fixed).toContainText('Monthly payment');
  await expect(fixed).not.toContainText('USD 0.00');
  // The first unposted instalment, due 2027-01-15.
  await expect(fixed).toContainText('USD 2,761.79');
  const tracker = row('Tracker Mortgage');
  await expect(tracker).toContainText('Monthly payment');
  await expect(tracker).not.toContainText('USD 0.00');
  // The first unposted instalment, due 2027-01-29: the 2026-12-31 slot posted when the year-end day opened.
  await expect(tracker).toContainText('USD 2,463.01');
  // A live account without instalments still lists its summary position.
  await expect(row('Tiered Savings')).toContainText('Balance');
});

test('a forecast mortgage lists its first payment', async ({ page }) => {
  const forecast = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Open Fixed Mortgage · forecast', exact: true }) });
  await expect(forecast).toContainText('Monthly payment');
  await expect(forecast).not.toContainText('USD 0.00');
  await expect(forecast).toContainText('USD 2,761.79');
});

test('a live mortgage leads its overview with its next payment', async ({ page }) => {
  await page.getByRole('link', { name: 'Open Fixed Mortgage', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fixed Mortgage', level: 1 })).toBeVisible();
  const first = page.locator('.metrics').first().locator('section').first();
  await expect(first).toContainText('Monthly payment');
  await expect(first).toContainText('USD 2,761.79');
});

test('a forecast mortgage leads its overview with its first payment', async ({ page }) => {
  await page.getByRole('link', { name: 'Open Fixed Mortgage · forecast', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fixed Mortgage · forecast', level: 1 })).toBeVisible();
  const first = page.locator('.metrics').first().locator('section').first();
  await expect(first).toContainText('Monthly payment');
  await expect(first).toContainText('USD 2,761.79');
});

test('a backdated deposit and a day end on savings survive a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Open Tiered Savings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect(page.getByText('Business date 2026-12-31')).toBeVisible();
  const history = panel(page, 'Posting history');

  // The history traces the balance only and hides accruals; adjustments recalculate accrued interest.
  const adjustments = history.getByRole('cell', { name: 'Adjustment', exact: true });
  async function traceAccrued() {
    await history.getByRole('button', { name: /Trace positions/ }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Interest earned' }).click();
    await page.keyboard.press('Escape');
    await expect(history.getByRole('columnheader', { name: 'Running Interest earned' })).toBeVisible();
    await history.getByLabel('Show accruals').check();
    await expect(history.getByRole('cell', { name: 'Daily interest' }).first()).toBeVisible();
  }
  // A year of accruals fills many pages: the adjustments are counted under an origin filter that leaves only them.
  const onlyAdjustments = async () => {
    await history.getByLabel('External').uncheck();
    await history.getByLabel('Engine').uncheck();
  };
  await traceAccrued();
  await onlyAdjustments();
  await expect(adjustments).toHaveCount(0);

  await runInDialog(page, 'Deposit', 'Post', async dialog => {
    await dialog.getByLabel('Amount', { exact: true }).fill('10000');
    await dialog.getByLabel('Value date').fill('2026-12-29');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('cell', { name: 'Adjustment', exact: true }).first()).toBeVisible();
  });

  await expect(adjustments.first()).toBeVisible();
  const count = await adjustments.count();
  await history.getByLabel('External').check();
  await expect(history.getByRole('cell', { name: '2026-12-29' }).first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await traceAccrued();
  await onlyAdjustments();
  await expect(adjustments).toHaveCount(count);

  await runInDialog(page, 'Run day ends', 'Run', async dialog => {
    await dialog.getByLabel('Run through').fill('2027-01-06');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByText('2027-01-06', { exact: true })).toBeVisible();
  });
  await expect(page.getByText('Business date 2027-01-06')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Business date 2027-01-06')).toBeVisible();
  await traceAccrued();
  await onlyAdjustments();
  await expect(adjustments).toHaveCount(count);
});

test('a saved mortgage scenario and an account override survive a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Open Fixed Mortgage · forecast', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fixed Mortgage', level: 1 })).toBeVisible();
  const schedule = panel(page, 'Instalment schedule');
  await expect(schedule.getByRole('cell', { name: '2026-02-15' })).toBeVisible();
  await expect(schedule.getByRole('cell', { name: 'Fixed', exact: true })).toHaveCount(0);

  // A forecast preview is read-only.
  await page.getByRole('button', { name: 'Run forecast' }).click();
  const forecast = actionDialog(page, 'Run forecast');
  await forecast.getByLabel('Forecast through').fill('2026-03-15');
  await forecast.getByRole('button', { name: 'Forecast', exact: true }).click();
  await expect(forecast.getByRole('heading', { name: 'Preview' })).toBeVisible();
  await expect(forecast.getByRole('button', { name: /^Apply/ })).toHaveCount(0);
  // Once the result shows, the footer only offers Close; editing the date brings Forecast back.
  await expect(forecast.getByRole('button', { name: 'Forecast', exact: true })).toHaveCount(0);
  await expect(forecast.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
  await expect(forecast.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await forecast.getByLabel('Forecast through').fill('2026-04-15');
  await expect(forecast.getByRole('button', { name: 'Forecast', exact: true })).toBeVisible();
  await expect(forecast.getByRole('heading', { name: 'Preview' })).toHaveCount(0);
  await forecast.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(forecast).toHaveCount(0);
  const preview = panel(page, 'Preview');

  // Save a scenario: a payment holiday on the first instalment.
  await runInDialog(page, 'Re-solve instalments', 'Solve', async dialog => {
    await dialog.getByRole('button', { name: 'Fix an instalment' }).click();
    await expect(dialog.getByLabel('Instalment 1')).toHaveValue('2026-02-15');
    await dialog.getByLabel('Fixed amount 1').fill('0');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  });
  const fixedRow = schedule.getByRole('row').filter({ has: page.getByRole('cell', { name: '2026-02-15' }) });
  await expect(fixedRow.getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();

  await page.reload();
  await expect(fixedRow.getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();
  await expect(fixedRow.getByRole('cell', { name: /USD 0\.00/ })).toBeVisible();

  // Override the interest rate table from the next year onward.
  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await page.getByRole('button', { name: 'Account override', exact: true }).click();
  const override = actionDialog(page, 'Account override');
  await override.getByLabel('Override type').selectOption('rate');
  await override.getByLabel('Effective from').fill('2027-01-15');
  await override.getByLabel('Rate for tier 1').fill('0.06');
  await expect(override).toContainText('From 2027-01-15 onward.');
  await override.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(override.getByText('changed instalments')).toBeVisible();
  await override.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(override).toHaveCount(0);
  await expect(panel(page, 'Override applied')).toBeVisible();

  await page.reload();
  const terms = panel(page, 'Account terms');
  await expect(terms.getByText(/2027-01-15 onward/)).toBeVisible();
  await page.getByRole('link', { name: 'Forecast', exact: true }).click();
  await expect(fixedRow.getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();
});

test('a mortgage opens from its loan amount and term', async ({ page }) => {
  await page.goto('#/accounts/new/fixed-mortgage-v1');
  await expect(page.getByLabel('Term')).toHaveValue('30');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(page.getByLabel('Account name')).toBeFocused();
  await expect(page.getByLabel('Account name')).toHaveAccessibleDescription('Enter an account name.');
  await page.getByLabel('Account mode').selectOption('forecast');
  await page.getByLabel('Account name').fill('Smoke mortgage');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(page.getByLabel('Loan amount')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Loan amount')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('Loan amount is required.');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(panel(page, 'Opening preview').locator('dl div').filter({ hasText: 'Maturity date' }).locator('dd')).toHaveText('2057-03-15');
  await confirmOpening(page);
  await expect(panel(page, 'Instalment schedule').getByRole('cell', { name: '2027-04-15' })).toBeVisible();
});

// `selectOption` sets the value and fires both events at once; a user's keystroke does not.
test('mode and currency keep what is chosen at the keyboard', async ({ page }) => {
  await page.goto('#/accounts/new/tiered-savings-v2');
  const currency = page.getByLabel('Currency');
  await currency.focus();
  await page.keyboard.press('g');
  await expect(currency).toHaveValue('GBP');
  const mode = page.getByLabel('Account mode');
  await mode.focus();
  await page.keyboard.press('f');
  await expect(mode).toHaveValue('forecast');
  await expect(page.getByLabel('Initial deposit')).toHaveCount(0);
  await expect(currency).toHaveValue('GBP');
});

// Its own context: the second tab must not outlive the test in the worker's shared one.
test.describe(() => {
  test.use({ freshContext: true });

  test('a second tab is locked out until the first closes and it is reloaded', async ({ context, page }) => {
    const second = await context.newPage();
    await second.goto(page.url());
    const locked = second.getByRole('alert').filter({ hasText: 'open in another tab' });
    await expect(locked).toBeVisible({ timeout: 20_000 });
    await expect(locked).toContainText('reload');
    expect(await second.evaluate(() => window.__resetWorkspace!())).toBe(423);

    await page.close();
    // The lock is free and the locked tab has not queued a request for it, so it stays locked.
    await expect.poll(() => second.evaluate(async () => {
      const { held = [], pending = [] } = await navigator.locks.query();
      return held.length + pending.length;
    })).toBe(0);
    await expect(locked).toBeVisible();

    await locked.getByRole('button', { name: 'Reload' }).click();
    await expect(savingsLink(second)).toBeVisible();
  });
});
