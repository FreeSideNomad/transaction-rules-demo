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

test('the presentation editor keeps JSON and the preview in step', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Loan amount')).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Preview only' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByLabel('Presentation document JSON');
  const document = JSON.parse(await json.inputValue());
  document.opening.fields[0].label = 'Mortgage amount';
  await json.fill(JSON.stringify(document, null, 2));
  await page.getByRole('tab', { name: 'Opening' }).click();
  await expect(preview.getByLabel('Mortgage amount')).toBeVisible();
  await expect(page.getByLabel('Note')).toHaveValue('Opening: renamed field Loan amount to Mortgage amount');
  await page.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await json.fill('{ nope');
  await expect(page.getByText('Presentation document is not valid JSON')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
});
