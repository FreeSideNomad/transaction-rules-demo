import { expect, resetWorkspace, test } from './fixtures';

const STEPS = 17;

test('Term Loan plays end to end with Next only', async ({ page }) => {
  test.setTimeout(360_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a term loan' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText(`1 of ${STEPS}`);
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Term Loan (tour 1)');
  for (let step = 1; step < STEPS; step++) {
    await expect(card).toContainText(`${step} of ${STEPS}`);
    if (step === 16) {
      // The schedule step: twelve payments, the first moved off the New Year holiday, the last adjusted.
      const schedule = page.locator('[data-tour="schedule"]');
      await expect(schedule.locator('tbody tr')).toHaveCount(12);
      await expect(schedule).toContainText('2027-01-04');
      await expect(schedule).toContainText('1,051.78');
      await expect(schedule).toContainText('1,051.76');
      // The overview leads with the monthly payment and what is owed: 12,000 plus the 1% fee.
      const positions = page.locator('[data-tour="positions"]');
      await expect(positions).toContainText('Monthly payment');
      await expect(positions).toContainText('1,051.78');
      await expect(page.locator('[data-tour="position:principal"]')).toContainText('12,120.00');
    }
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of ${STEPS}`, { timeout: 60_000 });
  }
  await expect(page).toHaveURL(/#\/accounts\/detail\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My loan');
  // Finish plays the last step: the day ends through 4 January post the first payment, and the tour ends.
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('[data-tour="position:principal"]')).toContainText('11,155.38');
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Term Loan (tour 1)')).toBeVisible();
});

test('a checkpoint waits for a valid draft', async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a term loan' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let step = 1; step < 11; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of ${STEPS}`, { timeout: 60_000 });
  }
  // Step 11 (instalment) is a checkpoint: it moves on only once its pieces are held and the draft is valid.
  await expect(card).toContainText('Equal monthly payments');
  // Break the draft first: an earlier rule's amount that is not an expression.
  await page.locator('[data-tour="studio:nav:rules"]').click();
  await page.evaluate(() => window.__studioDrivers!.setRuleAmount('charge_interest', 'nope'));
  // Next plays every piece of the step, but the step stays while the draft is not valid.
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('Draft is not valid yet', { timeout: 60_000 });
  await expect(card.getByRole('listitem').filter({ hasText: 'Instalment on' })).toHaveAttribute('data-held', 'true');
  await page.waitForTimeout(1500);
  await expect(card).toContainText(`11 of ${STEPS}`);
  // Mending the amount makes the draft valid, and the tour moves on by itself.
  await page.locator('[data-tour="studio:nav:rules"]').click();
  await page.evaluate(() => window.__studioDrivers!.setRuleAmount('charge_interest', 'account.accrued_interest'));
  await expect(card).toContainText(`12 of ${STEPS}`, { timeout: 60_000 });
  // Back to the checkpoint: every piece and the valid draft are ticked.
  await card.getByRole('button', { name: 'Back' }).click();
  await expect(card).toContainText(`11 of ${STEPS}`);
  const valid = card.getByRole('listitem').filter({ hasText: 'Draft is valid' });
  await expect(valid).toHaveAttribute('data-held', 'true');
});

test('Reset after the loan opens starts a fresh run and keeps the published product', async ({ page }) => {
  test.setTimeout(360_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a term loan' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let step = 1; step < 16; step++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${step + 1} of ${STEPS}`, { timeout: 60_000 });
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My loan');
  await card.getByRole('button', { name: 'Reset scenario' }).click();
  await expect(card).toContainText(`1 of ${STEPS}`, { timeout: 60_000 });
  await expect(page).toHaveURL(/#\/studio\/drafts\//);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Term Loan (tour 2)');
  // The fresh run builds as the first did.
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(`2 of ${STEPS}`);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(`3 of ${STEPS}`, { timeout: 60_000 });
  await expect(page.locator('[data-tour="studio:identity:description"]')).toHaveValue(/fixed-rate loan/);
  await card.getByRole('button', { name: 'Exit' }).click();
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Term Loan (tour 1)')).toBeVisible();
});

async function startLoan(page: import('@playwright/test').Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a term loan' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText(`1 of ${STEPS}`);
  return card;
}
async function loanTo(card: import('@playwright/test').Locator, step: number) {
  for (let at = 1; at < step; at++) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(`${at + 1} of ${STEPS}`, { timeout: 60_000 });
  }
}

test('an opening step added by hand just before Next is not added again', async ({ page }) => {
  test.setTimeout(300_000);
  const card = await startLoan(page);
  await loanTo(card, 12);
  await page.locator('[data-tour="studio:nav:opening"]').click();
  // Added by hand, and Next pressed before the autosave writes it.
  await page.locator('[data-tour="studio:opening-steps:add"]').click();
  await page.locator('[data-tour="studio:opening-steps:add:solve"]').click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText(`13 of ${STEPS}`, { timeout: 60_000 });
  await page.locator('[data-tour="studio:nav:opening"]').click();
  await expect(page.locator('[data-tour^="step:"][data-kind="solve"]')).toHaveCount(1);
});
