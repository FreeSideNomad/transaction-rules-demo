import { expect, openDraft, panel, resetWorkspace, runInDialog, savingsLink, test } from './fixtures';

// Its own context: going offline must not reach the worker's shared one.
test.use({ freshContext: true });

test('the workspace keeps working offline after it loads', { tag: '@cross' }, async ({ page, context }) => {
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
    await expect(panel(page, 'Posting history').getByRole('cell', { name: '321.09', exact: true })).toBeVisible();

    await page.goto('#/studio/account-types');
    await expect(page.getByRole('heading', { name: 'Account types', level: 1 })).toBeVisible();
    // A draft opens, validates against the engine in the worker and saves its edit, with no network.
    await openDraft(page, 'tiered-savings-v2');
    await expect(page.locator('[data-tour="studio:draft-state"]')).toHaveText('Valid');
    await page.getByLabel('Label', { exact: true }).fill('Offline savings');
    await page.getByLabel('Label', { exact: true }).press('Tab');
    await expect(page.getByRole('heading', { name: 'Offline savings', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Draft actions' })).toContainText('Saved');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('Offline savings'))).toBe(true);
    await page.goto('#/accounts/fixed-mortgage');
    await expect(page.getByRole('heading', { name: 'Fixed Mortgage', level: 1 })).toBeVisible();
    expect(failed).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
});
