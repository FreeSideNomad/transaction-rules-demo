import type { Locator, Page } from '@playwright/test';
import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const metric = (page: Page, name: string) => page.locator('.metrics section').filter({ hasText: name }).locator('strong');

test('the revolving card opens with its figures, takes a payment and keeps it after a reload', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await expect(page.getByRole('heading', { name: 'Revolving card', level: 1, exact: true })).toBeVisible();
  await expect(page.getByText('Revolving credit card · USD · Business date 2027-02-10')).toBeVisible();
  await expect(metric(page, 'Fees')).toHaveText('USD 10.00');
  await expect(metric(page, 'Cash advances')).toHaveText('USD 200.00');
  await expect(page.locator('header.page-title').getByRole('button')).toHaveText([
    'Purchase', 'Cash advance', 'Balance transfer', 'Payment', 'Run day ends',
  ]);

  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  const editor = panel(page, 'Payment');
  await editor.getByLabel('Amount', { exact: true }).fill('100');
  await editor.getByLabel('Value date').fill('2027-02-10');
  await editor.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = panel(page, 'Preview');
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(preview).toHaveCount(0);
  await expect(metric(page, 'Fees')).toHaveText('USD 0.00');
  await expect(metric(page, 'Cash advances')).toHaveText('USD 110.00');

  await page.reload();
  await expect(metric(page, 'Fees')).toHaveText('USD 0.00');
  await expect(metric(page, 'Cash advances')).toHaveText('USD 110.00');
});

test('a payment lists the postings it triggered, and each of them names the payment', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await page.getByRole('button', { name: 'Payment', exact: true }).click();
  const editor = panel(page, 'Payment');
  await editor.getByLabel('Amount', { exact: true }).fill('100');
  await editor.getByLabel('Value date').fill('2027-02-10');
  await editor.getByRole('button', { name: 'Preview', exact: true }).click();
  await panel(page, 'Preview').getByRole('button', { name: 'Apply preview' }).click();

  const history = panel(page, 'Posting history');
  await expect(history.locator('tbody tr').filter({ hasText: 'Triggered postings (5)' })).toHaveCount(1);
  await history.getByRole('button', { name: /Trace positions/ }).click();
  for (const name of ['Fees', 'Cash advances', 'Purchases']) {
    const item = page.getByRole('menuitemcheckbox', { name, exact: true });
    if (await item.getAttribute('aria-checked') === 'true') await item.click();
  }
  await page.getByRole('menuitemcheckbox', { name: 'Payment to allocate', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(history.locator('tbody tr')).toHaveCount(3);
  await expect(history.locator('tbody tr').filter({ hasText: 'Triggered by Payment' })).toHaveCount(2);
  const payment = history.locator('tbody tr').filter({ hasText: 'Triggered postings (5)' });
  await payment.getByText('Triggered postings (5)').click();
  await expect(payment.locator('li')).toHaveText([
    'Payment to billed interest USD 0.00',
    'Payment to fees USD 10.00 · Fees, Payment to allocate',
    'Payment to cash advances USD 90.00 · Cash advances, Payment to allocate',
    'Payment to purchases USD 0.00',
    'Payment to balance transfers USD 0.00',
  ]);
  await expect(history.locator('tbody tr').filter({ hasText: 'Triggered by Payment' }).first()).toContainText('Payment to fees');
});

async function applyAction(page: Page, button: string, fill: (editor: Locator) => Promise<void>, heading = button) {
  await page.getByRole('button', { name: button, exact: true }).click();
  const editor = panel(page, heading);
  await fill(editor);
  await editor.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = panel(page, 'Preview');
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(preview).toHaveCount(0);
}

const runDayEnds = (page: Page, through: string) => applyAction(page, 'Run day ends', async editor => {
  await editor.getByLabel('Run through').fill(through);
});

const pay = (page: Page, amount: string, date: string) => applyAction(page, 'Payment', async editor => {
  await editor.getByLabel('Amount', { exact: true }).fill(amount);
  await editor.getByLabel('Value date').fill(date);
});

const ledgerRow = (page: Page, text: string | RegExp) => panel(page, 'Posting history').locator('tbody tr').filter({ hasText: text });

test('a late-fee waiver on one card shows up when it is compared with its twin', async ({ page }) => {
  // 1. Waive the late fee on the card only. The engine refuses account rules that start before the
  // business date, so the waiver starts on the card's business date, 2027-02-10.
  await page.goto('#/accounts/credit-card/terms');
  await page.getByRole('button', { name: 'Account override', exact: true }).click();
  await page.getByLabel('Override type').selectOption({ label: 'Change posting rule' });
  await page.locator('select').filter({ has: page.getByRole('option', { name: 'late_fee · Scheduled posting' }) }).selectOption({ label: 'late_fee · Scheduled posting' });
  await page.getByLabel('Rule change').selectOption({ label: 'Suppress rule' });
  await page.getByLabel('Effective from').fill('2027-02-10');
  await page.getByLabel('Ends before (optional)').fill('2027-03-01');
  await page.getByRole('button', { name: 'Preview override' }).click();
  await panel(page, 'Preview').getByRole('button', { name: 'Apply preview' }).click();
  await expect(panel(page, 'Override applied')).toBeVisible();
  const overrides = panel(page, 'Account terms').locator('section.term-section').filter({ has: page.getByRole('heading', { name: /^Overrides/ }) });
  await expect(overrides.getByRole('heading', { name: 'Overrides (1)', level: 3 })).toBeVisible();
  const waiver = overrides.locator('.term-row').filter({ hasText: 'Late fee' });
  await expect(waiver).toHaveCount(1);
  await expect(waiver).toContainText('2027-02-10 to 2027-03-01 (exclusive)');
  await expect(waiver.locator('.badge')).toHaveText(['Scheduled transaction', 'In effect']);

  // 2 and 3. Both cards run to 2027-02-17 and take the same 100 payment.
  for (const id of ['credit-card', 'credit-card-twin']) {
    await page.goto('#/accounts/' + id);
    await runDayEnds(page, '2027-02-17');
    await pay(page, '100', '2027-02-17');
  }

  // The waived card has no late fee, so the payment clears the $10.00 of fees and puts $90.00 on cash advances.
  await page.goto('#/accounts/credit-card');
  await ledgerRow(page, 'Triggered postings (5)').getByText('Triggered postings (5)').click();
  const cardPayment = ledgerRow(page, 'Triggered postings (5)');
  await expect(cardPayment.locator('li').filter({ hasText: 'Payment to fees' })).toContainText('USD 10.00');
  await expect(cardPayment.locator('li').filter({ hasText: 'Payment to cash advances' })).toContainText('USD 90.00');

  // The twin charged a $35.00 late fee on 2027-02-16, so its payment clears $45.00 of fees and $55.00 of cash advances.
  await page.goto('#/accounts/credit-card-twin');
  await expect(ledgerRow(page, 'Late fee').filter({ hasText: '2027-02-16' }).first()).toContainText('USD 35.00');
  await ledgerRow(page, 'Triggered postings (5)').getByText('Triggered postings (5)').click();
  const twinPayment = ledgerRow(page, 'Triggered postings (5)');
  await expect(twinPayment.locator('li').filter({ hasText: 'Payment to fees' })).toContainText('USD 45.00');
  await expect(twinPayment.locator('li').filter({ hasText: 'Payment to cash advances' })).toContainText('USD 55.00');

  // 4. Run the card on to 2027-03-01 and read the interest it billed.
  await page.goto('#/accounts/credit-card');
  await runDayEnds(page, '2027-03-01');
  await panel(page, 'Posting history').getByRole('button', { name: /Trace positions/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Billed interest', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(ledgerRow(page, 'Purchase interest billed').filter({ hasText: '2027-02-28' }).first()).toBeVisible();

  // Cash interest accrued can be traced too. Purchase interest accrued cannot: its grace-period waiver is an
  // internal posting, and the journal deliberately keeps no running total for it.
  const traces = panel(page, 'Posting history').getByRole('button', { name: /Trace positions/ });
  await traces.click();
  for (const name of ['Billed interest', 'Fees', 'Cash advances', 'Purchases']) {
    const item = page.getByRole('menuitemcheckbox', { name, exact: true });
    if (await item.getAttribute('aria-checked') === 'true') await item.click();
  }
  await page.getByRole('menuitemcheckbox', { name: 'Cash interest accrued', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(ledgerRow(page, 'Cash interest accrual').first()).toBeVisible();
  // The ledger shows 20 rows a page, and the billing row is on the second.
  await panel(page, 'Posting history').getByRole('button', { name: 'Next' }).click();
  await expect(ledgerRow(page, 'Cash interest billed').filter({ hasText: '2027-02-28' })).toContainText('USD 3.16');

  // The twin runs on to 2027-03-01 as well, so both cards sit on one business date and the page has no warning.
  await page.goto('#/accounts/credit-card-twin');
  await runDayEnds(page, '2027-03-01');

  // 5. Compare, from the card.
  await page.goto('#/accounts/credit-card');
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await page.getByLabel('Compare with').selectOption({ label: 'Revolving card · twin' });
  await expect(page).toHaveURL(/#\/accounts\/detail\/credit-card\/compare\?with=credit-card-twin$/);
  await expectComparison(page);

  // 6. A reload keeps the choice and the numbers.
  await page.reload();
  await expectComparison(page);
});

// The figures here are the ones the app showed. Both cards are at 2027-03-01. After the payments the
// fees are cleared on both (0 and 0). The twin's payment spent $35.00 more on its late fee, so $35.00
// less went to cash advances: 110 against 145. Interest rows are not asserted, as they also move with
// the late fee and the billing run.
async function expectComparison(page: Page) {
  const compare = panel(page, 'Compare');
  await expect(compare.getByLabel('Compare with')).toHaveValue('credit-card-twin');
  await expect(compare.getByRole('table', { name: /^Positions on/ })).toBeVisible();
  await expect(compare.getByText('The accounts are at different business dates')).toHaveCount(0);

  const positions = compare.getByRole('table', { name: /^Positions on/ });
  await expect(positions.getByRole('columnheader')).toHaveText(['Position', 'Revolving card', 'Revolving card · twin', 'Difference']);
  await expect(positions.getByRole('row').filter({ hasText: 'Cash advances' }).getByRole('cell'))
    .toHaveText(['USD 110.00', 'USD 145.00', 'USD +35.00 more on Revolving card · twin']);
  await expect(positions.getByRole('row').filter({ hasText: 'Fees' }).getByRole('cell'))
    .toHaveText(['USD 0.00', 'USD 0.00', 'USD 0.00 no difference']);

  // The waiver is the card's only override.
  const overrides = compare.getByRole('table', { name: 'Account overrides by account' });
  await expect(overrides.getByRole('row')).toHaveCount(2);
  const waiver = overrides.getByRole('row').filter({ hasText: 'late_fee' });
  await expect(waiver.getByRole('rowheader')).toHaveText('late_fee · Scheduled posting');
  await expect(waiver.getByRole('cell')).toHaveText(['2027-02-10 to 2027-03-01', 'Revolving card']);

  // Only the twin charged a late fee, on 2027-02-16.
  const postings = compare.getByRole('table', { name: 'Postings that only one account has' });
  await expect(postings.getByRole('row').filter({ hasText: 'Late fee' }).getByRole('cell'))
    .toHaveText(['2027-02-16', 'Late fee', 'USD 35.00', 'Revolving card · twin']);
  await expect(postings.getByRole('row').filter({ hasText: 'Late fee' })).toHaveCount(1);
}
