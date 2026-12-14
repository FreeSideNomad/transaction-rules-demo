import { expect, panel, resetWorkspace, savingsLink, test } from './fixtures';
import type { Locator, Page } from '@playwright/test';

// Safari on macOS tabs through form controls only; Option+Tab also reaches links and buttons.
// Playwright's WebKit follows that on macOS, but not on Linux, where CI runs.
const nextStop = (browserName: string) => (browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');

// Press Tab until the locator holds focus; fail once `max` presses have not reached it.
async function tabTo(page: Page, locator: Locator, max = 80) {
  const key = nextStop(page.context().browser()?.browserType().name() ?? 'chromium');
  for (let presses = 0; presses <= max; presses++) {
    if (await locator.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`Tab did not reach ${locator} in ${max} presses`);
}

test('an account flow works with the keyboard alone', async ({ page, browserName }) => {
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
  const valueDate = page.getByLabel('Value date');
  await tabTo(page, valueDate);
  // Playwright's WebKit does not apply typed digits to the segments of a date field predictably
  // (typing 01022027 gave 2027-12-04), so WebKit sets the focused field's value directly.
  if (browserName === 'webkit') await valueDate.fill('2027-01-02');
  else await page.keyboard.type('2027-01-02');
  await expect(valueDate).toHaveValue('2027-01-02');
  await tabTo(page, page.getByRole('button', { name: 'Preview', exact: true }));
  await page.keyboard.press('Enter');
  const preview = panel(page, 'Preview');
  await tabTo(page, preview.getByRole('button', { name: 'Apply preview' }));
  await page.keyboard.press('Enter');
  await expect(preview).toHaveCount(0);

  const history = panel(page, 'Posting history');
  await expect(history.getByRole('cell', { name: '2027-01-02' }).first()).toBeVisible();
});
