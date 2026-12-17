import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Rules section through the nav. */
async function openRules(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/rules/);
}

// Its own journey (c): it rewrites the interest amount, which the savings publish journey would then publish.
test('the interest amount is edited as text: Enter and leaving the box commit, the engine checks it, and the insert menu adds a name at the caret, also on a narrow screen', async ({ page }) => {
  // Merges five journeys on the interest rule's amount.
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="rule:interest"]').click();
  const panel = page.getByRole('complementary', { name: /interest/i });
  const amount = panel.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  const box = amount.getByRole('textbox');

  // Enter commits without leaving the page, and so does leaving the box.
  const url = page.url();
  const stored = () => page.evaluate(() => localStorage['studio.drafts.v1'] as string);
  await box.fill('account.balance * 3');
  await box.press('Enter');
  await expect(page).toHaveURL(url);
  await expect.poll(stored).toContain('account.balance * 3');
  await expect(page).toHaveURL(url);
  await box.fill('account.balance * 4');
  await page.getByRole('heading', { name: 'Rule interest' }).click();
  await expect.poll(stored).toContain('account.balance * 4');
  await expect(amount.getByRole('status')).toHaveText(/^Valid/);

  // The engine checks the amount, and the chips name what it reads.
  await box.fill('round(account.balance * 0.01 / 365, 10)');
  await box.press('Enter');
  await expect(amount.getByRole('status')).toHaveText(/^Valid/);
  await amount.getByRole('button', { name: 'Show as chips' }).click();
  await expect(amount).toContainText('Balance');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await box.fill('account.nothing * 2');
  await box.press('Enter');
  await expect(amount.getByRole('status')).toHaveText(/^(?!Valid).+/);

  // The insert menu adds a name, at the caret of an existing expression.
  await box.fill('');
  await amount.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: 'account.balance' }).click();
  await expect(box).toHaveValue('account.balance');
  await box.fill('account.balance 2');
  await box.press('ArrowLeft');
  await box.press('ArrowLeft');
  await amount.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: '*', exact: true }).click();
  await expect(box).toHaveValue('account.balance * 2');

  // On a narrow screen the panel is a sheet, and the menu opens above it: a real click fails if something covers the entry.
  await page.setViewportSize({ width: 800, height: 900 });
  const sheet = page.getByRole('dialog').locator('[data-tour="rule:interest:amount"]');
  await sheet.getByRole('button', { name: 'Show as text' }).click();
  await sheet.getByRole('textbox').fill('');
  await sheet.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: 'account.balance' }).click();
  await expect(sheet.getByRole('textbox')).toHaveValue('account.balance');
});

test('transaction type labels are edited next to the type', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  const row = page.locator('[data-tour="transaction-type:deposit"]');
  await row.getByLabel('Label of deposit').fill('Money in');
  await row.getByLabel('Label of deposit').press('Enter');
  const stored = () => page.evaluate(() => JSON.parse(localStorage['studio.drafts.v1'])).then(JSON.stringify);
  await expect.poll(stored).toContain('Money in');
  await page.reload();
  await expect(page.locator('[data-tour="transaction-type:deposit"]').getByLabel('Label of deposit')).toHaveValue('Money in');
});

test('a transaction type opens its details and a rule is added to it', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="transaction-type:deposit"]').getByRole('button', { name: 'Details of deposit' }).click();
  const panel = page.getByRole('complementary', { name: 'Transaction type deposit' });
  await panel.getByRole('button', { name: 'Add position rule' }).click();
  await expect(panel.getByLabel('Position of rule 2')).toBeVisible();
});

test('a scheduled rule can be added and its schedule start is an expression field', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByRole('menuitem', { name: 'Scheduled' }).click();
  await expect(page.getByRole('complementary', { name: /Rule scheduled1/ })).toBeVisible();
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(page.locator('[data-tour="schedule:daily"]').getByRole('button', { name: 'Show as text' }).first()).toBeVisible();
});
