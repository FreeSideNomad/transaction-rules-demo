import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
// The seeded account on the tiered_savings lineage: Tiered Savings itself is on the monthly-interest product.
const savingsForecastLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered savings · forecast', exact: true });
const openRevisionAccount = (page: Page) => page.locator('[data-tour="studio:open-account"]').click();

test('a relabelled savings revision opens new accounts while the seeded forecast stays on revision 1', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2');
  const label = page.getByLabel('Label', { exact: true });
  await label.fill('Tiered savings plus');
  await label.press('Tab');
  await publishDraft(page, 'Relabelled');
  await expect(heading(page)).toHaveText('Tiered savings plus');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();

  await openRevisionAccount(page);
  await page.getByLabel('Account name').fill('Second savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByText('Tiered savings plus · revision 2')).toBeVisible();

  await page.goto('#/accounts');
  await savingsForecastLink(page).click();
  await page.reload();
  await expect(page.getByText('Tiered savings · revision 1', { exact: true })).toBeVisible();
});

test('a rate change publishes a new savings revision with a rates note', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2', /Rates/);
  const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');
  await expect(rate).toHaveValue('3.65');
  await rate.fill('4');
  await rate.press('Enter');
  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog', { name: /Publish revision 2 of Tiered savings/ });
  await expect(dialog.getByLabel('Note')).toHaveValue(/Rates: interest/);
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(heading(page)).toHaveText('Tiered savings');
  await expect(page.getByRole('complementary', { name: 'History' })).toContainText('Rates: interest');
  await page.locator('[data-tour="studio:nav:rates"]').click();
  await expect(page.locator('[data-tour="rate:interest:tier:2:rate"]')).toHaveText('4');
});

test('a rate that is not a number waits in its cell and holds Publish back', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2', /Rates/);
  const rate = page.locator('[data-tour="rate:interest:tier:1:rate"]');
  await rate.fill('x');
  await rate.press('Enter');
  await expect(rate).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('[data-tour="rate:interest"]').getByRole('alert')).toContainText('Enter a number.');
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  // A new, empty tier is listed once, not once per empty field.
  await rate.fill('1.5');
  await rate.press('Enter');
  await page.locator('[data-tour="rate:interest"]').getByRole('button', { name: 'Add tier' }).click();
  await expect(page.locator('[data-tour="rate:interest"]').getByRole('alert').filter({ hasText: 'tier 3' })).toHaveCount(1);
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
});

async function chooseYear(page: Page, year: number) {
  const select = page.getByLabel('Year', { exact: true });
  await select.selectOption(String(year));
}

test('a holiday edited in a draft reaches a new calendar revision and a new Account Type revision, and the seeded account stays', async ({ page }) => {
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

  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('A new revision of the calendar bank_fixture');
  await expect(dialog.getByLabel('Note')).toHaveValue(/Calendars: bank_fixture/);
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(heading(page)).toHaveText('Calendar mortgage');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();

  // The Calendars page now has revision 2 with the new holiday, and the new Account Type revision binds it.
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 2');
  await chooseYear(page, 2026);
  await expect(page.getByRole('table', { name: 'Holidays in 2026' })).toContainText('Studio holiday');
  await expect(page.getByRole('listitem').filter({ hasText: 'Calendar mortgage' })).toContainText('binds revision 2');

  await page.goto('#/accounts');
  await page.getByRole('link', { name: 'Open Calendar Mortgage', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Bank fixture · revision 1' })).toBeVisible();
});

test('a calendar made in a draft is published with it as revision 1', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2', /Schedules/);
  await page.getByLabel('New calendar name').fill('studio_us');
  await page.getByRole('button', { name: 'Create calendar' }).click();
  const card = page.locator('[data-tour="calendar:studio_us"]');
  await expect(card).toContainText('New calendar');
  await expect(card).toContainText('publishes as revision 1');
  await page.locator('[data-tour="studio:publish"]').click();
  await expect(page.getByRole('dialog')).toContainText('A new revision of the calendar studio_us');
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await expect(heading(page)).toHaveText('Tiered savings');
  await page.goto('#/studio/calendars');
  await expect(page.getByRole('row').filter({ hasText: 'studio_us' })).toContainText('revision 1');
});

test('a seeded calendar has holidays through 2066', async ({ page }) => {
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(page.getByLabel('Year', { exact: true }).locator('option', { hasText: /^2066/ })).toHaveCount(1);
});

test('a rate revision is compared on the same inputs and opens a new account while the old one keeps its bindings', async ({ page }) => {
  // Publish revision 2 with a higher top tier.
  await openDraft(page, 'tiered-savings-v2', /Rates/);
  const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');
  await rate.fill('4.65');
  await rate.press('Enter');
  await publishDraft(page);
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();

  await page.locator('[data-tour="studio:compare"]').selectOption({ label: 'revision 1' });
  await expect(heading(page)).toHaveText('Compare revisions');
  await page.locator('[data-tour="compare:form"]').getByLabel('Opening date').fill('2027-01-01');
  await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('20000');
  await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
  await page.locator('[data-tour="compare:run"]').click();
  await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
  await expect(page.locator('[data-tour="compare:side:right"]').getByRole('list', { name: 'Differences' }).getByText(/more than/).first()).toBeVisible();

  await page.goBack();
  await openRevisionAccount(page);
  await page.getByLabel('Account name').fill('Higher rate savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('20000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('link', { name: 'Tiered savings · revision 2' })).toBeVisible();

  await page.goto('#/accounts');
  await savingsForecastLink(page).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Tiered savings · revision 1' })).toBeVisible();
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

test('a bound calendar is ticked on the schedule that uses it', async ({ page }) => {
  await openDraft(page, 'calendar-mortgage-v1', /Schedules/);
  const box = page.getByRole('checkbox', { name: 'Calendar settlement_fixture for interest' });
  await expect(page.getByRole('checkbox', { name: 'Calendar bank_fixture for interest' })).not.toBeChecked();
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(box).not.toBeChecked();
  await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /^JSON/ }).click();
  await expect(page.getByRole('region', { name: 'Configuration JSON' }).locator('pre')).not.toContainText('calendar_names');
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
