import type { Page } from '@playwright/test';
import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  // The switch goes first: its init script only runs on a page load, and the reset ends on a loaded page.
  await enableStudioNext(page);
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Rules section through the nav. */
async function openRules(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/rules/);
}

test('a rule card opens its panel and the amount can be changed and tried', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="rule:interest"]').click();
  const panel = page.getByRole('complementary', { name: /interest/i });
  const amount = panel.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('round(account.balance * 0.01 / 365, 10)');
  await amount.getByRole('textbox').press('Enter');
  await expect(amount.getByRole('status')).toHaveText(/^Valid/);
  await amount.getByRole('button', { name: 'Show as chips' }).click();
  await expect(amount).toContainText('Balance');
});

test('a wrong amount is reported by the engine, and the insert menu adds a name', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="rule:interest"]').click();
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.nothing * 2');
  await amount.getByRole('textbox').press('Enter');
  await expect(amount.getByRole('status')).toHaveText(/^(?!Valid).+/);
  await amount.getByRole('textbox').fill('');
  await amount.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: 'account.balance' }).click();
  await expect(amount.getByRole('textbox')).toHaveValue('account.balance');
});

test('on a narrow screen the insert menu opens above the sheet and an entry can be picked', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.setViewportSize({ width: 800, height: 900 });
  await page.locator('[data-tour="rule:interest"]').click();
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('');
  await amount.getByRole('button', { name: 'Insert' }).click();
  // A real click: it fails if something covers the entry.
  await page.getByRole('menuitem', { name: 'account.balance' }).click();
  await expect(amount.getByRole('textbox')).toHaveValue('account.balance');
});

test('Enter in the expression box commits without leaving the page, and so does leaving the box', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="rule:interest"]').click();
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  const box = amount.getByRole('textbox');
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
});

test('an inserted name goes at the caret of an existing expression', async ({ page }) => {
  await openRules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="rule:interest"]').click();
  const amount = page.locator('[data-tour="rule:interest:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  const box = amount.getByRole('textbox');
  await box.fill('account.balance 2');
  await box.press('ArrowLeft');
  await box.press('ArrowLeft');
  await amount.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: '*', exact: true }).click();
  await expect(box).toHaveValue('account.balance * 2');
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
