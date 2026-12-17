import { expect, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('a revision renders read-only sections, history and actions', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings');
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Draft actions' })).toHaveCount(0);
  await page.locator('[data-tour="studio:nav:rates"]').click();
  await expect(page).toHaveURL(/tiered-savings-v2\?section=rates$/);
  await expect(page.locator('[data-tour="rate:interest:preview"]')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'History' })).toContainText('revision 1');
  await page.locator('[data-tour="studio:edit-draft"]').click();
  await expect(page).toHaveURL(/drafts\//);
});

test('the section in the query, and the old path form, both open a revision section', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2?section=rates');
  await expect(page.locator('[data-tour="rate:interest:preview"]')).toBeVisible();
  await page.goto('#/studio/account-types/tiered-savings-v2/screen');
  await expect(page.getByRole('region', { name: 'Account screen preview' })).toBeVisible();
});

test('Edit as draft reuses the lineage edit draft, and the account screen previews a revision', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2?section=screen');
  await expect(page.getByRole('region', { name: 'Account screen preview' }).locator('[data-tour^="position:"]').first()).toBeVisible();
  await page.locator('[data-tour="studio:edit-draft"]').click();
  await expect(page).toHaveURL(/drafts\/[0-9a-f]+$/);
  const first = page.url();
  await page.goto('#/studio/account-types/tiered-savings-v2');
  await page.locator('[data-tour="studio:edit-draft"]').click();
  await expect(page).toHaveURL(first);
});

test('an older revision links to the latest, and Compare and Open account work', async ({ page }) => {
  const original = await page.evaluate(() => window.__getApi!('account-type-revisions/fixed-mortgage-v1'));
  const configuration = (original.body as unknown as { configuration: unknown }).configuration;
  const next = await page.evaluate(body => window.__postApi!('account-type-revisions', body),
    { configuration, base_revision: 'fixed-mortgage-v1', note: 'Second' });
  expect(next.status).toBe(201);
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  await expect(page.getByText('Revision 2 is the latest')).toBeVisible();
  const history = page.getByRole('complementary', { name: 'History' });
  await expect(history).toContainText('revision 2');
  await expect(history).toContainText('Second');
  await expect(history).toContainText('edited from revision 1');
  await page.getByLabel('Compare with').selectOption({ label: 'revision 2' });
  await expect(page).toHaveURL(/#\/studio\/compare\?left=.*&right=/);
  await page.goBack();
  await expect(page.locator('[data-tour="studio:open-account"]')).toHaveAttribute('href', '#/accounts/new/fixed-mortgage-v1');
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await page.locator('[data-tour="studio:duplicate-name"]').fill('mortgage_copy');
  await page.locator('[data-tour="studio:duplicate-confirm"]').click();
  await expect(page).toHaveURL(/drafts\//);
});

test('a chart line keeps every position it sums, and they are edited as a list', async ({ page }) => {
  // The chart-line editor is behind the charts feature toggle, off by default.
  await page.evaluate(() => localStorage.setItem('feature.charts', '1'));
  await page.goto('#/studio/account-types/credit-card-v1');
  await page.locator('[data-tour="studio:edit-draft"]').click();
  await expect(page).toHaveURL(/drafts\//);
  await page.locator('[data-tour="studio:nav:screen"]').click();
  const line = page.getByRole('group', { name: 'Positions in line 1' });
  await expect(line.getByRole('checkbox', { checked: true })).toHaveCount(5);
  await line.getByRole('checkbox', { name: 'Fees' }).uncheck();
  await expect(line.getByRole('checkbox', { checked: true })).toHaveCount(4);
  await expect(page.locator('[data-tour="studio:nav:screen"]')).not.toContainText('problem');
});

test('with charts off, the overview editor has no chart lines', async ({ page }) => {
  await page.goto('#/studio/account-types/credit-card-v1');
  await page.locator('[data-tour="studio:edit-draft"]').click();
  await expect(page).toHaveURL(/drafts\//);
  await page.locator('[data-tour="studio:nav:screen"]').click();
  await expect(page.getByRole('group', { name: 'Featured positions' }).or(page.locator('[data-tour="studio:overview:summary-position"]')).first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Positions in line 1' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add line' })).toHaveCount(0);
});
