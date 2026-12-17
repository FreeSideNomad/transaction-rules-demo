import type { Locator, Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

const PHONE = { width: 375, height: 812 };

// The panel's buttons are checked as a click would be, then pressed from the keyboard (see tour.spec.ts).
async function press(card: Locator, name: 'Next' | 'Exit') {
  const button = card.getByRole('button', { name });
  await button.click({ trial: true });
  await button.press('Enter');
}

async function start(page: Page, title: string) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: `Start ${title}` }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText('1 of');
  return card;
}

/** Where the page's visible area ends, against the panel's top. */
const bodyEnd = (page: Page) => page.evaluate(() => {
  const body = document.body, panel = document.querySelector('.tour-card')!.getBoundingClientRect();
  return { bodyBottom: body.getBoundingClientRect().top + body.clientHeight, panelTop: panel.top };
});

test('at 375 px a Studio side sheet opened during a build tour fits between the top of the screen and the panel', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await start(page, 'Build a savings account');
  await page.getByLabel('Section', { exact: true }).selectOption('rules');
  await page.locator('[data-tour="transaction-types:add"]').click();
  const details = page.locator('[data-tour^="transaction-type:"][data-tour$=":details"]').first();
  await details.click();
  const sheet = page.locator('.studio-sheet');
  await expect(sheet).toBeVisible();
  // Enough posting rules to make the sheet taller than the room above the panel.
  const addRule = sheet.locator('[data-tour$=":add-rule"]');
  for (let i = 0; i < 12; i++) await addRule.click();
  await expect.poll(() => page.evaluate(() => {
    const sheet = document.querySelector('.studio-sheet')!.getBoundingClientRect();
    const panel = document.querySelector('.tour-card')!.getBoundingClientRect();
    return { top: sheet.top >= 0, abovePanel: sheet.bottom <= panel.top + 0.5, sheetTop: sheet.top, sheetBottom: sheet.bottom, panelTop: panel.top };
  })).toMatchObject({ top: true, abovePanel: true });
  // Its heading and Close button are on screen once its own content is scrolled back to the top.
  await sheet.evaluate(element => { element.scrollTop = 0; });
  await expect(sheet.locator('[data-tour="studio:panel:close"]')).toBeInViewport({ ratio: 1 });
  // The open sheet is modal: its backdrop covers the panel, which must not look live above it.
  const z = await page.evaluate(() => ({
    panel: Number(getComputedStyle(document.querySelector('.tour-card')!).zIndex),
    overlay: Number(getComputedStyle(document.querySelector('.studio-sheet-overlay')!).zIndex),
  }));
  expect(z.panel).toBeLessThan(z.overlay);
});

test('at 375 px a Studio menu that opens over the panel is drawn above it', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, 'Build a savings account');
  await page.getByLabel('Section', { exact: true }).selectOption('rules');
  const trigger = page.locator('[data-tour="studio:add-rule"]');
  await expect(trigger).toBeAttached();
  // Enough transaction types to put the rules' menu button below the panel's top, then scrolled to just above it.
  const add = page.locator('[data-tour="transaction-types:add"]');
  for (let i = 0; i < 10; i++) {
    const low = await trigger.evaluate(button => {
      const top = document.body.scrollTop + button.getBoundingClientRect().bottom;
      return top > document.querySelector('.tour-card')!.getBoundingClientRect().top + 40;
    });
    if (low) break;
    await add.click();
  }
  await trigger.evaluate(button => {
    const panel = document.querySelector('.tour-card')!.getBoundingClientRect();
    document.body.scrollTop += button.getBoundingClientRect().bottom - (panel.top - 10);
  });
  await trigger.click();
  const item = page.locator('[data-tour="studio:add-rule:scheduled"]');
  await expect(item).toBeVisible();
  const hit = await item.evaluate(element => {
    // The open menu makes the rest of the page ignore the pointer (pointer-events: none), so hit testing would
    // skip the panel whatever its stacking: the panel takes the pointer again for the one look.
    const card = document.querySelector<HTMLElement>('.tour-card')!;
    const rect = element.getBoundingClientRect(), panel = card.getBoundingClientRect();
    card.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    card.style.pointerEvents = '';
    return { overPanel: rect.top + rect.height / 2 > panel.top, item: top !== null && element.contains(top) };
  });
  // The menu really is over the panel, and the menu item is what a pointer there reaches.
  expect(hit).toEqual({ overPanel: true, item: true });
});

test('starting a tour on a scrolled page and leaving it keep the reading position', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  // No tour starts from an account page: tours start from the list. Starting one from a scrolled list is the real
  // route into the panel's effect, which moves the window's scroll into the body the moment the panel opens.
  // The tour then routes to its account a moment later, which scrolls on its own, so the body is read as the
  // panel opens: in the observer of the attribute that turns the body into the scroller.
  const button = page.getByRole('button', { name: 'Start Back-value a deposit' });
  await button.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => {
    const record = window as unknown as { __read: { before: number; body?: number } };
    record.__read = { before: scrollY };
    addEventListener('scroll', () => { if (!document.documentElement.hasAttribute('data-tour-panel')) record.__read.before = scrollY; });
    new MutationObserver((_, observer) => {
      if (!document.documentElement.hasAttribute('data-tour-panel')) return;
      record.__read.body = document.body.scrollTop;
      observer.disconnect();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tour-panel'] });
  });
  await button.click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 6');
  const read = await page.evaluate(() => (window as unknown as { __read: { before: number; body?: number } }).__read);
  expect(read.before).toBeGreaterThan(100);
  expect(Math.abs(read.body! - read.before)).toBeLessThanOrEqual(2);
  // Leaving: the body's scroll goes back to the window.
  await expect.poll(() => page.evaluate(() => {
    document.body.scrollTop = 300;
    return document.body.scrollTop;
  })).toBe(300);
  await press(card, 'Exit');
  await expect(card).toHaveCount(0);
  expect(Math.abs(await page.evaluate(() => scrollY) - 300)).toBeLessThanOrEqual(2);
});

test('a window that narrows under an open dialog leaves the page ending at the panel once the dialog closes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await start(page, 'Back-value a deposit');
  for (let i = 0; i < 2; i++) await press(card, 'Next');
  await expect(card).toContainText('3 of 6');
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog).toBeVisible();
  await page.setViewportSize(PHONE);
  const endsAtPanel = async () => {
    const { bodyBottom, panelTop } = await bodyEnd(page);
    return Math.abs(bodyBottom - panelTop) <= 1 ? 'ends at the panel' : `${bodyBottom} vs ${panelTop}`;
  };
  // Measured while the dialog is still open, not only once it has gone.
  await expect.poll(endsAtPanel).toBe('ends at the panel');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(endsAtPanel).toBe('ends at the panel');
});

test('Page Down on the focused panel scrolls the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await start(page, 'Back-value a deposit');
  await page.evaluate(() => { document.body.scrollTop = 0; });
  await card.focus();
  await expect(card).toBeFocused();
  // Page Down scrolls the panel's own text first (tour-overlay.tsx), so it reaches the page only once the panel has
  // settled at its size with nothing of its own left to scroll; under load the key could land before that.
  await expect.poll(() => card.evaluate(panel => panel.scrollHeight - panel.clientHeight)).toBeLessThanOrEqual(1);
  const before = await page.evaluate(() => document.body.scrollTop);
  await page.keyboard.press('PageDown');
  await expect.poll(() => page.evaluate(() => document.body.scrollTop)).toBeGreaterThan(before + 100);
  await page.keyboard.press('End');
  await expect.poll(() => page.evaluate(() => document.body.scrollTop + document.body.clientHeight >= document.body.scrollHeight - 1)).toBe(true);
  await page.keyboard.press('Home');
  await expect.poll(() => page.evaluate(() => document.body.scrollTop)).toBe(0);
});

test('printing during a tour leaves out the panel and prints the whole page', async ({ page }) => {
  const card = await start(page, 'Back-value a deposit');
  await expect(card).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.tour-card')).toBeHidden();
  const style = await page.evaluate(() => ({
    root: getComputedStyle(document.documentElement).overflowY, body: getComputedStyle(document.body).overflowY,
    bodyFits: document.body.scrollHeight <= document.body.clientHeight + 1,
  }));
  expect(style).toEqual({ root: 'visible', body: 'visible', bodyFits: true });
});

test('at 375 px a step target at the end of the visible area stays in view when the panel grows', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const card = await start(page, 'Build a term loan');
  await press(card, 'Next');
  await expect(card).toContainText('2 of');
  const target = page.locator('[data-tour="studio:identity:description"]');
  // Put the target right at the end of the page's visible area, as scrolling it into view from above does.
  await expect.poll(() => target.evaluate(element => {
    const body = document.body, end = body.getBoundingClientRect().top + body.clientHeight;
    body.scrollTop += element.getBoundingClientRect().bottom - end;
    return Math.abs(element.getBoundingClientRect().bottom - end) <= 1;
  })).toBe(true);
  // The panel grows (a checklist that arrives late does this): the page's visible area gets shorter.
  await page.evaluate(() => {
    const filler = document.createElement('div');
    filler.style.height = '120px';
    document.querySelector('.tour-card')!.prepend(filler);
  });
  await expect.poll(() => target.evaluate(element => {
    const body = document.body, end = body.getBoundingClientRect().top + body.clientHeight;
    return element.getBoundingClientRect().bottom <= end + 1;
  })).toBe(true);
});
