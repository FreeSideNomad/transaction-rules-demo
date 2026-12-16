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

test('Next plays an action step through the real dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 0; i < 2; i++) await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('4 of 6');
  await expect(page.locator('[data-tour="ledger"]')).toContainText('2026-12-18');
  // The dialog has closed and the card holds focus again, so Enter goes on to the next step.
  await expect(page.locator('[role="dialog"][data-state="open"]:not(.tour-card)')).toHaveCount(0);
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('5 of 6');
});

test('the whole tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 1; i < 6; i++) {
    await expect(card).toContainText(`${i} of 6`);
    await expect(page.locator('.tour-spotlight')).toBeVisible();
    await card.getByRole('button', { name: 'Next' }).click();
  }
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
});

test('exit while a step plays stops it and leaves no progress or posting behind', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 0; i < 2; i++) await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('3 of 6');
  const ledger = page.locator('[data-tour="ledger"]');
  await expect(ledger).toBeVisible();
  await expect(ledger).not.toContainText('2026-12-18');
  const account = page.url();
  // Motion is on, so the pointer is still gliding when Exit is pressed.
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Exit' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  await expect(page.locator('.tour-pointer')).toHaveCount(0);
  // Longer than the whole play would take, had it carried on.
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => localStorage.getItem('tour'))).toBeNull();
  await page.goto(account);
  await page.reload();
  await expect(ledger).toBeVisible();
  await expect(ledger).not.toContainText('2026-12-18');
  await expect(card).toHaveCount(0);
});

test('the tour works from the keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('2 of 6');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});

test('at 375 px the card docks to the bottom and the anchor stays visible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  const box = (await card.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(812 - 24);
  await expect(page.locator('[data-tour="positions"]')).toBeInViewport();
});
