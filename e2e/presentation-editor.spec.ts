import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('the mortgage revision reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fixed-rate mortgage · revision 1');
  const opening = panel(page, 'Opening');
  await expect(opening).toContainText('Asks for: Loan amount (USD, required, at least 1), Term (years, 1–40, default 30).');
  await expect(opening).toContainText('Sets: advance = Loan amount; payment = 0; end_date = opening date + Term years.');
  await expect(opening).toContainText('Then: solves instalments from opening date, adjusting the final instalment.');
  const positions = page.getByRole('table', { name: 'Positions' });
  await expect(positions.getByRole('row', { name: /principal Outstanding principal/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Actions' }).getByRole('row', { name: /Re-solve instalments/ })).toBeVisible();
  await expect(page.getByText('"presentation_version"')).toBeHidden();
  await page.getByText('Advanced (JSON)').click();
  await expect(page.getByText('"presentation_version": 1')).toBeVisible();
});
