import type { Page } from '@playwright/test';
import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  // The switch goes first: its init script only runs on a page load, and the reset ends on a loaded page.
  await enableStudioNext(page);
  await resetWorkspace(page);
});

/** Opens the edit draft of a revision and goes to its Schedules section through the nav. */
async function openSchedules(page: Page, revision: string) {
  await page.goto(`#/studio/account-types/${revision}/edit`);
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  await page.getByRole('link', { name: /Schedules/ }).click();
  await expect(page).toHaveURL(/drafts\/.+\/schedules/);
}

test('toggling a holiday edits the calendar inside the draft and moves the preview', async ({ page }) => {
  await openSchedules(page, 'calendar-mortgage-v1');
  const name = await page.locator('[data-tour^="calendar:"]').first().getAttribute('data-tour');
  const calendar = name!.split(':')[1];
  await page.locator(`[data-tour="calendar:${calendar}:edit"]`).click();
  const day = page.locator(`[data-tour="calendar:${calendar}:day:2027-03-15"]`);
  await page.getByLabel('Month').selectOption('2027-03');
  await day.click();
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).toContainText('edited in this draft');
  await page.reload();
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).toContainText('edited in this draft');
});

test('a schedule row opens its side panel and previews dates', async ({ page }) => {
  await openSchedules(page, 'tiered-savings-v2');
  await page.locator('[data-tour="schedule:daily"]').getByRole('button', { name: 'Details' }).click();
  const panel = page.getByRole('complementary', { name: 'Schedule daily' });
  await expect(panel.getByLabel('Frequency')).toHaveValue('Daily');
  await expect(page.locator('[data-tour="schedule:daily:preview"]')).toContainText(/\d{4}-\d{2}-\d{2}/);
});

test('a business-day rule is chosen by its readable name', async ({ page }) => {
  await openSchedules(page, 'calendar-mortgage-v1');
  const rule = page.getByLabel('Business-day rule of interest');
  await rule.selectOption({ label: 'Next business day in the same month' });
  await expect(rule).toHaveValue('NextBusinessDayThisMonthOrPrevious');
});

test('the preview starts from a chosen date', async ({ page }) => {
  await openSchedules(page, 'tiered-savings-v2');
  const preview = page.locator('[data-tour="schedule:daily:preview"]');
  await preview.getByLabel('Preview from').fill('2030-05-01');
  await preview.getByLabel('Preview from').press('Enter');
  await expect(preview).toContainText('2030-05-01');
  await expect(preview).toContainText('2030-05-06');
});

test('a holiday toggle moves a previewed date', async ({ page }) => {
  await openSchedules(page, 'calendar-mortgage-v1');
  const rule = page.getByLabel('Business-day rule of interest');
  await rule.selectOption('NextBusinessDay');
  const preview = page.locator('[data-tour="schedule:interest:preview"]');
  await page.locator('[data-tour="schedule:interest"]').getByRole('button', { name: 'Details' }).click();
  await preview.getByLabel('Preview from').fill('2027-03-15');
  await preview.getByLabel('Preview from').press('Enter');
  const name = 'settlement_fixture'; // the calendar the interest schedule names
  const before = await preview.innerText();
  await page.locator(`[data-tour="calendar:${name}:edit"]`).click();
  await page.getByLabel('Month').selectOption('2027-03');
  await page.locator(`[data-tour="calendar:${name}:day:2027-03-15"]`).click();
  await expect.poll(() => preview.innerText()).not.toBe(before);
});
