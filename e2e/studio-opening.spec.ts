import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Opening section through the nav. */
async function openOpening(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Opening/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/opening/);
}

// Its own journey (c): it removes a field and changes the margin's source, which the savings publish journey would then publish and open accounts with.
test('the opening form preview follows group and field edits, and says what to fix when the engine cannot describe the form', async ({ page }) => {
  // Merges the group, the undescribable-form and the new-field journeys on one draft.
  await openOpening(page, 'tiered-savings-v2');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  const fields = page.getByRole('table', { name: 'Fields' });

  // The first group gathers the fields the form listed by default; the second is empty.
  await page.getByRole('button', { name: 'Add group' }).click();
  await page.getByRole('button', { name: 'Add group' }).click();
  const groups = page.getByRole('table', { name: 'Groups' });
  await groups.getByLabel(/^Title/).last().fill('Extras');
  await groups.getByLabel(/^Title/).last().press('Enter');
  await fields.getByRole('row', { name: /Bonus margin/ }).getByLabel(/^Group/).selectOption({ label: 'Extras' });
  await expect(preview.getByRole('group', { name: 'Extras' })).toContainText('Bonus margin');

  // A field no value uses is a problem the engine reports.
  await page.getByRole('button', { name: 'Add field' }).click();
  const last = fields.getByRole('row').last();
  await last.getByLabel(/^Label/).fill('Referral code');
  await last.getByLabel(/^Label/).press('Enter');
  await last.getByLabel(/^Type/).selectOption('decimal');
  await expect(preview.getByText('Fix the problems listed to see the form.')).toBeVisible();
  await preview.getByRole('button', { name: 'Show the problems' }).click();
  await expect(page.getByText(/No value of the opening uses the field/)).toBeVisible();

  // So the new field replaces the bonus margin as the margin's source, and the real form shows it.
  await fields.getByRole('row', { name: /Bonus margin/ }).getByRole('button', { name: /More for row/ }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const margin = page.getByRole('table', { name: 'Where values come from' }).getByRole('row', { name: /margin/i });
  await margin.getByLabel('Comes from').selectOption('field');
  await margin.getByLabel('Field for margin').selectOption({ label: 'Referral code' });
  await expect(preview.getByLabel('Referral code')).toBeVisible();
});

test('a step is a card whose panel edits it and keeps the change in the draft', async ({ page }) => {
  await openOpening(page, 'fixed-mortgage-v1');
  const card = page.locator('[data-tour="step:0"]');
  await expect(card).toBeVisible();
  await card.click();
  const panel = page.getByRole('complementary', { name: /Step 1/ });
  await panel.getByLabel('Adjust final instalment for step 1').uncheck();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1')?.includes('"adjust_final":false'))).toBe(true);
});

/** Breaks one rule amount, so the engine cannot describe the draft and the section has only the authored labels. */
async function breakRule(page: Page, rule: string) {
  await page.getByRole('link', { name: /Transactions & rules/ }).click();
  await page.locator(`[data-tour="rule:${rule}"]`).click();
  const amount = page.locator(`[data-tour="rule:${rule}:amount"]`);
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.nothing * 2');
  await amount.getByRole('textbox').press('Enter');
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
