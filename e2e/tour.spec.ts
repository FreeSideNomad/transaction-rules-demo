import { expect, resetWorkspace, test } from './fixtures';

test('the account screen carries tour anchors', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  for (const key of ['positions', 'position:balance', 'action:deposit', 'nav:terms', 'ledger']) {
    await expect(page.locator(`[data-tour="${key}"]`)).toBeVisible();
  }
  await page.locator('[data-tour="action:deposit"]').click();
  await expect(page.locator('[data-tour="dialog"]')).toBeVisible();
  await expect(page.locator('[data-tour="dialog:preview"]')).toBeVisible();
  await expect(page.locator('[data-tour="dialog:apply"]')).toBeVisible();
});

test('a visitor starts a tour and walks it by hand', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 6');
  await expect(page).toHaveURL(/#\/accounts\/detail\/[^/]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tour · Back-value a deposit · 1');
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('3 of 6');
  // By hand: the dialog opens prefilled.
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.getByLabel('Amount')).toHaveValue('1000');
  await expect(dialog.getByLabel('Value date')).toHaveValue('2026-12-18');
  // The tour steps aside for the open dialog: no spotlight dims it, and the card leaves focus with it.
  await expect(page.locator('[role="dialog"][data-state="open"]:not(.tour-card)')).toBeVisible();
  await expect(page.locator('.tour-spotlight')).toHaveCount(0);
  await expect(page.locator('.tour-card')).not.toBeFocused();
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('4 of 6');
});

test('a reload resumes the tour and exit keeps the account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await page.reload();
  await expect(card).toContainText('2 of 6');
  await card.getByRole('button', { name: 'Exit' }).click();
  await expect(card).toHaveCount(0);
  await page.goto('#/accounts');
  await expect(page.getByRole('link', { name: 'Open Tour · Back-value a deposit · 1', exact: true })).toBeVisible();
});

test('different values bring up the mismatch notice and reset opens a fresh account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await dialog.getByLabel('Amount').fill('5');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('differs from the tour');
  await card.getByRole('button', { name: 'Reset scenario' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tour · Back-value a deposit · 2');
  await expect(card).toContainText('1 of 6');
});
