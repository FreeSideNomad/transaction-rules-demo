import { expect, panel, resetWorkspace, savingsLink, test } from './fixtures';

test('resetting the workspace restores the demo accounts', async ({ page }) => {
  await resetWorkspace(page);
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect(page.getByText('Business date 2027-01-04')).toBeVisible();
  const main = page.locator('main');
  const before = await main.innerText();

  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('10000');
  await page.getByLabel('Value date').fill('2027-01-02');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = panel(page, 'Preview');
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => main.innerText()).not.toBe(before);

  await page.getByRole('link', { name: 'Workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Workspace', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Reset to demo data' }).click();
  await page.getByRole('button', { name: 'Confirm reset' }).click();
  await expect(page.getByRole('status')).toContainText('Workspace reset');

  await page.getByRole('link', { name: 'All accounts' }).click();
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect.poll(() => main.innerText()).toBe(before);
});

test('cancelling a reset keeps the workspace', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByRole('button', { name: 'Reset to demo data' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Reset to demo data' })).toBeVisible();
});

test('exporting and importing restores the workspace', async ({ page }) => {
  await resetWorkspace(page);
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect(page.getByText('Business date 2027-01-04')).toBeVisible();
  const main = page.locator('main');
  const before = await main.innerText();

  await page.getByRole('link', { name: 'Workspace' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export workspace' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^transaction-rules-workspace-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();

  // Change the workspace, then import the export and check the change is gone.
  await page.getByRole('link', { name: 'All accounts' }).click();
  await savingsLink(page).click();
  await page.getByRole('button', { name: 'Deposit', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('10000');
  await page.getByLabel('Value date').fill('2027-01-02');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = panel(page, 'Preview');
  await preview.getByRole('button', { name: 'Apply preview' }).click();
  await expect(preview).toHaveCount(0);
  await expect.poll(() => main.innerText()).not.toBe(before);

  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByLabel('Workspace file').setInputFiles(file!);
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status')).toContainText('Workspace imported');

  await page.getByRole('link', { name: 'All accounts' }).click();
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect.poll(() => main.innerText()).toBe(before);
});

test('importing a file that is not a workspace changes nothing', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByLabel('Workspace file').setInputFiles({
    name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"other"}'),
  });
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('alert')).toContainText('not a workspace export');

  await page.getByLabel('Workspace file').setInputFiles({
    name: 'y.json', mimeType: 'application/json', buffer: Buffer.from('not json'),
  });
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('alert')).toContainText('not a workspace export');
  await page.getByRole('link', { name: 'All accounts' }).click();
  await expect(savingsLink(page)).toBeVisible();
});
