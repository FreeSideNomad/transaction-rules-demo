import type { Page } from '@playwright/test';
import { expect, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

/** A weekday about a month ahead, so it is in the month list whatever today is, and a holiday there moves a business-day date. */
function holidayCandidate() {
  const day = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 15);
  while (day.getDay() === 0 || day.getDay() === 6) day.setDate(day.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  return { date, month: date.slice(0, 7) };
}
const stored = (page: Page, text: string) => page.evaluate(text => localStorage.getItem('studio.drafts.v1')?.includes(text) ?? false, text);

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
  const { date, month } = holidayCandidate();
  const day = page.locator(`[data-tour="calendar:${calendar}:day:${date}"]`);
  await page.getByLabel('Month').selectOption(month);
  await day.click();
  await expect(page.locator(`[data-tour="calendar:${calendar}"]`)).toContainText('edited in this draft');
  await expect.poll(() => stored(page, '"calendar_edits":{"' + calendar + '"')).toBe(true);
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
  await rule.selectOption({ label: 'Next Business Day This Month Or Previous' });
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
  const { date, month } = holidayCandidate();
  await preview.getByLabel('Preview from').fill(date);
  await preview.getByLabel('Preview from').press('Enter');
  const name = 'settlement_fixture'; // the calendar the interest schedule names
  const before = await preview.innerText();
  await page.locator(`[data-tour="calendar:${name}:edit"]`).click();
  await page.getByLabel('Month').selectOption(month);
  await page.locator(`[data-tour="calendar:${name}:day:${date}"]`).click();
  await expect.poll(() => preview.innerText()).not.toBe(before);
});

test('a calendar is made the default in its edit panel, published with the type, and shown on the calendar page', async ({ page }) => {
  await openSchedules(page, 'calendar-mortgage-v1');
  await page.locator('[data-tour="calendar:branch_fixture:edit"]').click();
  const box = page.getByLabel('Default calendar branch_fixture');
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.locator('[data-tour="calendar:branch_fixture"]')).toContainText('edited in this draft (1 change)');
  await expect.poll(() => stored(page, '"is_default":true')).toBe(true);
  // Unticking it again is no change at all.
  await box.uncheck();
  await expect(page.locator('[data-tour="calendar:branch_fixture"]')).not.toContainText('edited in this draft');
  await box.check();
  await publishDraft(page);
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: /^Branch fixture/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Branch fixture · revision 2');
  await expect(page.getByText('Default calendar: Yes')).toBeVisible();
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: /^Settlement fixture/ }).click();
  await expect(page.getByText('Default calendar: No')).toBeVisible();
});

test('a published revision shows its bound calendars and previews with them', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1?section=schedules');
  const card = page.locator('[data-tour^="calendar:"]').first();
  await expect(card).toBeVisible();
  await expect(card).toContainText('Bound: revision');
  await expect(card.getByRole('button', { name: 'View holidays' })).toBeEnabled();
  // The interest schedule names settlement_fixture, which closes Monday 2025-03-17: the date moves to the next business day.
  await page.locator('[data-tour="schedule:interest"]').getByRole('button', { name: 'Details' }).click();
  const preview = page.locator('[data-tour="schedule:interest:preview"]');
  await preview.getByLabel('Preview from').fill('2025-03-17');
  await expect(preview).toContainText('↷ 2025-03-18');
  await expect(preview).not.toContainText('not moved off non-business days');
  // The redemption schedule names none, so the calendar accounts are opened with applies: the presentation preselects branch_fixture,
  // which is closed on 2025-02-17 (bank_fixture, the default, is not) and open on 2025-04-21 (bank_fixture is closed).
  await page.locator('[data-tour="schedule:redemption"]').getByRole('button', { name: 'Details' }).click();
  const redemption = page.locator('[data-tour="schedule:redemption:preview"]');
  await redemption.getByLabel('Preview from').fill('2025-02-17');
  await expect(redemption).toContainText('↷ 2025-02-18');
  await redemption.getByLabel('Preview from').fill('2025-04-21');
  await expect(redemption).toContainText('2025-04-21');
  await expect(redemption).not.toContainText('↷ 2025-04-22');
});
