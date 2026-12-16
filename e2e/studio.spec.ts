import type { Page } from '@playwright/test';
import { confirmOpening, expect, panel, resetWorkspace, savingsLink, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a relabelled savings revision opens new accounts while the seeded one stays on revision 1', async ({ page }) => {
  await page.goto('#/studio/account-types');
  // The accounts list, which has two Tiered savings accounts, stays up for a moment after the
  // hash change; wait for the Account Types page before choosing one.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account types');
  await page.getByRole('link', { name: 'Tiered savings' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 1');
  await page.getByRole('link', { name: 'Edit as new revision' }).click();
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const presentation = page.getByLabel('Presentation document JSON');
  await expect(presentation).not.toHaveValue('');
  const document = JSON.parse(await presentation.inputValue());
  document.account_type.label = 'Tiered savings plus';
  await presentation.fill(JSON.stringify(document, null, 2));
  await page.getByLabel('Note').fill('Relabelled');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings plus · revision 2');

  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account name').fill('Second savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByText('Tiered savings plus · revision 2')).toBeVisible();

  await page.goto('#/accounts');
  await savingsLink(page).click();
  await page.reload();
  await expect(page.getByText('Tiered savings · revision 1', { exact: true })).toBeVisible();
});

test('publishing from a stale base explains the conflict', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const field = page.getByLabel('Account Type configuration JSON');
  await expect(field).not.toHaveValue('');
  const configuration = JSON.parse(await field.inputValue());
  // Another tab publishes first.
  const other = await page.evaluate(body => window.__postApi!('account-type-revisions', body),
    { configuration, base_revision: 'fixed-mortgage-v1' });
  expect(other.status).toBe(201);
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('alert')).toContainText('Another revision of this Account Type was published first.');
  await expect(page.getByRole('link', { name: 'Open the latest revision' })).toBeVisible();
});

test('a rate change publishes a new savings revision with a rates note', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2');
  await page.getByRole('link', { name: 'Edit rates' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rates · Tiered savings revision 1');
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
  const rate = page.getByLabel('Rate (%) tier 2, 2026-01-01, interest');
  await expect(rate).toHaveValue('3.65');
  await rate.fill('4');
  await expect(page.getByLabel('Note')).toHaveValue('Rates: interest');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 2');
  await expect(page.getByRole('definition').filter({ hasText: 'Rates: interest' })).toBeVisible();
  await expect(page.getByText('2026-01-01: 10000–1000000 at 4%')).toBeVisible();
  // A bad bound blocks publishing.
  await page.getByRole('link', { name: 'Edit rates' }).click();
  // A new tier has three empty fields but is listed once.
  await page.getByRole('button', { name: 'Add tier' }).first().click();
  await expect(page.locator('.notice.error li').filter({ hasText: 'tier 3' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove tier 3' }).first().click();
  await expect(page.locator('.notice.error')).toHaveCount(0);
  await page.getByLabel('Rate (%) tier 1, 2026-01-01, interest').fill('x');
  await expect(page.getByRole('alert')).toContainText('Enter a number.');
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
});

async function chooseYear(page: Page, year: number) {
  const select = page.getByLabel('Year', { exact: true });
  const label = (await select.locator('option', { hasText: new RegExp('^' + year) }).textContent())!;
  await select.selectOption({ label });
}

test('a new calendar revision reaches a new Account Type revision and leaves the seeded account alone', async ({ page }) => {
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 1');
  // Holidays are grouped by year; pick 2026, go to June and mark the 15th.
  await chooseYear(page, 2026);
  const next = page.getByRole('button', { name: /next month/i });
  for (let i = 0; i < 5; i++) await next.click();
  await page.getByRole('button', { name: /June 15th, 2026/ }).click();
  await page.getByLabel('Description for 2026-06-15').fill('Studio holiday');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 2');

  await page.getByRole('link', { name: 'Use in a new Account Type revision' }).first().click();
  await expect(page).toHaveURL(/\/edit\?bind=[0-9a-f]{32}$/);
  const bound = new URL(page.url().replace('#', '')).searchParams.get('bind')!;
  const select = page.getByLabel('Calendar Bank fixture');
  // ?bind= preselects that revision.
  await expect(select).toHaveValue(bound);
  await expect(select.locator('option:checked')).toHaveText('revision 2');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar mortgage · revision 2');
  await expect(page.getByRole('link', { name: 'Bank fixture · revision 2' })).toBeVisible();

  await page.goto('#/accounts');
  await page.getByRole('link', { name: 'Open Calendar Mortgage', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Bank fixture · revision 1' })).toBeVisible();
});

test('a new calendar is filled with holidays through 2066', async ({ page }) => {
  await page.goto('#/studio/calendars');
  await page.getByLabel('Calendar name').fill('studio_us');
  await page.getByLabel('Holiday set').selectOption({ label: 'United States — Federal Reserve' });
  await page.getByRole('button', { name: 'Create calendar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Studio us · revision 1');
  await chooseYear(page, 2066);
  await expect(page.getByRole('table')).toContainText('2066-12-25');
  await expect(page.locator('.facts')).toContainText('2025–');
});

test('a seeded calendar has holidays through 2066', async ({ page }) => {
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(page.getByLabel('Year', { exact: true }).locator('option', { hasText: /^2066/ })).toHaveCount(1);
});

test('a rate revision is compared on the same inputs and opens a new account while the old one keeps its bindings', async ({ page }) => {
  // Publish revision 2 with a higher top tier.
  await page.goto('#/studio/account-types/tiered-savings-v2/rates');
  await page.getByLabel('Rate (%) tier 2, 2026-01-01, interest').fill('4.65');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 2');

  await page.getByRole('link', { name: 'Compare with previous' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Compare revisions');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('20000');
  await page.getByLabel('Run through').fill('2027-01-31');
  await page.getByRole('button', { name: 'Run comparison' }).click();
  const outcome = page.getByRole('table', { name: 'Outcome' });
  await expect(outcome.getByRole('row', { name: /Interest earned/ })).toContainText('+');
  await expect(page.getByRole('table', { name: 'Configuration changes' })).toContainText('/configuration/rates/0/tiers/2026-01-01/1/rate');

  await page.getByRole('link', { name: 'Open account on revision 2' }).click();
  await page.getByLabel('Account name').fill('Higher rate savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('20000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('link', { name: 'Tiered savings · revision 2' })).toBeVisible();

  await page.goto('#/accounts');
  await page.getByRole('link', { name: 'Open Tiered Savings', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Tiered savings · revision 1' })).toBeVisible();
});

test('a comparison with an unknown revision says it is unavailable', async ({ page }) => {
  await page.goto('#/studio/compare?left=tiered-savings-v2&right=nope');
  await expect(page.getByText('That revision is unavailable.')).toBeVisible();
});

test('the Account Type editor leaves calendars to the selects', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await expect(page.getByLabel('Calendar Bank fixture')).toBeVisible();
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const text = await page.getByLabel('Account Type configuration JSON').inputValue();
  expect(text).not.toContain('"calendars"');
  expect(text).toContain('"name"');
  await expect(page.getByText('Calendars are chosen above; edit holidays on the Calendars page.')).toBeVisible();
});

test('a bound calendar is ticked on the schedule that uses it', async ({ page }) => {
  await page.goto('#/studio/account-types/calendar-mortgage-v1/edit');
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Schedules' }).click();
  const box = page.getByRole('checkbox', { name: 'Calendar settlement_fixture for interest' });
  await expect(page.getByRole('checkbox', { name: 'Calendar bank_fixture for interest' })).not.toBeChecked();
  await expect(box.first()).toBeChecked();
  await expect(page.getByText('Calendars are chosen with the calendar selects.')).toHaveCount(0);
  await box.first().uncheck();
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(page.getByLabel('Account Type configuration JSON')).not.toContainText('calendar_names');
});

test('the readable configuration uses headed lists with counts', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  const config = panel(page, 'Engine configuration');
  await expect(config.getByRole('heading', { name: /^Positions \(\d+\)$/, level: 3 })).toBeVisible();
  await expect(config.getByRole('heading', { name: /^Transaction types \(\d+\)$/, level: 3 })).toBeVisible();
  await expect(config.getByRole('heading', { name: /^Schedules \(\d+\)$/, level: 3 })).toBeVisible();
  await expect(config.locator('.term-row dt').first()).not.toContainText('(');
});
