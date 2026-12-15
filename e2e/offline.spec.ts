import { expect, panel, resetWorkspace, savingsLink, test } from './fixtures';

test('the workspace keeps working offline after it loads', async ({ page, context }) => {
  await resetWorkspace(page);
  const failed: string[] = [];
  page.on('requestfailed', request => failed.push(request.url()));
  await context.setOffline(true);
  try {
    await savingsLink(page).click();
    await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Deposit', exact: true }).click();
    const editor = panel(page, 'Deposit');
    await editor.getByLabel('Amount', { exact: true }).fill('321.09');
    await editor.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = panel(page, 'Preview');
    await preview.getByRole('button', { name: 'Apply preview' }).click();
    await expect(preview).toHaveCount(0);
    await expect(panel(page, 'Posting history').getByRole('cell', { name: 'USD 321.09' })).toBeVisible();

    await page.goto('#/studio/account-types');
    await expect(page.getByRole('heading', { name: 'Account types', level: 1 })).toBeVisible();
    await page.goto('#/accounts/fixed-mortgage');
    await expect(page.getByRole('heading', { name: 'Fixed Mortgage', level: 1 })).toBeVisible();
    expect(failed).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
});
