import type { Locator } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

// The tour's panel is docked, but its step's screen can still grow and shift while it renders, so a
// pointer's press and release could land on different spots and make no click. The panel's buttons are
// checked as a click would be (visible, enabled, steady, nothing over them), then pressed from the
// keyboard, which reaches the button wherever it is.
async function press(card: Locator, name: 'Next' | 'Finish' | 'Exit' | 'Reset scenario') {
  const button = card.getByRole('button', { name });
  await button.click({ trial: true });
  await button.press('Enter');
}

test('the account screen carries tour anchors', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  for (const key of ['positions', 'position:balance', 'action:deposit', 'nav:terms', 'ledger']) {
    await expect(page.locator(`[data-tour="${key}"]`)).toBeVisible();
  }
  await page.locator('[data-tour="action:deposit"]').click();
  await expect(page.locator('[data-tour="dialog"]')).toBeVisible();
  await expect(page.locator('[data-tour="dialog:preview"]')).toBeVisible();
  await expect(page.locator('[data-tour="dialog:apply"]')).toBeVisible();
});

test('a visitor starts a tour and walks it by hand', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 6');
  await expect(page).toHaveURL(/#\/accounts\/detail\/[^/]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tour · Back-value a deposit · 1');
  await press(card, 'Next');
  await press(card, 'Next');
  await expect(card).toContainText('3 of 6');
  // By hand: the dialog opens prefilled.
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.getByLabel('Amount')).toHaveValue('1000');
  await expect(dialog.getByLabel('Value date')).toHaveValue('2026-11-18');
  // The tour steps aside for the open dialog: no spotlight dims it, and the panel leaves focus with it.
  await expect(page.locator('[role="dialog"][data-state="open"]')).toBeVisible();
  await expect(page.locator('.tour-spotlight')).toHaveCount(0);
  await expect(page.locator('.tour-card')).not.toBeFocused();
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('4 of 6');
});

test('a reload resumes the tour and exit keeps the account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await press(card, 'Next');
  await page.reload();
  await expect(card).toContainText('2 of 6');
  await press(card, 'Exit');
  await expect(card).toHaveCount(0);
  await page.goto('#/accounts');
  await expect(page.getByRole('link', { name: 'Open Tour · Back-value a deposit · 1', exact: true })).toBeVisible();
});

test('Next plays an action only on the tour account, never on another one', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await press(card, 'Next');
  await press(card, 'Next');
  await expect(card).toContainText('3 of 6');
  const tourAccount = page.url();
  // Another account with the same Deposit button.
  await page.goto('#/accounts/tiered-savings');
  await expect(page.locator('[data-tour="action:deposit"]')).toBeVisible();
  await press(card, 'Next');
  await expect(card).toContainText("Next went back to this tour's account");
  await expect(page).toHaveURL(tourAccount);
  await expect(card).toContainText('3 of 6');
  await expect(page.locator('[data-tour="dialog"]')).toHaveCount(0);
  await press(card, 'Next');
  await expect(card).toContainText('4 of 6', { timeout: 30_000 });
});

test('an action that is playing stops when the page goes to another account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await press(card, 'Next');
  await press(card, 'Next');
  await expect(card).toContainText('3 of 6');
  // The deposit plays at a visitor's pace; meanwhile the page goes to another account with the same Deposit button.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await card.getByRole('button', { name: 'Next' }).click();
  await page.goto('#/accounts/tiered-savings');
  await expect(card).toContainText('the page moved elsewhere', { timeout: 30_000 });
  await expect(card).toContainText('3 of 6');
  await expect(page.locator('[data-tour="dialog"]')).toHaveCount(0);
});

test('different values bring up the mismatch notice and reset opens a fresh account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await press(card, 'Next');
  await press(card, 'Next');
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await dialog.getByLabel('Amount').fill('5');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('differs from the tour');
  await press(card, 'Reset scenario');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tour · Back-value a deposit · 2');
  await expect(card).toContainText('1 of 6');
  // The reset is done once its button is back; it deleted the old tour account.
  await expect(card.getByRole('button', { name: 'Reset scenario' })).toBeEnabled();
  await expect(card.getByRole('alert')).toHaveCount(0);
  await page.goto('#/accounts');
  await expect(page.getByRole('link', { name: 'Open Tour · Back-value a deposit · 2', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Tour · Back-value a deposit · 1', exact: true })).toHaveCount(0);
});

for (const size of [{ width: 375, height: 812 }, { width: 1280, height: 720 }]) {
  test(`at ${size.width} px the tour panel stays under the open action dialog`, async ({ page }) => {
    await page.setViewportSize(size);
    await resetWorkspace(page);
    await page.goto('#/accounts');
    await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
    const card = page.getByRole('complementary', { name: 'Guided tour' });
    for (let i = 0; i < 2; i++) await press(card, 'Next');
    await expect(card).toContainText('3 of 6');
    await page.locator('[data-tour="action:deposit"]').click();
    const dialog = page.locator('[data-tour="dialog"]');
    await dialog.locator('[data-tour="dialog:preview"]').click();
    const apply = dialog.locator('[data-tour="dialog:apply"]');
    await expect(apply).toBeEnabled();
    await expect(apply).toBeInViewport();
    // The dialog has the screen: the panel stays docked but is lowered beneath the dialog's backdrop.
    // While Radix's modal is open the body is pointer-events:none, so elementFromPoint skips the panel
    // and cannot show it painting over the dialog: compare the stacking as well.
    // Radix may also hide the rest of the page from the accessibility tree (aria-hidden) while its modal is open,
    // so the panel is found by its class here, not by its role.
    await expect(page.locator('.tour-card')).toHaveAttribute('data-aside', '');
    const z = await page.evaluate(() => ({
      panel: Number(getComputedStyle(document.querySelector('.tour-card')!).zIndex),
      overlay: Number(getComputedStyle(document.querySelector('.dialog-overlay')!).zIndex),
    }));
    expect(z.panel).toBeLessThan(z.overlay);
    await expect.poll(() => apply.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return top !== null && button.contains(top) && !top.closest('.tour-card');
    })).toBe(true);
    await apply.click();
    await expect(card).toContainText('4 of 6');
    await expect(card).toBeInViewport();
  });
}

test('after a played step the next anchor is scrolled into view', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 0; i < 3; i++) await press(card, 'Next');
  await expect(card).toContainText('4 of 6');
  await expect(card).toBeFocused();
  // Most of it, not a sliver at the bottom edge. The month-end interest rows make the ledger taller
  // than this viewport, so it counts as most of it once it fills most of the viewport.
  await expect.poll(() => page.locator('[data-tour="ledger"]').evaluate(ledger => {
    const box = ledger.getBoundingClientRect();
    const shown = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
    return shown / Math.min(box.height, window.innerHeight);
  })).toBeGreaterThan(0.9);
});

test('a workspace reset mid-tour brings up the missing-account notice', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 6');
  const account = page.url();
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByRole('button', { name: 'Reset to demo data' }).click();
  await page.getByRole('dialog', { name: 'Reset to demo data' }).getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Workspace reset');
  await page.goto(account);
  await expect(card).toContainText("This tour's account is gone");
  await expect(card.getByRole('button', { name: 'Next' })).toBeDisabled();
});

test('Next plays an action step through the real dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 0; i < 2; i++) await press(card, 'Next');
  await press(card, 'Next');
  await expect(card).toContainText('4 of 6');
  await expect(page.locator('[data-tour="ledger"]')).toContainText('2026-11-18');
  // The dialog has closed and the panel holds focus again, so Enter goes on to the next step.
  await expect(page.locator('[role="dialog"][data-state="open"]')).toHaveCount(0);
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('5 of 6');
});

test('the whole tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 6; i++) {
    await expect(card).toContainText(`${i} of 6`);
    await expect(page.locator('.tour-spotlight')).toBeVisible();
    await press(card, 'Next');
  }
  await press(card, 'Finish');
  await expect(card).toHaveCount(0);
});

test('exit while a step plays stops it and leaves no progress or posting behind', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 0; i < 2; i++) await press(card, 'Next');
  await expect(card).toContainText('3 of 6');
  const ledger = page.locator('[data-tour="ledger"]');
  await expect(ledger).toBeVisible();
  await expect(ledger).not.toContainText('2026-11-18');
  const account = page.url();
  // Motion is on, so the pointer is still gliding when Exit is pressed.
  await press(card, 'Next');
  await press(card, 'Exit');
  await expect(card).toHaveCount(0);
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  await expect(page.locator('.tour-pointer')).toHaveCount(0);
  // Longer than the whole play would take, had it carried on.
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => localStorage.getItem('tour'))).toBeNull();
  await page.goto(account);
  await page.reload();
  await expect(ledger).toBeVisible();
  await expect(ledger).not.toContainText('2026-11-18');
  await expect(card).toHaveCount(0);
});

test('the tour works from the keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('2 of 6');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});

test('at 375 px the card docks to the bottom and the anchor stays visible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  const box = (await card.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(812 - 24);
  await expect(page.locator('[data-tour="positions"]')).toBeInViewport();
});

test('the mortgage tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 8; i++) {
    await expect(card).toContainText(`${i} of 8`);
    if (i === 3) {
      // The forecast runs on a copy: the stored revision and the ledger are the same after it plays.
      const id = page.url().match(/#\/accounts\/detail\/([^/?]+)/)![1];
      const stored = () => page.evaluate(async accountId => (await window.__getApi!('accounts/' + accountId)).body.record.revision, id);
      const ledger = page.locator('[data-tour="ledger"]');
      const before = { revision: await stored(), ledger: await ledger.innerText() };
      await press(card, 'Next');
      await expect(card).toContainText('4 of 8');
      await expect(page.locator('[role="dialog"][data-state="open"]')).toHaveCount(0);
      expect({ revision: await stored(), ledger: await ledger.innerText() }).toEqual(before);
      continue;
    }
    await press(card, 'Next');
  }
  await expect(card).toContainText('8 of 8');
  await expect(page.locator('[data-tour="schedule"]')).toContainText('Posted');
  await press(card, 'Finish');
  await expect(card).toHaveCount(0);
});

test('a visitor takes the payment holiday by hand through the prefilled dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 5; i++) await press(card, 'Next');
  await expect(card).toContainText('5 of 8');
  await page.locator('[data-tour="action:solve"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.locator('[name="fixed:2027-06-15"]')).toHaveValue('0');
  await expect(dialog.locator('[name="fixed:2027-03-15"]')).toHaveValue(/^6000/);
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:preview-result"]')).toBeVisible();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('6 of 8');
});

test('the card tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 7; i++) {
    await expect(card).toContainText(`${i} of 7`);
    // After the day ends the waiver has lapsed: the 15 February fee is on the card.
    if (i === 5) await expect(page.locator('[data-tour="position:fees"] strong')).toHaveText(/^USD\s35\.00$/);
    // The waterfall step: the payment is the newest row. Page to it and open its postings in the order the text names.
    if (i === 6) {
      const pager = page.locator('.panel-footer').filter({ hasText: /Page \d+ of \d+/ });
      while (await pager.getByRole('button', { name: 'Next' }).isEnabled()) await pager.getByRole('button', { name: 'Next' }).click();
      const row = page.locator('[data-tour="ledger"] tr').filter({ hasText: 'Triggered postings (5)' });
      await row.locator('summary').filter({ hasText: 'Triggered postings' }).click();
      await expect(row.locator('li')).toHaveText([
        /^Payment to billed interest USD\s24\.98/, /^Payment to fees USD\s35\.00/, /^Payment to cash advances USD\s0\.00/,
        /^Payment to purchases USD\s440\.02/, /^Payment to balance transfers USD\s0\.00/,
      ]);
    }
    await press(card, 'Next');
  }
  await press(card, 'Finish');
  await expect(card).toHaveCount(0);
});

test('a visitor adds the late-fee waiver by hand through the prefilled override form', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await press(card, 'Next');
  await expect(card).toContainText('2 of 7');
  await page.locator('[data-tour="action:override"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.locator('[name="override_type"]')).toHaveValue('rule');
  await expect(dialog.locator('[name="rule"]')).toHaveValue('ScheduledTransaction:late_fee');
  await expect(dialog.locator('[name="rule_change"]')).toHaveValue('suppress');
  await expect(dialog.locator('[name="to"]')).toHaveValue('2027-02-01');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:preview-result"]')).toBeVisible();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('3 of 7');
});

test('the tour list offers every tour in order, account tours first', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  // The buttons read "Start" and carry the title as their name: read the titles in list order.
  // A retrying assertion: the list renders once the worker answers.
  await expect(page.locator('.tour-list strong')).toHaveText([/Back-value a deposit/, /Change a mortgage's future/,
    /Waive a late fee/, /Build a savings account/, /Build a term loan/]);
});

test('a reload on the mortgage schedule step resumes there', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await press(card, 'Next');
  await expect(card).toContainText('2 of 8');
  await expect(page).toHaveURL(/\/schedule$/);
  await page.reload();
  await expect(card).toContainText('2 of 8');
  await expect(page.locator('[data-tour="schedule"]')).toBeVisible();
});

test('at 375 px the compare step keeps its anchor visible above the docked panel', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 4; i++) await press(card, 'Next');
  await expect(card).toContainText('4 of 7');
  await expect(page).toHaveURL(/compare\?with=credit-card-twin$/);
  await expect(page.locator('[data-tour="comparison"]')).toBeInViewport();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
});

test('an unrelated write on the forecast step leaves the tour there and Next still plays the forecast', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 3; i++) await press(card, 'Next');
  await expect(card).toContainText('3 of 8');
  // The visitor runs day ends by hand instead of the forecast.
  await page.getByRole('button', { name: 'Run day ends', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Run day ends' });
  await dialog.getByLabel('Target business date').fill('2027-01-02');
  await dialog.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Business date 2027-01-02/)).toBeVisible();
  await expect(card).toContainText('3 of 8');
  await expect(card.getByText('The account now differs from the tour.')).toHaveCount(0);
  // Next still plays the forecast and moves on.
  await press(card, 'Next');
  await expect(card).toContainText('4 of 8');
});

test('at 375 px the waterfall step leaves the ledger pager reachable above the docked panel', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  for (let i = 1; i < 6; i++) await press(card, 'Next');
  await expect(card).toContainText('6 of 7');
  const pager = page.locator('.panel-footer').filter({ hasText: /Page \d+ of \d+/ });
  const next = pager.getByRole('button', { name: 'Next' });
  while (await next.isEnabled()) {
    // The ledger ends the page: the body is the page's scroll container and ends where the sheet begins,
    // so scrolled to its very end the pager sits above the docked panel. Scrolled and measured in one go,
    // and again until it holds: the step and each new page bring the tour's anchor back into view a
    // moment later, which can scroll the body up again.
    await expect.poll(() => next.evaluate(button => {
      document.body.scrollTo(0, document.body.scrollHeight);
      const pager = button.getBoundingClientRect(), dock = document.querySelector('.tour-card')!.getBoundingClientRect();
      // bodyEndsAtDock assumes the body's top is at the viewport's top, so its client height ends at the sheet.
      const body = document.body, bodyBottom = body.getBoundingClientRect().top + body.clientHeight;
      return {
        fits: pager.bottom <= dock.top, bodyEndsAtDock: Math.abs(bodyBottom - dock.top) <= 1,
        pagerBottom: pager.bottom, dockTop: dock.top, bodyBottom,
      };
    })).toMatchObject({ fits: true, bodyEndsAtDock: true });
    await next.click();
  }
  const row = page.locator('[data-tour="ledger"] tr').filter({ hasText: 'Triggered postings (5)' });
  await expect(row).toBeVisible();
});
