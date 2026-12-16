import { enableStudioNext, expect, test } from './fixtures';

test.beforeEach(({ page }) => enableStudioNext(page));

test('editable cells commit on Enter and blur, never submit, and arrows move between cells', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  const table = page.getByRole('table', { name: 'Demo rows' });
  const first = table.getByLabel('Label, row 1');
  await first.fill('Changed');
  await first.press('Enter');
  await expect(page.getByTestId('committed')).toHaveText('Changed');
  await expect(page.getByTestId('submitted')).toHaveText('0');
  await first.press('ArrowDown');
  const second = table.getByLabel('Label, row 2');
  await expect(second).toBeFocused();
  await second.fill('Blurred');
  await page.getByRole('button', { name: 'Open panel' }).focus();
  await expect(page.getByTestId('committed')).toHaveText('Blurred');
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
  await expect(page.getByRole('button', { name: 'Close Demo panel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('closing the panel from outside also returns focus', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  const opener = page.getByRole('button', { name: 'Open panel' });
  await opener.click();
  await page.getByRole('button', { name: 'Close from parent' }).click();
  await expect(page.getByRole('complementary', { name: 'Demo panel' })).toBeHidden();
  await expect(opener).toBeFocused();
});

test('an Escape consumed by a menu inside the panel leaves the panel open', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'Open panel' }).click();
  await page.getByRole('button', { name: 'Panel menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Panel item' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'Panel item' })).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Demo panel' })).toBeVisible();
});

test('at a narrow width the panel is a sheet that closes with Escape and returns focus', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto('#/studio/_primitives');
  const opener = page.getByRole('button', { name: 'Open panel' });
  await opener.click();
  await expect(page.getByRole('dialog', { name: 'Demo panel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(opener).toBeFocused();
});

test('tabbing away from an open name input moves focus forward, not back to the pencil', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'Rename balance' }).click();
  await page.getByLabel('New name for balance').press('Tab');
  await expect(page.getByRole('button', { name: 'Rename balance' })).not.toBeFocused();
  await expect(page.getByLabel('New name for balance')).toBeHidden();
});

test('Enter on a good rename commits it and returns focus to the pencil', async ({ page }) => {
  await page.goto('#/studio/_primitives');
  await page.getByRole('button', { name: 'Rename balance' }).click();
  await page.getByLabel('New name for balance').fill('cash');
  await page.getByLabel('New name for balance').press('Enter');
  await expect(page.getByTestId('name')).toHaveText('cash');
  await expect(page.getByRole('button', { name: 'Rename balance' })).toBeFocused();
});

test('with the switch off the primitives route is an unknown path, and ?studio=old turns the switch off', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('studio.next'));
  await page.goto('#/studio/_primitives');
  await expect(page.getByRole('table', { name: 'Demo rows' })).toHaveCount(0);
  await page.goto('#/studio/_primitives?studio=next');
  await expect(page.getByRole('table', { name: 'Demo rows' })).toBeVisible();
  await page.goto('#/studio/_primitives?studio=old');
  await expect(page.getByRole('table', { name: 'Demo rows' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('studio.next'))).toBeNull();
});
