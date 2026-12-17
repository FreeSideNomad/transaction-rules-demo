import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('the calendar catalog lists lineages and the types bound to them', async ({ page }) => {
  await page.goto('#/studio/calendars');
  const table = page.getByRole('table', { name: 'Calendars' });
  await expect(table.getByRole('row')).not.toHaveCount(1);
  await expect(table.getByRole('columnheader')).toHaveText(['Calendar', 'Latest revision', 'Holidays', 'Used by']);
  await expect(page.getByRole('link', { name: 'Calendars', exact: true })).toHaveAttribute('data-section-active', 'true');
  await table.getByRole('link').first().click();
  await expect(page.getByRole('button', { name: /Edit in a draft of/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /Edit in a draft of/ }).first().click();
  await expect(page).toHaveURL(/drafts\/.+\/schedules/);
});

test('the Used by cell links to the revision of each bound type', async ({ page }) => {
  await page.goto('#/studio/calendars');
  const row = page.getByRole('row').filter({ hasText: 'Bank fixture' });
  await row.getByRole('link', { name: 'Calendar mortgage' }).click();
  await expect(page).toHaveURL(/#\/studio\/account-types\/calendar-mortgage-v1/);
});

test('a calendar revision shows a read-only month grid, holidays by year and the weekend in words', async ({ page }) => {
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'GB', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^GB · revision \d+$/);
  await expect(page.getByRole('link', { name: 'Calendars', exact: true })).toHaveAttribute('data-section-active', 'true');
  await expect(page.getByText('Weekend: Saturday and Sunday')).toBeVisible();
  await page.getByLabel('Year', { exact: true }).selectOption('2026');
  await page.getByLabel('Month', { exact: true }).selectOption('2026-01');
  const grid = page.getByRole('group', { name: 'Days of 2026-01' });
  await expect(grid.getByRole('button', { name: '2026-01-01' })).toBeDisabled();
  await expect(grid.getByRole('button', { name: '2026-01-01' })).toHaveAttribute('aria-pressed', 'true');
  await expect(grid.getByRole('button', { name: '2026-01-02' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('table', { name: 'Holidays in 2026' }).getByRole('cell', { name: '2026-01-01' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Holidays in 2026' }).getByRole('cell', { name: "New Year's Day" })).toBeVisible();
  // Added on main by the findings sweep: a calendar revision that does not exist is reported in words, not as an error object.
  await page.goto('#/studio/calendars/no-such-calendar');
  await expect(page.getByRole('link', { name: 'Back to Calendars' })).toBeVisible();
  await expect(page.getByText(/^(Error|AccountHttpError): /)).toHaveCount(0);
});
