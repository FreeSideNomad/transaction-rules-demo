import { expect, resetWorkspace, test } from './fixtures';
import type { Page } from '@playwright/test';

const STEPS = 15;
/** "5 of 15" but not "15 of 15". */
const of = (step: number) => new RegExp(`(^|\\D)${step} of ${STEPS}`);

async function startTour(page: Page) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toContainText(of(1));
  return card;
}

test('Simple Savings plays end to end with Next only', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 1)');
  for (let step = 1; step < STEPS; step++) {
    await expect(card).toContainText(of(step));
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(step + 1), { timeout: 60_000 });
  }
  // Month end has run: the interest was paid into the balance, and a fraction of a cent waits for next month.
  await expect(page).toHaveURL(/#\/accounts\/detail\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My savings');
  const balance = page.locator('[data-tour="position:balance"]').first();
  await expect(balance).toContainText('15,033.97');
  await expect(page.locator('[data-tour="position:accrued_interest"]').first()).toContainText(/0\.0026/);
  // Finish plays the withdrawal; the engine refuses it with the constraint, and that ends the tour.
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0, { timeout: 60_000 });
  // The refused withdrawal left the account as it was.
  await expect(balance).toContainText('15,033.97');
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Simple Savings (tour 1)')).toBeVisible();
});

test('a build step typed by hand ticks and moves on', async ({ page }) => {
  const card = await startTour(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(of(2));
  const description = page.locator('[data-tour="studio:identity:description"]');
  await description.fill('A simple savings account that pays tiered interest at each month end.');
  // The field commits when it loses focus, as a visitor's Tab or click elsewhere does.
  await description.press('Tab');
  await expect(card).toContainText(of(3));
});

test('the refusal step ends the tour when the engine refuses a withdrawal made by hand', async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await startTour(page);
  for (let step = 1; step < STEPS; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(of(step + 1), { timeout: 60_000 });
  }
  // The Studio named the action action_<k>, so find it by its label. The dialog opens prefilled, and Preview is refused.
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.locator('[name="amount"]')).toHaveValue('20000');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:error"]')).toContainText('Insufficient funds');
  // The refusal was the last step's goal, so the tour is over.
  await expect(card).toHaveCount(0);
});
