import type { Page } from '@playwright/test';
import { expect, resetWorkspace, test } from './fixtures';

const PHONE = { width: 375, height: 812 };

async function start(page: Page, title: string) {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: `Start ${title}` }).click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText('1 of');
  return card;
}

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
