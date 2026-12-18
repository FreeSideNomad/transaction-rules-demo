import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

/** Breaks one rule amount, so the engine cannot describe the draft and the section has only the authored labels. */
async function breakRule(page: Page, rule: string) {
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await page.locator(`[data-tour="rule:${rule}"]`).click();
  const amount = page.locator(`[data-tour="rule:${rule}:amount"]`);
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.nothing * 2');
  await amount.getByRole('textbox').press('Enter');
  await page.locator('[data-tour="studio:panel:close"]').click();
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
}

// Added on main by the findings sweep. Separate: it breaks a Fixed mortgage draft's rule, a starting state no journey reaches.
test('the sources name properties and dates by their labels while the draft is not valid', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await breakRule(page, 'interestAccrued');
  await page.getByRole('link', { name: /Opening/ }).click();
  const sources = page.locator('[data-tour="opening-sources"]');
  await expect(sources).toContainText('Regular payment');
  await expect(sources).toContainText('Maturity date');
});
