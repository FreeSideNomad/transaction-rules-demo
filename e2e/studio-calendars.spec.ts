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
});

test('Edit in a draft reuses the type\'s one edit draft and binds a newer calendar revision on request', async ({ page }) => {
  // A second revision of the calendar that Calendar mortgage binds.
  const created = await page.evaluate(async () => {
    const all = (await window.__getApi!('calendar-revisions')).body as any[];
    const base = all.find(c => c.lineage === 'bank_fixture');
    const made = await window.__postApi!('calendar-revisions', { calendar: base.calendar, base_revision: base.revision });
    return { status: made.status, id: (made.body as any).revision as string };
  });
  expect(created.status).toBe(201);
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 2');
  const asked: string[] = [];
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await page.getByRole('button', { name: 'Edit in a draft of Calendar mortgage' }).click();
  await expect(page).toHaveURL(/drafts\/([0-9a-f]+)\/schedules/);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('revision 2');
  const first = page.url();
  await expect(page.locator('[data-tour="calendar:bank_fixture"]')).toContainText('Bound: revision 1');

  // The same draft opens again, and accepting the question binds revision 2.
  await page.goBack();
  page.once('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await page.getByRole('button', { name: 'Edit in a draft of Calendar mortgage' }).click();
  await expect(page).toHaveURL(first);
  await expect(page.locator('[data-tour="calendar:bank_fixture"]')).toContainText('Bound: revision 2');
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('studio.drafts.v1')!)).length)).toBe(1);
});

test('a calendar revision that does not exist is reported in words, not as an error object', async ({ page }) => {
  await page.goto('#/studio/calendars/no-such-calendar');
  await expect(page.getByRole('link', { name: 'Back to Calendars' })).toBeVisible();
  await expect(page.getByText(/^(Error|AccountHttpError): /)).toHaveCount(0);
});
