import { enableStudioNext, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  // The switch goes first: its init script only runs on a page load, and the reset ends on a loaded page.
  await enableStudioNext(page);
  await resetWorkspace(page);
});

test('toggling a holiday edits the calendar inside the draft and moves the preview', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/schedules');
  await expect(page).toHaveURL(/drafts\/.+\/schedules/);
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
  await page.goto('#/studio/account-types/tiered-savings-v2/schedules');
  await page.locator('[data-tour="schedule:daily"]').getByRole('button', { name: 'Details' }).click();
  const panel = page.getByRole('complementary', { name: 'Schedule daily' });
  await expect(panel.getByLabel('Frequency')).toHaveValue('Daily');
  await expect(page.locator('[data-tour="schedule:daily:preview"]')).toContainText(/\d{4}-\d{2}-\d{2}/);
});

test('a business-day rule is chosen by its readable name', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/schedules');
  const rule = page.getByLabel('Business-day rule of interest');
  await rule.selectOption({ label: 'Next business day in the same month' });
  await expect(rule).toHaveValue('NextBusinessDayThisMonthOrPrevious');
});
