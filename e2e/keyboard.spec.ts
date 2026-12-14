import { expect, panel, resetWorkspace, savingsLink, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';

// Press Tab until the locator holds focus; fail once `max` presses have not reached it.
async function tabTo(page: Page, locator: Locator, max = 80) {
  for (let presses = 0; presses <= max; presses++) {
    if (await locator.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab did not reach ${locator} in ${max} presses`);
}

test('an account flow works with the keyboard alone', async ({ page }) => {
  await resetWorkspace(page);

  await tabTo(page, page.getByRole('link', { name: /skip to/i }));
  await page.keyboard.press('Enter');
  await expect(page.locator('#workspace-content')).toBeFocused();

  await tabTo(page, savingsLink(page));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();

  await tabTo(page, page.getByRole('button', { name: 'Deposit', exact: true }));
  await page.keyboard.press('Enter');
  const amount = page.getByLabel('Amount', { exact: true });
  await tabTo(page, amount);
  await page.keyboard.type('250');
  await tabTo(page, page.getByLabel('Value date'));
  await page.keyboard.type('2027-01-02');
  await tabTo(page, page.getByRole('button', { name: 'Preview', exact: true }));
  await page.keyboard.press('Enter');
  const preview = panel(page, 'Preview');
  await tabTo(page, preview.getByRole('button', { name: 'Apply preview' }));
  await page.keyboard.press('Enter');
  await expect(preview).toHaveCount(0);

  const history = panel(page, 'Posting history');
  await expect(history.getByRole('cell', { name: '2027-01-02' }).first()).toBeVisible();
});
