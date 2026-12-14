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
