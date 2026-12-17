import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('a side that cannot load shows its error and the other side still renders', async ({ page }) => {
  await page.goto('#/studio/compare?left=tiered-savings-v2&right=nope');
  await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('That revision is unavailable.');
  await expect(page.locator('[data-tour="compare:side:left"]')).toContainText('Revision 1');
  await expect(page.locator('[data-tour="compare:form"]')).toBeVisible();
  await expect(page.locator('[data-tour="compare:diff"]')).toBeVisible();
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.getByRole('alert').filter({ hasText: 'cannot be run' })).toBeVisible();
});

test('each side shows its payment amounts even when they are equal, and a new run date clears the result', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await expect(page).toHaveURL(/drafts\//);
  await page.locator('[data-tour="studio:compare"]').click();
  const form = page.locator('[data-tour="compare:form"]');
  await form.getByLabel('Opening date').fill('2027-01-01');
  await form.getByLabel('Loan amount').fill('200000');
  await page.locator('[data-tour="compare:through"]').fill('2027-02-01');
  await page.locator('[data-tour="compare:run"]').click();
  // An unchanged draft: the payments are the same on both sides, so there is no difference to list, but the amounts are shown.
  for (const side of ['left', 'right']) {
    const payments = page.locator(`[data-tour="compare:side:${side}"]`).getByRole('list', { name: 'Payments' });
    await expect(payments).toContainText('Next payment');
    await expect(payments).toContainText('Total of payments');
    await expect(payments).toContainText(/\d/);
  }
  // The result belongs to the inputs it was run with: changing the date discards it.
  await page.locator('[data-tour="compare:through"]').fill('2027-03-01');
  await expect(page.getByRole('list', { name: 'Payments' })).toHaveCount(0);
});
