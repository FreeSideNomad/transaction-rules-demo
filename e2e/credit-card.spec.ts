import type { Page } from '@playwright/test';
import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const metric = (page: Page, name: string) => page.locator('.metrics section').filter({ hasText: name }).locator('strong');

test('the revolving card opens with its figures, takes a payment and keeps it after a reload', async ({ page }) => {
  await page.goto('#/accounts/credit-card');
  await expect(page.getByRole('heading', { name: 'Revolving card', level: 1, exact: true })).toBeVisible();
  await expect(page.getByText('Revolving credit card · USD · Business date 2027-02-10')).toBeVisible();
  await expect(metric(page, 'Fees')).toHaveText('$10.00');
  await expect(metric(page, 'Cash advances')).toHaveText('$200.00');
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
  await expect(metric(page, 'Fees')).toHaveText('$0.00');
  await expect(metric(page, 'Cash advances')).toHaveText('$110.00');

  await page.reload();
  await expect(metric(page, 'Fees')).toHaveText('$0.00');
  await expect(metric(page, 'Cash advances')).toHaveText('$110.00');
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
    'Payment to billed interest $0.00',
    'Payment to fees $10.00 · Fees, Payment to allocate',
    'Payment to cash advances $90.00 · Cash advances, Payment to allocate',
    'Payment to purchases $0.00',
    'Payment to balance transfers $0.00',
  ]);
  await expect(history.locator('tbody tr').filter({ hasText: 'Triggered by Payment' }).first()).toContainText('Payment to fees');
});
