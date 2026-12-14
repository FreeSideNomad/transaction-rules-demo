import { expect, test as base, webkit, type Page } from '@playwright/test';

// WebKit's ephemeral (private) contexts refuse OPFS: `navigator.storage.getDirectory()` fails
// with UnknownError. A persistent context supports it, as Safari does outside private mode.
// Its OPFS data outlives the profile folder on macOS (Playwright's WebKit keeps it per origin under
// ~/Library/WebKit/org.webkit.Playwright), so the reset below is what isolates WebKit tests.
const test = base.extend({
  context: async ({ browserName, context, baseURL, headless, viewport }, use, testInfo) => {
    if (browserName !== 'webkit') return use(context);
    const persistent = await webkit.launchPersistentContext(testInfo.outputPath('profile'), { baseURL, headless, viewport });
    await use(persistent);
    await persistent.close();
  },
});

declare global {
  interface Window { __resetWorkspace?: () => Promise<number> }
}

const savingsLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered Savings' });
const panel = (page: Page, heading: string) =>
  page.locator('section.panel').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

// Restore the seed data through the app's own transport, then start from a fresh page.
test.beforeEach(async ({ page }) => {
  await page.goto('');
  await expect(savingsLink(page)).toBeVisible();
  expect(await page.evaluate(() => window.__resetWorkspace!())).toBe(204);
  await page.reload();
  await expect(savingsLink(page)).toBeVisible();
});

test('lists the three seeded demo accounts', async ({ page }) => {
  for (const name of ['Tiered Savings', 'Fixed Mortgage', 'Calendar Mortgage']) {
    await expect(page.getByRole('link', { name: 'Open ' + name, exact: true })).toBeVisible();
  }
  await expect(page.getByText('3 of 3 accounts')).toBeVisible();
});

test('a backdated deposit and a day end on savings survive a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Open Tiered Savings' }).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect(page.getByText('Business date 2027-01-04')).toBeVisible();
  const history = panel(page, 'Posting history');

  // The history traces the balance only; adjustments recalculate accrued interest.
  const adjustments = history.getByRole('cell', { name: 'Adjustment', exact: true });
  async function traceAccrued() {
    await history.getByRole('button', { name: /Trace positions/ }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Accrued' }).click();
    await page.keyboard.press('Escape');
    await expect(history.getByRole('columnheader', { name: 'Running Accrued' })).toBeVisible();
  }
  await traceAccrued();
  await expect(adjustments).toHaveCount(0);

  await page.getByRole('button', { name: 'Post transaction' }).click();
  await page.getByLabel('Transaction type').selectOption('deposit');
  await page.getByLabel('Amount', { exact: true }).fill('10000');
  await page.getByLabel('Value date').fill('2027-01-02');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = panel(page, 'Preview');
  await expect(preview.getByRole('cell', { name: 'Adjustment', exact: true }).first()).toBeVisible();
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(preview).toHaveCount(0);

  await expect(adjustments.first()).toBeVisible();
  const count = await adjustments.count();
  await expect(history.getByRole('cell', { name: '2027-01-02' }).first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await traceAccrued();
  await expect(adjustments).toHaveCount(count);

  await page.getByRole('button', { name: 'Run day ends' }).click();
  await page.getByLabel('Target business date').fill('2027-01-10');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(preview.getByText('2027-01-10', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(page.getByText('Business date 2027-01-10')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Business date 2027-01-10')).toBeVisible();
  await traceAccrued();
  await expect(adjustments).toHaveCount(count);
});

test('a saved mortgage scenario and an account override survive a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Open Fixed Mortgage' }).click();
  await expect(page.getByRole('heading', { name: 'Fixed Mortgage', level: 1 })).toBeVisible();
  const schedule = panel(page, 'Instalment schedule');
  await expect(schedule.getByRole('cell', { name: '2025-02-15' })).toBeVisible();
  await expect(schedule.getByRole('cell', { name: 'Fixed', exact: true })).toHaveCount(0);

  // A forecast preview is read-only.
  await page.getByRole('button', { name: 'Run forecast' }).click();
  await page.getByLabel('Forecast through').fill('2026-01-15');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = panel(page, 'Preview');
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Apply preview' })).toHaveCount(0);

  // Save a scenario: a payment holiday on the first instalment.
  await page.getByRole('button', { name: 'Solve instalments' }).click();
  await page.getByRole('button', { name: 'Fix an instalment' }).click();
  await expect(page.getByLabel('Instalment 1')).toHaveValue('2025-02-15');
  await page.getByLabel('Fixed amount 1').fill('0');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(preview).toBeVisible();
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(preview).toHaveCount(0);
  const fixedRow = schedule.getByRole('row').filter({ has: page.getByRole('cell', { name: '2025-02-15' }) });
  await expect(fixedRow.getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();

  await page.reload();
  await expect(fixedRow.getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();
  await expect(fixedRow.getByRole('cell', { name: /\$0\.00/ })).toBeVisible();

  // Override the interest rate table from the next year onward.
  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await page.getByRole('button', { name: 'Add account override' }).click();
  await page.getByLabel('Override type').selectOption('rate');
  await page.getByLabel('Effective from').fill('2026-01-15');
  await page.getByLabel('Rate for tier 1').fill('0.06');
  await page.getByRole('button', { name: 'Preview override' }).click();
  await expect(preview.getByText('changed instalments')).toBeVisible();
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(panel(page, 'Override applied')).toBeVisible();

  await page.reload();
  const terms = panel(page, 'Account terms');
  await expect(terms.getByText(/2026-01-15 onward/)).toBeVisible();
  await page.getByRole('link', { name: 'Forecast', exact: true }).click();
  await expect(fixedRow.getByRole('cell', { name: 'Fixed', exact: true })).toBeVisible();
});

test('a mortgage opens from its loan amount and term', async ({ page }) => {
  await page.goto('#/accounts/new/fixed-mortgage-v1');
  await expect(page.getByLabel('Term')).toHaveValue('30');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(page.getByLabel('Account name')).toBeFocused();
  await expect(page.getByLabel('Account name')).toHaveAccessibleDescription('Enter an account name.');
  await page.getByLabel('Account name').fill('Smoke mortgage');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(page.getByLabel('Loan amount')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Loan amount')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveText('Loan amount is required.');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(panel(page, 'Opening preview').getByText('2057-03-15')).toBeVisible();
  await page.getByRole('button', { name: 'Open account' }).click();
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
