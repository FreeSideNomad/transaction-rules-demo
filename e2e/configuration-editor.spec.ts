import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a transaction type is added with a rule and appears in the JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await expect(config.getByRole('tab', { name: 'Transactions', selected: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add transaction type' }).click();
  await page.getByRole('textbox', { name: 'Name of transaction type transaction1' }).fill('bonus');
  await page.getByRole('button', { name: 'Add rule to bonus' }).click();
  await page.getByRole('combobox', { name: 'Rule 1 position of bonus' }).selectOption('balance');
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(page.getByRole('textbox', { name: 'Account Type configuration JSON' })).toContainText('"bonus"');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue(/Transactions: added bonus/);
});

test('valid JSON with the wrong shape shows a problem instead of crashing', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await page.getByRole('textbox', { name: 'Account Type configuration JSON' })
    .fill('{"name":"x","transaction_types":[{"name":"a"}]}');
  await config.getByRole('tab', { name: 'Transactions' }).click();
  await expect(page.getByText('Fix the JSON in Advanced (JSON) to edit here.')).toBeVisible();
  await expect(page.getByText('transaction_types[0] has no rules list.')).toBeVisible();
});
