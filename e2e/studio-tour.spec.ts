import { expect, resetWorkspace, test } from './fixtures';

// These use only the first four steps of the savings tour (intro, identity, positions, money), which keep their ids and pieces.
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

test('a visitor builds the first steps by hand and from the keyboard, a reload resumes, and Next brings them back to the draft', async ({ page }, testInfo) => {
  const card = await startSavings(page);
  // Keyboard only: Enter plays Next, and the card keeps focus.
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(progress(card)).toHaveText(atStep(2));
  await expect(card).toBeFocused();
  // A reload mid-build resumes the same step on the same draft.
  const url = page.url();
  await page.reload();
  await expect(progress(card)).toHaveText(atStep(2));
  expect(page.url()).toBe(url);
  // A build step typed by hand ticks and moves on. The field commits when it loses focus, as a visitor's Tab or click elsewhere does.
  const description = page.locator('[data-tour="studio:identity:description"]');
  await description.fill('A simple savings account that pays tiered interest at each month end.');
  await description.press('Tab');
  await expect(progress(card)).toHaveText(atStep(3));
  // The checklist ticks as the visitor types, and a wrong value keeps the step.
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
  // Next goes back to the tour draft before it plays, and never edits another page.
  await page.goto('#/studio/account-types');
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText("Next went back to this tour's draft");
  await expect(page).toHaveURL(url);
  await expect(progress(card)).toHaveText(atStep(3));
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(progress(card)).toHaveText(atStep(4), { timeout: 60_000 });
  // The step moved on, so the card has focus again, and Escape exits.
  await expect(card).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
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

// Kept from main's findings sweep: build steps played from the keyboard.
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

test.describe('375 px', () => {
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
    expect(box!.x).toBe(0);
    expect(box!.width).toBe(375);
    const overflowing = await card.locator('.tour-checklist, .tour-checklist-label').evaluateAll(elements =>
      elements.filter(element => element.scrollWidth > element.clientWidth).length);
    expect(overflowing).toBe(0);
    await card.screenshot({ path: testInfo.outputPath('card-375.png') });
  });
});
