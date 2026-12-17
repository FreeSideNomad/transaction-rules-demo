import { basename } from 'node:path';
import { actionDialog, chartSettled, expect, resetWorkspace, runInDialog, savingsLink, test } from './fixtures';

test('resetting the workspace restores the demo accounts', async ({ page }) => {
  await resetWorkspace(page);
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect(page.getByText('Business date 2026-12-31')).toBeVisible();
  await expect(page.getByTestId('account-chart')).toBeVisible();
  await chartSettled(page);
  const main = page.locator('main');
  const before = await main.innerText();

  await runInDialog(page, 'Deposit', 'Post', async dialog => {
    await dialog.getByLabel('Amount', { exact: true }).fill('10000');
    await dialog.getByLabel('Value date').fill('2026-12-29');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  });
  await expect.poll(() => main.innerText()).not.toBe(before);

  await page.getByRole('link', { name: 'Workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Workspace', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Reset to demo data' }).click();
  const resetDialog = actionDialog(page, 'Reset to demo data');
  await expect(resetDialog).toContainText('Deletes every account and revision in this browser and restores the demo data.');
  await resetDialog.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(resetDialog).toHaveCount(0);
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
  await actionDialog(page, 'Reset to demo data').getByRole('button', { name: 'Cancel' }).click();
  await expect(actionDialog(page, 'Reset to demo data')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset to demo data' })).toBeFocused();
});

test('exporting and importing restores the workspace', async ({ page }) => {
  await resetWorkspace(page);
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect(page.getByText('Business date 2026-12-31')).toBeVisible();
  await expect(page.getByTestId('account-chart')).toBeVisible();
  await chartSettled(page);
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
  await runInDialog(page, 'Deposit', 'Post', async dialog => {
    await dialog.getByLabel('Amount', { exact: true }).fill('10000');
    await dialog.getByLabel('Value date').fill('2026-12-29');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  });
  await expect.poll(() => main.innerText()).not.toBe(before);

  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByLabel('Workspace file').setInputFiles(file!);
  await page.getByRole('button', { name: 'Import…' }).click();
  const importDialog = actionDialog(page, 'Import workspace');
  await expect(importDialog).toContainText('Replaces everything in this browser with ' + basename(file!) + '.');
  await importDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(importDialog).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Workspace imported');

  await page.getByRole('link', { name: 'All accounts' }).click();
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
  await expect.poll(() => main.innerText()).toBe(before);
});

test('importing a file that is not a workspace shows the error in the dialog and changes nothing', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'Workspace' }).click();
  for (const [name, text] of [['x.json', '{"format":"other"}'], ['y.json', 'not json']]) {
    await page.getByLabel('Workspace file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.getByRole('button', { name: 'Import…' }).click();
    const dialog = actionDialog(page, 'Import workspace');
    await expect(dialog).toContainText('Replaces everything in this browser with ' + name + '.');
    await dialog.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('not a workspace export');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'All accounts' }).click();
  await expect(savingsLink(page)).toBeVisible();
});

test('importing an export from an earlier release is refused with the reason and changes nothing', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'All accounts' }).click();
  await expect(savingsLink(page)).toBeVisible();
  const accounts = page.locator('main');
  const before = await accounts.innerText();
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByLabel('Workspace file').setInputFiles('engine/src/tests/fixtures/workspace-0.3.1.json');
  await page.getByRole('button', { name: 'Import…' }).click();
  const dialog = actionDialog(page, 'Import workspace');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'This workspace was exported by an earlier version of the demo, and transaction-rules 0.4.0 cannot read it.',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'All accounts' }).click();
  await expect(savingsLink(page)).toBeVisible();
  await expect.poll(() => accounts.innerText()).toBe(before);
});

/** Opening, reset and import are state-changing too: each asks in the same dialog. */
test('every state-changing workspace and opening action opens a dialog', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/new/tiered-savings-v2');
  await page.getByLabel('Account name').fill('Dialog saver');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByLabel('Initial deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  const open = page.getByRole('button', { name: 'Open account', exact: true });
  await open.click();
  const opening = actionDialog(page, 'Open account');
  await expect(opening).toContainText('Opens "Dialog saver" as ');
  await expect(opening).toContainText(', opened ');
  await page.keyboard.press('Escape');
  await expect(opening).toHaveCount(0);
  await expect(open).toBeFocused();

  await page.goto('#/workspace');
  const reset = page.getByRole('button', { name: 'Reset to demo data' });
  await reset.click();
  await expect(actionDialog(page, 'Reset to demo data').getByRole('button', { name: 'Reset', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(reset).toBeFocused();

  await expect(page.getByRole('button', { name: 'Import…' })).toBeDisabled();
  await page.getByLabel('Workspace file').setInputFiles({ name: 'w.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  const importButton = page.getByRole('button', { name: 'Import…' });
  await importButton.click();
  await expect(actionDialog(page, 'Import workspace')).toContainText('Replaces everything in this browser with w.json.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(importButton).toBeFocused();
});
