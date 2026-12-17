import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
// The seeded account on the tiered_savings lineage: Tiered Savings itself is on the monthly-interest product.
const savingsForecastLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered savings · forecast', exact: true });
const openRevisionAccount = (page: Page) => page.locator('[data-tour="studio:open-account"]').click();
const stored = (page: Page, text: string) => page.evaluate(text => localStorage.getItem('studio.drafts.v1')?.includes(text) ?? false, text);

// Its own journey (c): it publishes Tiered savings and opens accounts on it, so other edits to that draft would change what it publishes.
test('a relabelled, re-rated savings draft compares with its base, publishes with a rates note and opens new accounts, while the seeded forecast stays on revision 1', async ({ page }) => {
  // One publish carries the relabel and the rate change of what were three journeys; the draft is compared on the way.
  await openDraft(page, 'tiered-savings-v2');
  const label = page.getByLabel('Label', { exact: true });
  await label.fill('Tiered savings plus');
  await label.press('Tab');
  await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Rates/ }).click();
  const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');
  await expect(rate).toHaveValue('3.65');
  await rate.fill('4.65');
  await rate.press('Enter');
  // The draft compares with its base on the same inputs before it is published.
  await page.locator('[data-tour="studio:compare"]').click();
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
  await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
  await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('Draft');
  await page.goBack();
  await expect(rate).toHaveValue('4.65');
  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog', { name: /Publish revision 2 of Tiered savings/ });
  await expect(dialog.getByLabel('Note')).toHaveValue(/Rates: interest/);
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(heading(page)).toHaveText('Tiered savings plus');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'History' })).toContainText('Rates: interest');
  await page.locator('[data-tour="studio:nav:rates"]').click();
  await expect(page.locator('[data-tour="rate:interest:tier:2:rate"]')).toHaveText('4.65');

  await openRevisionAccount(page);
  await page.getByLabel('Account name').fill('Higher rate savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('20000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('link', { name: 'Tiered savings plus · revision 2' })).toBeVisible();

  await page.goto('#/accounts');
  await savingsForecastLink(page).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Tiered savings · revision 1', exact: true })).toBeVisible();
});

async function chooseYear(page: Page, year: number) {
  const select = page.getByLabel('Year', { exact: true });
  await select.selectOption(String(year));
}

// Its own journey (c): calendar revisions made by the bind journey would renumber the revisions this one publishes and checks.
test('a holiday, a new calendar and a new default made in a draft publish as calendar revisions with the Account Type, and the seeded account stays', async ({ page }) => {
  // One publish carries the calendar edits of what were three journeys.
  await openDraft(page, 'calendar-mortgage-v1', /Schedules/);
  const card = page.locator('[data-tour="calendar:bank_fixture"]');
  await expect(card).toContainText('Bound: revision 1');
  await card.locator('[data-tour="calendar:bank_fixture:edit"]').click();
  await card.getByLabel('Month').selectOption('2026-06');
  await card.locator('[data-tour="calendar:bank_fixture:day:2026-06-15"]').click();
  await expect(card).toContainText('edited in this draft');
  await expect(card).toContainText('publishes as revision 2');
  await card.getByLabel('Description of 2026-06-15').fill('Studio holiday');
  await card.getByLabel('Description of 2026-06-15').press('Enter');

  // The default flag is made in the calendar's edit panel; unticking it again is no change at all.
  const branch = page.locator('[data-tour="calendar:branch_fixture"]');
  await page.locator('[data-tour="calendar:branch_fixture:edit"]').click();
  const box = page.getByLabel('Default calendar branch_fixture');
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(branch).toContainText('edited in this draft (1 change)');
  await expect.poll(() => stored(page, '"is_default":true')).toBe(true);
  await box.uncheck();
  await expect(branch).not.toContainText('edited in this draft');
  await box.check();

  await page.getByLabel('New calendar name').fill('studio_us');
  await page.getByRole('button', { name: 'Create calendar' }).click();
  const created = page.locator('[data-tour="calendar:studio_us"]');
  await expect(created).toContainText('New calendar');
  await expect(created).toContainText('publishes as revision 1');

  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('A new revision of the calendar bank_fixture');
  await expect(dialog).toContainText('A new revision of the calendar studio_us');
  await expect(dialog.getByLabel('Note')).toHaveValue(/Calendars: bank_fixture/);
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(heading(page)).toHaveText('Calendar mortgage');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();

  // The Calendars page has the new revisions, and the new Account Type revision binds them.
  await page.goto('#/studio/calendars');
  await expect(page.getByRole('row').filter({ hasText: 'studio_us' })).toContainText('revision 1');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 2');
  await chooseYear(page, 2026);
  await expect(page.getByRole('table', { name: 'Holidays in 2026' })).toContainText('Studio holiday');
  await expect(page.getByRole('listitem').filter({ hasText: 'Calendar mortgage' })).toContainText('binds revision 2');
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: /^Branch fixture/ }).click();
  await expect(heading(page)).toHaveText('Branch fixture · revision 2');
  await expect(page.getByText('Default calendar: Yes')).toBeVisible();
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: /^Settlement fixture/ }).click();
  await expect(page.getByText('Default calendar: No')).toBeVisible();

  await page.goto('#/accounts');
  await page.getByRole('link', { name: 'Open Calendar Mortgage', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Bank fixture · revision 1' })).toBeVisible();
});

test('a draft leaves calendars to Schedules: its JSON shows them but they are chosen there', async ({ page }) => {
  await openDraft(page, 'calendar-mortgage-v1', /Schedules/);
  await expect(page.locator('[data-tour="calendar:bank_fixture"]')).toBeVisible();
  await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /^JSON/ }).click();
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await expect(config).toContainText('Calendars are chosen in Schedules');
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' });
  const configuration = JSON.parse(await text.inputValue());
  expect(configuration.calendars.length).toBeGreaterThan(0);
  configuration.calendars = [];
  await text.fill(JSON.stringify(configuration, null, 2));
  await expect(config.getByRole('alert')).toContainText('Choose calendars in Schedules, not here.');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
});

test('a revision reads as headed lists with their counts', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  await expect(page.getByRole('region', { name: 'Positions', exact: true })).toContainText('defined');
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('row')).not.toHaveCount(1);
  await page.locator('[data-tour="studio:nav:rules"]').click();
  await expect(page.getByRole('table', { name: 'Transaction types' }).getByRole('row')).not.toHaveCount(1);
  await expect(page.locator('[data-tour="rules"]')).toBeVisible();
  await page.locator('[data-tour="studio:nav:schedules"]').click();
  await expect(page.getByRole('table', { name: 'Schedule types' }).getByRole('row')).not.toHaveCount(1);
});
