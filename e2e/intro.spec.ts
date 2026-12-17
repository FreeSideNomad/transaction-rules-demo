import type { Page } from '@playwright/test';
import { expect, initStorage, storedDrafts, test } from './fixtures';

const intro = (page: Page) => page.locator('.intro');
const counter = (page: Page) => intro(page).locator('.intro-counter');

/** A first visit, with the intro allowed to play under automation. */
async function firstVisit(page: Page) {
  await initStorage(page, { 'intro-autoplay': '1' });
  await page.goto('');
  await expect(intro(page)).toBeVisible();
}

async function pause(page: Page) {
  await intro(page).getByRole('button', { name: 'Pause', exact: true }).click();
}

async function nextScene(page: Page, times = 1) {
  for (let i = 0; i < times; i += 1) await intro(page).getByRole('button', { name: 'Next', exact: true }).click();
}

test('the intro plays on a first visit and stays closed after Esc', async ({ page }) => {
  await firstVisit(page);
  await expect(intro(page)).toHaveAttribute('aria-modal', 'true');
  await expect(intro(page).getByRole('heading', { level: 1 })).toHaveText('Post yesterday. Forecast tomorrow. Launch products without code.');
  await page.keyboard.press('Escape');
  await expect(intro(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Accounts', level: 1 })).toBeVisible();
  await expect(intro(page)).toHaveCount(0);
});

test('Next walks all six scenes and Replay starts again', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  const headlines = [
    'Money that arrives late still lands on the right day.', 'Every live account knows its future.',
    'Make an exception without a new product.', 'Launch a product without a release.', 'Don’t take our word for it.',
  ];
  for (const [index, headline] of headlines.entries()) {
    await nextScene(page);
    await expect(intro(page).getByRole('heading', { level: 1 })).toHaveText(headline);
    await expect(counter(page)).toHaveText(`${index + 2} / 6`);
  }
  await expect(intro(page).getByText('Music: “Easy Lemon” Kevin MacLeod (incompetech.com), CC BY 4.0, shortened')).toBeVisible();
  await intro(page).getByRole('button', { name: 'Replay', exact: true }).click();
  await expect(counter(page)).toHaveText('1 / 6');
});

test('a tour card hands off to the guided tour', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  await nextScene(page, 5);
  const card = intro(page).getByRole('listitem').filter({ hasText: 'Back-value a deposit' });
  await card.getByRole('button', { name: 'Start · 6 steps' }).click();
  await expect(intro(page)).toHaveCount(0);
  const tourCard = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(tourCard).toContainText('1 of 6');
  await page.reload();
  await expect(tourCard).toContainText('1 of 6');
  await expect(intro(page)).toHaveCount(0);
});

test('a concept page starts its own tour', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  await nextScene(page, 2);
  await intro(page).getByRole('button', { name: 'Start this tour' }).click();
  await expect(page.getByRole('complementary', { name: 'Guided tour' })).toContainText('1 of 8');
});

test('the top bar replays the intro', async ({ page }) => {
  await firstVisit(page);
  await intro(page).getByRole('button', { name: 'Skip intro · Esc' }).click();
  await expect(intro(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Intro', exact: true }).click();
  await expect(intro(page)).toBeVisible();
  await expect(counter(page)).toHaveText('1 / 6');
});

test('keyboard: focus stays in the intro, arrows change scenes, and Esc still closes it after the focused control goes away', async ({ page }) => {
  await firstVisit(page);
  await pause(page);
  for (let i = 0; i < 14; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.querySelector('.intro')!.contains(document.activeElement))).toBe(true);
  }
  await intro(page).getByRole('button', { name: 'Next', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toHaveText('2 / 6');
  await page.keyboard.press('ArrowLeft');
  await expect(counter(page)).toHaveText('1 / 6');

  // The scene button that is clicked is gone on the scene it opens.
  await intro(page).getByRole('button', { name: /Forecasting/ }).click();
  await expect(counter(page)).toHaveText('3 / 6');
  expect(await page.evaluate(() => document.querySelector('.intro')!.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(intro(page)).toHaveCount(0);
});

test('on a short screen the next scene starts at its top after scrolling, and a tall scene scrolls from its top', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 420 });
  await firstVisit(page);
  await pause(page);
  await nextScene(page, 4);
  const stage = intro(page).locator('.intro-stage');
  await stage.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await nextScene(page);
  expect(await stage.evaluate(element => element.scrollTop)).toBe(0);

  // The sixth scene is taller than the screen.
  await stage.evaluate(element => { element.scrollTop = 0; });
  const [stageTop, headingTop] = await Promise.all([
    stage.evaluate(element => element.getBoundingClientRect().top),
    intro(page).getByRole('heading', { level: 1 }).evaluate(element => element.getBoundingClientRect().top),
  ]);
  expect(headingTop).toBeGreaterThanOrEqual(stageTop);
});

// A draft is saved as it is edited, so starting the tour from one has nothing to ask: the tour starts and the draft stays.
test('starting the tour from a draft with edits asks nothing and keeps the draft', async ({ page }) => {
  const asked: string[] = [];
  page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await firstVisit(page);
  await intro(page).getByRole('button', { name: 'Skip' }).click();
  await page.goto('#/studio/account-types');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account types');
  await page.locator('[data-tour="studio:edit:tiered_savings"]').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  await page.getByRole('button', { name: 'Add position' }).click();
  await expect(page.getByRole('button', { name: 'Rename position1' })).toBeVisible();
  await expect.poll(() => storedDrafts(page)).toContain('position1');
  await page.getByRole('button', { name: 'Intro' }).click();
  await pause(page);
  await nextScene(page, 5);
  await intro(page).getByRole('button', { name: /^Start/ }).first().click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tour'))).not.toBeNull();
  expect(asked).toEqual([]);
  expect(await storedDrafts(page)).toContain('position1');
});

test.describe(() => {
  // A fresh context: page.clock patches the whole context's timers, and closing the page does not undo it.
  test.use({ freshContext: true });
  test('reduced motion: nothing advances on its own', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // A fake clock: 30 s is past the first scene's 21, so a scene timer that ran would have advanced.
    await page.clock.install();
    await firstVisit(page);
    await expect(intro(page).getByRole('button', { name: 'Pause' })).toHaveCount(0);
    await page.clock.runFor(30_000);
    await expect(counter(page)).toHaveText('1 / 6');
  });
});

test('sound is fetched only when it is turned on', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'network behaviour, checked once');
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('easy-lemon.mp3')) requests.push(request.url()); });
  await firstVisit(page);
  await page.waitForTimeout(1_000);
  expect(requests).toHaveLength(0);
  await intro(page).getByRole('button', { name: 'Sound off' }).click();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await expect(intro(page).getByRole('button', { name: 'Sound on' })).toBeVisible();
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('every scene fits 375 px', async ({ page }) => {
    await firstVisit(page);
    await pause(page);
    for (let scene = 1; scene <= 6; scene += 1) {
      await expect(intro(page).getByRole('heading', { level: 1 })).toBeVisible();
      await expect(intro(page).getByRole('button', { name: scene === 6 ? 'Replay' : 'Next', exact: true })).toBeInViewport();
      const overflow = await intro(page).evaluate(element => element.scrollWidth - element.clientWidth);
      expect(overflow, `scene ${scene}`).toBeLessThanOrEqual(0);
      if (scene < 6) await nextScene(page);
    }
  });
});
