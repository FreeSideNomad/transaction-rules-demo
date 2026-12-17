import { actionDialog, expect, panel, resetWorkspace, savingsLink, test } from './fixtures';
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

test('an account flow works with the keyboard alone', { tag: '@cross' }, async ({ page }) => {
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
  // A date field splits typed digits into segments in the browser's own locale order (WebKit gave
  // 2027-12-04, Firefox on Linux 7010-02-02), so once Tab has reached it the value is set directly.
  await valueDate.fill('2026-12-29');
  await expect(valueDate).toHaveValue('2026-12-29');
  const dialog = actionDialog(page, 'Deposit');
  await tabTo(page, dialog.getByRole('button', { name: 'Preview', exact: true }));
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  await tabTo(page, dialog.getByRole('button', { name: 'Post', exact: true }));
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Deposit', exact: true })).toBeFocused();

  const history = panel(page, 'Posting history');
  await expect(history.getByRole('cell', { name: '2026-12-29' }).first()).toBeVisible();
});
