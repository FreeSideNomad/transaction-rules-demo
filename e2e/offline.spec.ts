import { expect, panel, resetWorkspace, runInDialog, savingsLink, test } from './fixtures';

test('the workspace keeps working offline after it loads', async ({ page, context }) => {
  await resetWorkspace(page);
  const failed: string[] = [];
  page.on('requestfailed', request => failed.push(request.url()));
  await context.setOffline(true);
  try {
    await savingsLink(page).click();
    await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
    await runInDialog(page, 'Deposit', 'Post', async dialog => {
      await dialog.getByLabel('Amount', { exact: true }).fill('321.09');
      await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
    });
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
