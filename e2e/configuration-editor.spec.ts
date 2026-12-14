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

test('an expression is built from the palette, validated, broken and highlighted', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued', exact: true });
  const row = page.getByRole('row').filter({ has: amount });
  // The End key moves the caret on Windows and Linux but scrolls the page on macOS, so place it directly.
  const caretToEnd = () => amount.evaluate((input: HTMLInputElement) => {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  await amount.fill('');
  await row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  const palette = (group: string) => row.getByRole('group', { name: group });
  await palette('Account').getByRole('button', { name: 'account.principal', exact: true }).click();
  await palette('Operators').getByRole('button', { name: '*', exact: true }).click();
  await palette('Account type').getByRole('button', { name: /^accountType\.interest\.get_rate/ }).click();
  // the call's first parameter is selected, so this replaces it
  await palette('Variables').getByRole('button', { name: 'value_date', exact: true }).click();
  // Buttons steal focus, so put the caret on the second parameter the way a user would select it.
  await amount.evaluate((input: HTMLInputElement) => {
    const at = input.value.indexOf('amount');
    input.focus();
    input.setSelectionRange(at, at + 'amount'.length);
    input.dispatchEvent(new Event('select', { bubbles: true }));
  });
  await palette('Account').getByRole('button', { name: 'account.principal', exact: true }).click();
  await caretToEnd();
  await palette('Operators').getByRole('button', { name: '/', exact: true }).click();
  await caretToEnd();
  await amount.pressSequentially('365');
  await expect(amount).toHaveValue('account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await row.getByRole('button', { name: 'Validate expression' }).click();
  await expect(row.getByRole('status').filter({ hasText: 'Valid · number' })).toBeVisible();
  await amount.fill('account.principal * accountType.interest.get_rate(value_date, account.principal / 365');
  await row.getByRole('button', { name: 'Validate expression' }).click();
  const result = row.getByRole('status').filter({ has: page.locator('mark') });
  await expect(result).toBeVisible();
  await expect(result.locator('mark')).not.toHaveText('');
});

test('the palette says when it is unavailable because the names are invalid', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  const broken = JSON.parse(await json.inputValue());
  broken.properties = [...broken.properties, broken.properties[0]];
  await json.fill(JSON.stringify(broken));
  await config.getByRole('tab', { name: 'Transactions' }).click();
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued', exact: true });
  const row = page.getByRole('row').filter({ has: amount });
  await row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  await expect(row.getByText('The palette is unavailable until the names are valid.')).toBeVisible();
});
