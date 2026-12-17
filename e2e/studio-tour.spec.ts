import { expect, resetWorkspace, test } from './fixtures';

// These use only the first three steps of the savings tour (intro, identity, positions), which keep their ids and pieces.
async function startSavings(page: import('@playwright/test').Page) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Build a savings account' }).click();
  return page.getByRole('complementary', { name: 'Guided tour' });
}

const atStep = (n: number) => new RegExp(`· ${n} of \\d+$`);
const progress = (card: import('@playwright/test').Locator) => card.locator('.tour-progress');
// The draft autosaves a moment after each edit; the checklist reads the saved draft.
const saved = (page: import('@playwright/test').Page, text: string) =>
  expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1') ?? '')).toContain(text);

test('the checklist ticks as the visitor types, and a wrong value keeps the step', async ({ page }, testInfo) => {
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  // Next on a build step plays its pieces; once the checklist is full the tour moves on by itself.
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(progress(card)).toHaveText(atStep(3));
  await expect(card).toContainText('0 of 2 done');
  await expect(card.locator('.tour-why')).toContainText('accrued_interest');
  await page.locator('[data-tour="studio:positions:add"]').click();
  const name = page.locator('[data-tour="position:position1:name"]');
  await name.getByRole('button', { name: 'Rename position1' }).click();
  await name.getByRole('textbox').fill('balance');
  await name.getByRole('textbox').press('Enter');
  await page.locator('[data-tour="position:balance:label"]').fill('Balanse');
  await page.locator('[data-tour="position:balance:label"]').press('Enter');
  await saved(page, '"Balanse"');
  // Give the checklist time to read the saved draft: the misspelt label must not tick.
  await page.waitForTimeout(1500);
  await expect(card).toContainText('0 of 2 done');
  await page.locator('[data-tour="position:balance:label"]').fill('Balance');
  await page.locator('[data-tour="position:balance:label"]').press('Enter');
  await page.locator('[data-tour="position:balance:unit"]').selectOption('currency');
  await page.locator('[data-tour="position:balance:replay-minimum"]').fill('0');
  await page.locator('[data-tour="position:balance:replay-minimum"]').press('Enter');
  await expect(card).toContainText('1 of 2 done');
  const lines = card.getByRole('list', { name: 'What this step adds' }).getByRole('listitem');
  await expect(lines.nth(0)).toHaveAttribute('data-held', 'true');
  await expect(lines.nth(1)).toHaveAttribute('data-held', 'false');
  // One piece short of the step: the tour stays.
  await card.screenshot({ path: testInfo.outputPath('card-ticked.png') });
  await expect(progress(card)).toHaveText(atStep(3));
});

test('a reload mid-build resumes the same step on the same draft', async ({ page }) => {
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(progress(card)).toHaveText(atStep(2));
  const url = page.url();
  await page.reload();
  await expect(progress(card)).toHaveText(atStep(2));
  expect(page.url()).toBe(url);
});

test('reset starts run 2 and removes run 1’s draft; exit keeps the draft', async ({ page }) => {
  const card = await startSavings(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 1)');
  await card.getByRole('button', { name: 'Reset scenario' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple Savings (tour 2)');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('studio.drafts.v1') ?? '')).not.toContain('simple_savings_tour_1');
  await card.getByRole('button', { name: 'Exit' }).click();
  await expect(card).toHaveCount(0);
  await page.goto('#/studio/account-types');
  await expect(page.getByText('Simple Savings (tour 2)')).toBeVisible();
});

test('the panel docks at 375 px and the spotlit table stays visible', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('0 of 2 done');
  const table = page.locator('[data-tour="studio:positions"]');
  await expect(table).toBeInViewport();
  const box = await card.boundingBox();
  expect(box!.y + box!.height).toBeGreaterThan(700);
  // The sheet spans the viewport; long piece labels wrap inside it rather than widening it or overflowing.
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  const overflowing = await card.locator('.tour-checklist, .tour-checklist-label').evaluateAll(elements =>
    elements.filter(element => element.scrollWidth > element.clientWidth).length);
  expect(overflowing).toBe(0);
  await card.screenshot({ path: testInfo.outputPath('card-375.png') });
});

test('with reduced motion the ticks do not animate', async ({ page }, testInfo) => {
  const card = await startSavings(page);
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('0 of 2 done');
  const mark = card.locator('.tour-checklist-mark').first();
  const duration = () => mark.evaluate(element => getComputedStyle(element).transitionDuration);
  expect(await duration()).toBe('0.2s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await duration()).toBe('0s');
  await card.screenshot({ path: testInfo.outputPath('card.png') });
});

test('keyboard only: Enter plays Next and Escape exits', async ({ page }) => {
  const card = await startSavings(page);
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(progress(card)).toHaveText(atStep(2));
  await expect(card).toBeFocused();
  // A build step plays from the keyboard too: Enter on the card fills the description, and the step moves on.
  await page.keyboard.press('Enter');
  await expect(progress(card)).toHaveText(atStep(3), { timeout: 30_000 });
  await saved(page, 'pays tiered interest');
  await expect(card).toBeFocused();
  // Tab reaches the card's own buttons, and Enter on Next plays the next build step.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'Next' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(progress(card)).toHaveText(atStep(4), { timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});
