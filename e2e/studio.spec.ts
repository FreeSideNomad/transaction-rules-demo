import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
// The seeded account on the tiered_savings lineage: Tiered Savings itself is on the monthly-interest product.
const savingsForecastLink = (page: Page) => page.getByRole('link', { name: 'Open Tiered savings · forecast', exact: true });
const openRevisionAccount = (page: Page) => page.locator('[data-tour="studio:open-account"]').click();
const stored = (page: Page, text: string) => page.evaluate(text => localStorage.getItem('studio.drafts.v1')?.includes(text) ?? false, text);

// Its own journey (c): the calendar publish journey works on Calendar mortgage, and the bind journey's API-made calendar revision would renumber what that one checks.
test('a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1', async ({ page }) => {
  // Folds the savings publish journeys with the Rates, Opening and Rules journeys, which now run on revision 2's edit draft.
  await test.step('relabel, re-rate and add a calendar to the draft, and compare it with its base', async () => {
    await openDraft(page, 'tiered-savings-v2');
    const label = page.getByLabel('Label', { exact: true });
    await label.fill('Tiered savings plus');
    await label.press('Tab');
    await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Rates/ }).click();
    const rate = page.locator('[data-tour="rate:interest:tier:2:rate"]');
    await expect(rate).toHaveValue('3.65');
    await rate.fill('4.65');
    await rate.press('Enter');
    // A calendar made in a draft of a type that binds none publishes with it as revision 1.
    await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Schedules/ }).click();
    await page.getByLabel('New calendar name').fill('studio_us');
    await page.getByRole('button', { name: 'Create calendar' }).click();
    const created = page.locator('[data-tour="calendar:studio_us"]');
    await expect(created).toContainText('New calendar');
    await expect(created).toContainText('publishes as revision 1');
    // The draft compares with its base on the same inputs before it is published.
    await page.locator('[data-tour="studio:compare"]').click();
    await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('25000');
    await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
    await page.locator('[data-tour="compare:run"]').click();
    await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
    await expect(page.locator('[data-tour="compare:side:right"]')).toContainText('Draft');
    await page.goBack();
    await expect(created).toBeVisible();
  });

  await test.step('publish revision 2 with its rates note and the calendar', async () => {
    await page.locator('[data-tour="studio:publish"]').click();
    const dialog = page.getByRole('dialog', { name: /Publish revision 2 of Tiered savings/ });
    await expect(dialog).toContainText('A new revision of the calendar studio_us');
    await expect(dialog.getByLabel('Note')).toHaveValue(/Rates: interest/);
    await dialog.locator('[data-tour="studio:publish-confirm"]').click();
    await expect(heading(page)).toHaveText('Tiered savings plus');
    await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'History' })).toContainText('Rates: interest');
    await page.locator('[data-tour="studio:nav:rates"]').click();
    await expect(page.locator('[data-tour="rate:interest:tier:2:rate"]')).toHaveText('4.65');
  });

  await test.step('revision 2 compares with revision 1 and opens a new account', async () => {
    await page.locator('[data-tour="studio:compare"]').selectOption({ label: 'revision 1' });
    await expect(heading(page)).toHaveText('Compare revisions');
    await page.locator('[data-tour="compare:form"]').getByLabel('Opening date').fill('2027-01-01');
    await page.locator('[data-tour="compare:form"]').getByLabel('Initial deposit').fill('20000');
    await page.locator('[data-tour="compare:through"]').fill('2027-01-31');
    await page.locator('[data-tour="compare:run"]').click();
    await expect(page.locator('[data-tour="compare:diff"]')).toContainText('4.65');
    const right = page.locator('[data-tour="compare:side:right"]');
    await expect(right).toContainText('Revision 2');
    await expect(right.getByRole('list', { name: 'Differences' }).getByText(/more than/).first()).toBeVisible();
    await page.goBack();
    await openRevisionAccount(page);
    await page.getByLabel('Account name').fill('Higher rate savings');
    await page.getByLabel('Opening date').fill('2027-01-01');
    await page.getByLabel('Initial deposit').fill('20000');
    await page.getByRole('button', { name: 'Review opening' }).click();
    await confirmOpening(page);
    await expect(page.getByRole('link', { name: 'Tiered savings plus · revision 2' })).toBeVisible();
    await page.goto('#/studio/calendars');
    // The shell's Calendars item is marked as the active section on the catalog (the page's own rows are component-tested).
    await expect(page.getByRole('link', { name: 'Calendars', exact: true })).toHaveAttribute('data-section-active', 'true');
    await expect(page.getByRole('row').filter({ hasText: 'studio_us' })).toContainText('revision 1');
    await page.goto('#/accounts');
    await savingsForecastLink(page).click();
    await page.reload();
    await expect(page.getByRole('link', { name: 'Tiered savings · revision 1', exact: true })).toBeVisible();
  });

  // Revision 2's edit draft: nothing below is published.
  await test.step('Rates: a half-typed tier survives a change of section and a reload; effective dates are added and removed', async () => {
    await page.goto('#/studio/account-types/tiered-savings-v2/rates');
    await expect(page).toHaveURL(/drafts\/[0-9a-f]+\/rates$/);
    const card = page.locator('[data-tour="rate:interest"]');
    await expect(card.getByRole('button', { name: 'Delete interest' })).toBeDisabled();
    const rate = page.locator('[data-tour="rate:interest:tier:1:rate"]');
    await rate.fill('abc');
    await rate.press('Enter');
    await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
    await page.locator('[data-tour="studio:nav:overview"]').click();
    await expect(page.locator('[data-tour="rate:interest"]')).toHaveCount(0);
    await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
    await expect(page.getByRole('region', { name: 'Draft actions' }).getByRole('button', { name: '1 problem' })).toBeVisible();
    await page.locator('[data-tour="studio:nav:rates"]').click();
    await expect(rate).toHaveValue('abc');
    await expect(rate).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => stored(page, 'typed_rates')).toBe(true);
    // The catalog counts the unfinished row too.
    await page.goto('#/studio/account-types');
    await expect(page.locator('.catalog-draft')).toContainText('1 problem');
    await page.goBack();
    await page.reload();
    await expect(rate).toHaveValue('abc');
    await expect(page.locator('[data-tour="studio:nav:rates"]')).toContainText('1 problem');
    // Once the row is sound again nothing is left to count.
    await rate.fill('2');
    await rate.press('Enter');
    await expect(page.locator('[data-tour="studio:nav:rates"]')).not.toContainText('problem');
    await expect.poll(() => stored(page, 'typed_rates')).toBe(false);
    // A new effective date is chosen once added; removing one asks first, and the last one stays.
    await expect(card.getByRole('button', { name: 'Remove effective date' })).toBeDisabled();
    await card.getByRole('button', { name: 'Add effective date' }).click();
    await card.getByLabel('Effective from').fill('2027-01-01');
    await card.getByLabel('Effective from').press('Enter');
    await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toHaveAttribute('aria-selected', 'true');
    page.once('dialog', dialog => void dialog.dismiss());
    await card.getByRole('button', { name: 'Remove effective date' }).click();
    await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toBeVisible();
    page.once('dialog', dialog => void dialog.accept());
    await card.getByRole('button', { name: 'Remove effective date' }).click();
    await expect(card.getByRole('tab', { name: 'From 2027-01-01' })).toHaveCount(0);
  });

  await test.step('Opening: the form preview follows group and field edits, and says what to fix when the engine cannot describe the form', async () => {
    await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Opening/ }).click();
    await expect(page).toHaveURL(/drafts\/.+\/opening/);
    const preview = page.getByRole('region', { name: 'Opening form preview' });
    const fields = page.getByRole('table', { name: 'Fields' });
    // The first group gathers the fields the form listed by default; the second is empty.
    await page.getByRole('button', { name: 'Add group' }).click();
    await page.getByRole('button', { name: 'Add group' }).click();
    const groups = page.getByRole('table', { name: 'Groups' });
    await groups.getByLabel(/^Title/).last().fill('Extras');
    await groups.getByLabel(/^Title/).last().press('Enter');
    await fields.getByRole('row', { name: /Bonus margin/ }).getByLabel(/^Group/).selectOption({ label: 'Extras' });
    await expect(preview.getByRole('group', { name: 'Extras' })).toContainText('Bonus margin');
    // A field no value uses is a problem the engine reports.
    await page.getByRole('button', { name: 'Add field' }).click();
    const last = fields.getByRole('row').last();
    await last.getByLabel(/^Label/).fill('Referral code');
    await last.getByLabel(/^Label/).press('Enter');
    await last.getByLabel(/^Type/).selectOption('decimal');
    await expect(preview.getByText('Fix the problems listed to see the form.')).toBeVisible();
    await preview.getByRole('button', { name: 'Show the problems' }).click();
    await expect(page.getByText(/No value of the opening uses the field/)).toBeVisible();
    // So the new field replaces the bonus margin as the margin's source, and the real form shows it.
    await fields.getByRole('row', { name: /Bonus margin/ }).getByRole('button', { name: /More for row/ }).click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    const margin = page.getByRole('table', { name: 'Where values come from' }).getByRole('row', { name: /margin/i });
    await margin.getByLabel('Comes from').selectOption('field');
    await margin.getByLabel('Field for margin').selectOption({ label: 'Referral code' });
    await expect(preview.getByLabel('Referral code')).toBeVisible();
  });

  // Last, because it narrows the viewport.
  await test.step('Rules: the interest amount is edited as text, checked by the engine, and the insert menu adds a name at the caret, also on a narrow screen', async () => {
    await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /Transactions & rules/ }).click();
    await expect(page).toHaveURL(/drafts\/.+\/rules/);
    await page.locator('[data-tour="rule:interest"]').click();
    const panel = page.getByRole('complementary', { name: /interest/i });
    const amount = panel.locator('[data-tour="rule:interest:amount"]');
    await amount.getByRole('button', { name: 'Show as text' }).click();
    const box = amount.getByRole('textbox');
    // Enter commits without leaving the page, and so does leaving the box.
    const url = page.url();
    const drafts = () => page.evaluate(() => localStorage['studio.drafts.v1'] as string);
    await box.fill('account.balance * 3');
    await box.press('Enter');
    await expect(page).toHaveURL(url);
    await expect.poll(drafts).toContain('account.balance * 3');
    await expect(page).toHaveURL(url);
    await box.fill('account.balance * 4');
    await page.getByRole('heading', { name: 'Rule interest' }).click();
    await expect.poll(drafts).toContain('account.balance * 4');
    await expect(amount.getByRole('status')).toHaveText(/^Valid/);
    // The engine checks the amount, and the chips name what it reads.
    await box.fill('round(account.balance * 0.01 / 365, 10)');
    await box.press('Enter');
    await expect(amount.getByRole('status')).toHaveText(/^Valid/);
    await amount.getByRole('button', { name: 'Show as chips' }).click();
    await expect(amount).toContainText('Balance');
    await amount.getByRole('button', { name: 'Show as text' }).click();
    await box.fill('account.nothing * 2');
    await box.press('Enter');
    await expect(amount.getByRole('status')).toHaveText(/^(?!Valid).+/);
    // The insert menu adds a name, at the caret of an existing expression.
    await box.fill('');
    await amount.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: 'account.balance' }).click();
    await expect(box).toHaveValue('account.balance');
    await box.fill('account.balance 2');
    await box.press('ArrowLeft');
    await box.press('ArrowLeft');
    await amount.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: '*', exact: true }).click();
    await expect(box).toHaveValue('account.balance * 2');
    // On a narrow screen the rule card opens a sheet, and the menu opens above it: a real click fails if something covers the entry.
    await page.setViewportSize({ width: 800, height: 900 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.locator('[data-tour="rule:interest"]').click();
    const sheet = page.getByRole('dialog').locator('[data-tour="rule:interest:amount"]');
    await sheet.getByRole('button', { name: 'Show as text' }).click();
    await sheet.getByRole('textbox').fill('');
    await sheet.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: 'account.balance' }).click();
    await expect(sheet.getByRole('textbox')).toHaveValue('account.balance');
  });
});

async function chooseYear(page: Page, year: number) {
  const select = page.getByLabel('Year', { exact: true });
  await select.selectOption(String(year));
}

// Its own journey (c): it publishes Calendar mortgage, which the savings journey does not touch, and the bind journey's API-made calendar revision would renumber what this one checks.
test('a holiday and a new default made in a draft publish as calendar revisions with the Account Type, and the seeded account stays', async ({ page }) => {
  // One publish carries the calendar edits of what were two journeys (the new calendar now publishes with the savings journey).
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

  await page.locator('[data-tour="studio:publish"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('A new revision of the calendar bank_fixture');
  await expect(dialog.getByLabel('Note')).toHaveValue(/Calendars: bank_fixture/);
  await dialog.locator('[data-tour="studio:publish-confirm"]').click();
  await expect(heading(page)).toHaveText('Calendar mortgage');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();

  // The Calendars page has the new revisions, and the new Account Type revision binds them.
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(heading(page)).toHaveText('Bank fixture · revision 2');
  // ... and on a calendar revision.
  await expect(page.getByRole('link', { name: 'Calendars', exact: true })).toHaveAttribute('data-section-active', 'true');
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
