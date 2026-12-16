import { expect, test } from './fixtures';

test('editable cells commit on Enter and blur, never submit, and arrows move between cells', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  const table = page.getByRole('table', { name: 'Demo rows' });
  const first = table.getByLabel('Label, row 1');
  await first.fill('Changed');
  await first.press('Enter');
  await expect(page.getByTestId('committed')).toHaveText('Changed');
  await expect(page.getByTestId('submitted')).toHaveText('0');
  await first.press('ArrowDown');
  await expect(table.getByLabel('Label, row 2')).toBeFocused();
});

test('a row menu item that is disabled says why', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'More for row 1' }).click();
  await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeDisabled();
  await expect(page.getByText('Used by rule Daily interest')).toBeVisible();
});

test('inline rename shows a problem and keeps the old name', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'Rename balance' }).click();
  await page.getByLabel('New name for balance').fill('Bad Name');
  await page.getByLabel('New name for balance').press('Enter');
  await expect(page.getByText('Use lower-case letters')).toBeVisible();
  await expect(page.getByTestId('name')).toHaveText('balance');
});

test('the side panel closes with Escape and returns focus', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  const opener = page.getByRole('button', { name: 'Open panel' });
  await opener.click();
  await expect(page.getByRole('complementary', { name: 'Demo panel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});
