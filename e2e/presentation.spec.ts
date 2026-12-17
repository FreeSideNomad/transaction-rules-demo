import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { confirmOpening, actionDialog, expect, panel, publishDraft, resetWorkspace, runInDialog, savingsLink, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const reserve = {
  name: 'field_and_equipment_reserve',
  positions: ['cash_on_hand'],
  properties: ['operating_allowance'],
  dates: ['review_date'],
  rates: [],
  transaction_types: [{ name: 'receive_grant', rules: [['Credit', 'cash_on_hand']], maximum_precision: false }],
  schedule_types: [],
  scheduled_transactions: [],
  triggered_transactions: [],
  instalment: null,
};

const bundled = (name: string) => JSON.parse(readFileSync('engine/fixtures/' + name, 'utf8')) as Record<string, unknown>;

const headerButtons = (page: Page) => page.locator('header.page-title').getByRole('button');
const history = (page: Page) => panel(page, 'Posting history');

async function openSavings(page: Page) {
  await savingsLink(page).click();
  await expect(page.getByRole('heading', { name: 'Tiered Savings', level: 1 })).toBeVisible();
}

/** The text of every cell of the rows that are not accruals. */
async function ordinaryRows(table: Locator) {
  const rows = await table.getByRole('row').allInnerTexts();
  return rows.slice(1).filter(row => !row.includes('Daily interest'));
}

// The journey through the account opening form and the live mortgage screens.
test('mortgages open from their forms in forecast and live mode with their schedules, catalog openings prefill their defaults, and a live mortgage forecasts and re-solves at the keyboard without changing', async ({ page }) => {
  // Forecast first: the list search below must find this account alone.
  await page.goto('#/accounts/new/fixed-mortgage-v1');
  await page.getByLabel('Account mode').selectOption('forecast');
  await page.getByLabel('Account name').fill('Presented mortgage');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByLabel('Term').fill('25');
  await page.getByRole('button', { name: 'Review opening' }).click();
  const opening = panel(page, 'Opening preview');
  await expect(opening.locator('dl div').filter({ hasText: 'Maturity date' }).locator('dd')).toHaveText('2052-03-15');
  // The solve replaces the recipe's placeholder payment, so the review shows the solved schedule instead.
  await expect(opening.locator('dl div').filter({ hasText: 'Regular payment' })).toHaveCount(0);
  await expect(opening.locator('dl div').filter({ hasText: 'First instalment' }).locator('dd')).toHaveText(/^USD\s[1-9][\d,]*\.\d\d$/);
  await expect(opening.locator('dl div').filter({ hasText: 'Instalments' }).locator('dd').last()).toHaveText('300, from 2027-04-15 to 2052-03-15');
  await expect(opening.getByRole('cell', { name: '2027-04-15' })).toBeVisible();
  await expect(opening.locator('.metrics section').filter({ hasText: 'Accrued interest' }).locator('strong')).toHaveText('USD 0.00');
  await confirmOpening(page);

  await expect(page.getByRole('heading', { name: 'Presented mortgage', level: 1 })).toBeVisible();
  await expect(page.getByText('Fixed-rate mortgage · USD · Forecast')).toBeVisible();
  const metrics = page.locator('.metrics').first();
  await expect(metrics.getByText('Outstanding principal')).toBeVisible();
  await expect(metrics.getByText('Interest charged')).toBeVisible();
  // Accrued interest is not featured on the overview.
  await expect(metrics.getByText('Accrued interest')).toHaveCount(0);
  await expect(headerButtons(page)).toHaveText(['Run forecast', 'Re-solve instalments']);
  const schedule = panel(page, 'Instalment schedule');
  await expect(schedule.getByRole('columnheader')).toHaveText(['Due date', 'Status', 'Current']);
  await expect(schedule.getByRole('cell', { name: '2027-04-15' })).toBeVisible();

  await page.getByRole('link', { name: 'All accounts' }).last().click();
  const row = page.getByRole('row').filter({ hasText: 'Presented mortgage' });
  await expect(row).toContainText('Fixed-rate mortgage');
  // A forecast account lists its first instalment: its principal stays at the opening value.
  await expect(row).toContainText('Monthly payment');
  await expect(row).toContainText('USD 1,798.70');
  const total = (await page.getByText(/^\d+ of \d+ accounts$/).innerText()).split(' of ')[1];
  await page.getByLabel('Search accounts').fill('presented');
  await expect(page.getByText(`1 of ${total}`)).toBeVisible();
  await page.getByLabel('Account mode').selectOption('Live');
  await expect(page.getByText(`0 of ${total}`)).toBeVisible();

  await page.goto('#/accounts/new/fixed-mortgage-v1');
  await expect(page.getByLabel('Account mode')).toHaveValue('live');
  await page.getByLabel('Account name').fill('Presented live mortgage');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByLabel('Term').fill('25');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await expect(opening.locator('dl div').filter({ hasText: 'Regular payment' })).toHaveCount(0);
  await expect(opening.locator('dl div').filter({ hasText: 'First instalment' }).locator('dd')).toHaveText(/^USD\s[1-9][\d,]*\.\d\d$/);
  await expect(opening.getByRole('cell', { name: '2027-04-15' })).toBeVisible();
  await confirmOpening(page);

  await expect(page.getByRole('heading', { name: 'Presented live mortgage', level: 1 })).toBeVisible();
  await expect(page.getByText('Fixed-rate mortgage · USD · Business date 2027-03-15')).toBeVisible();
  await expect(headerButtons(page)).toHaveText(['Run day ends', 'Run forecast', 'Re-solve instalments']);
  // The solved schedule's values are the engine's (live_instalments.rs::a_live_mortgage_opened_from_its_form_lists_its_solved_schedule_from_the_next_month);
  // a live mortgage's Schedule section has to render it, posted history and next slot together as the seeded one does.
  await page.getByRole('link', { name: 'Schedule', exact: true }).click();
  await expect(panel(page, 'Instalment schedule').getByRole('cell', { name: '2027-04-15' })).toBeVisible();
  await page.goto('#/accounts/detail/fixed-mortgage/schedule');
  const posted = panel(page, 'Instalment schedule');
  await expect(posted.getByRole('row').nth(1)).toContainText('Posted');
  const nextSlot = posted.getByRole('row').filter({ hasText: '2027-01-15' });
  await expect(nextSlot).toHaveCount(1);
  await expect(nextSlot).not.toContainText('Posted');

  // A forecast on a live account compares today with the projection and changes nothing.
  await page.goto('#/accounts/detail/fixed-mortgage');
  await expect(page.getByText(/Business date 2026-12-31/)).toBeVisible();
  const before = await page.locator('.metrics').first().textContent();
  await page.getByRole('button', { name: 'Run forecast' }).click();
  const forecast = actionDialog(page, 'Run forecast');
  await expect(forecast).toContainText('Projects from business date 2026-12-31');
  await forecast.getByLabel('Forecast through').fill('2027-06-30');
  await forecast.getByRole('button', { name: 'Forecast', exact: true }).click();
  await expect(forecast.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(forecast.getByRole('heading', { name: 'On 2027-06-30' })).toBeVisible();
  await forecast.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.metrics').first()).toHaveText(before ?? '');

  // `selectOption` fires `input` and `change` together; a keystroke fires them apart, with a render between.
  await page.getByRole('button', { name: 'Re-solve instalments' }).click();
  const solve = actionDialog(page, 'Re-solve instalments');
  await solve.getByRole('button', { name: 'Fix an instalment' }).click();
  await solve.getByRole('button', { name: 'Preview', exact: true }).click();
  const solvePreview = solve.getByRole('heading', { name: 'Preview' });
  await expect(solvePreview).toBeVisible();
  const instalment = solve.getByLabel('Instalment 1');
  await instalment.focus();
  // One keystroke: after a first one had dropped the preview, later ones would stick anyway.
  await page.keyboard.press('2');
  await expect(instalment).toHaveValue('2027-02-15');
  await expect(solvePreview).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(solve).toHaveCount(0);

  // The figures these forms produce are the engine's (fixed_positions.rs and catalog/opening.rs); this checks the browser shows the defaults and pages the schedule.
  await page.goto('#/accounts/new/revolving-credit-facility-v1');
  await expect(page.getByLabel('Negotiated drawn rate')).toHaveValue('3.65');
  await expect(page.getByLabel('Utilisation fee')).toHaveValue('0.365');

  await page.goto('#/accounts/new/balloon-mortgage-v1');
  await page.getByLabel('Account mode').selectOption('forecast');
  await page.getByLabel('Account name').fill('Opened balloon');
  await page.getByLabel('Opening date').fill('2025-01-31');
  await page.getByLabel('Loan amount').fill('500000');
  await page.getByLabel('Maturity date').fill('2030-06-30');
  await expect(page.getByLabel('Balloon payment')).toHaveValue('150000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('heading', { name: 'Opened balloon', level: 1 })).toBeVisible();
  // 65 instalments, 20 to a page.
  await expect(panel(page, 'Instalment schedule').getByText('Page 1 of 4')).toBeVisible();

  // A 15-digit amount in the opening preview facts reflows instead of overflowing on a phone.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('#/accounts/new/fixed-mortgage-v1');
  await page.getByLabel('Account name').fill('Wide amounts');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByLabel('Term').fill('25');
  await page.getByRole('button', { name: 'Review opening' }).click();
  const facts = page.locator('.posting-facts');
  await expect(facts.first()).toBeVisible();
  const amounts = page.locator('.posting-facts dd .money');
  const count = await amounts.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    await amounts.nth(i).evaluate((el) => { el.textContent = 'USD -999,999,999,999,999.00'; });
    const box = await amounts.nth(i).evaluate((el) => {
      const dd = el.closest('dd')!;
      const cell = dd.getBoundingClientRect();
      const grid = dd.closest('.posting-facts')!.getBoundingClientRect();
      return { scroll: dd.scrollWidth, client: dd.clientWidth, right: cell.right, gridRight: grid.right, moneyRight: el.getBoundingClientRect().right };
    });
    expect(box.scroll).toBeLessThanOrEqual(box.client);
    expect(box.right).toBeLessThanOrEqual(box.gridRight + 0.5);
    expect(box.moneyRight).toBeLessThanOrEqual(box.right + 0.5);
  }
});

test('savings shows its actions, ledger columns and filters without changing the totals', async ({ page }) => {
  await expect(page.getByRole('row').filter({ has: savingsLink(page) })).toContainText('Balance');
  await openSavings(page);
  await expect(headerButtons(page)).toHaveText(['Deposit', 'Withdraw', 'Run day ends']);
  const ledger = history(page);
  await expect(ledger.getByRole('columnheader')).toHaveText(
    ['Value date', 'Action date', 'Posting', 'Origin', 'Amount (USD)', 'Running Balance']);
  const interest = ledger.getByRole('cell', { name: 'Daily interest' });
  await expect(ledger.getByRole('cell', { name: 'Deposit', exact: true }).first()).toBeVisible();
  await expect(interest).toHaveCount(0);

  const metrics = page.locator('.metrics').first();
  const totals = await metrics.innerText();
  const rows = await ordinaryRows(ledger);
  await ledger.getByLabel('Show accruals').check();
  await expect(interest.first()).toBeVisible();
  // A year of accruals spreads over many pages, so the first page no longer holds every ordinary row.
  await ledger.getByLabel('External').uncheck();
  await expect(ledger.getByRole('cell', { name: 'Deposit', exact: true })).toHaveCount(0);
  await expect(metrics).toHaveText(totals, { useInnerText: true });
  await ledger.getByLabel('External').check();
  await ledger.getByLabel('Show accruals').uncheck();
  expect(await ordinaryRows(ledger)).toEqual(rows);
  for (const origin of ['External', 'Engine', 'Adjustment']) await ledger.getByLabel(origin).uncheck();
  await expect(ledger.getByText('No postings match the filters.')).toBeVisible();

  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await expect(panel(page, 'Account terms').locator('.panel-head').getByRole('button'))
    .toHaveText(['Change margin', 'Account override']);
});

test('tracing a position shows the accruals that move it', async ({ page }) => {
  await openSavings(page);
  const ledger = history(page);
  const interest = ledger.getByRole('cell', { name: 'Daily interest' });
  await expect(ledger.getByLabel('Show accruals')).not.toBeChecked();
  await expect(interest).toHaveCount(0);

  const trace = async (position: string) => {
    await ledger.getByRole('button', { name: /^Trace positions/ }).click();
    await page.getByRole('menuitemcheckbox', { name: position }).click();
    await page.keyboard.press('Escape');
  };
  await trace('Interest earned');
  await expect(ledger.getByRole('columnheader', { name: 'Running Interest earned' })).toBeVisible();
  await expect(interest.first()).toBeVisible();
  // Only the rows the trace needs: the toggle still says off.
  await expect(ledger.getByLabel('Show accruals')).not.toBeChecked();
  // The origin filter still decides about them.
  await ledger.getByLabel('Engine').uncheck();
  await expect(interest).toHaveCount(0);
  await ledger.getByLabel('Engine').check();

  await trace('Interest earned');
  await expect(interest).toHaveCount(0);
});

test('savings posts a deposit that survives a reload, sends a margin percentage as a fraction, a changed as-of date drops the preview, and an override type chosen at the keyboard drops it too', async ({ page }) => {
  await openSavings(page);
  await runInDialog(page, 'Deposit', 'Post', async dialog => {
    await expect(dialog.getByLabel('Transaction type')).toHaveCount(0);
    await expect(dialog.getByLabel('Value date')).toHaveValue('2026-12-31');
    await dialog.getByLabel('Amount', { exact: true }).fill('1234.56');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = dialog.getByRole('heading', { name: 'Preview' });
    await expect(dialog.getByRole('cell', { name: 'Deposit', exact: true })).toBeVisible();
    // A preview belongs to the inputs that made it.
    await dialog.getByLabel('Amount', { exact: true }).fill('1234.57');
    await expect(preview).toHaveCount(0);
    await expect(dialog.getByRole('table')).toHaveCount(0);
    await dialog.getByLabel('Amount', { exact: true }).fill('1234.56');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(preview).toBeVisible();
  });

  const posted = history(page).getByRole('cell', { name: 'USD 1,234.56' });
  await expect(posted).toBeVisible();
  await page.reload();
  await expect(posted).toBeVisible();

  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await page.getByRole('button', { name: 'Change margin' }).click();
  const editor = actionDialog(page, 'Change margin');
  await expect(editor.getByLabel('Property')).toHaveCount(0);
  await expect(editor.getByLabel('New margin')).toHaveAccessibleDescription('%');
  await editor.getByLabel('New margin').fill('1_25');
  await editor.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(editor.getByRole('alert')).toContainText('New margin must be a number');

  await editor.getByLabel('New margin').fill('1.25');
  await editor.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = editor.getByRole('heading', { name: 'Preview' });
  await expect(preview).toBeVisible();
  // The dialog is modal, so the as-of date changes behind it: the next one starts from the new date, with no preview.
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  const asOf = page.getByLabel('As-of date');
  await asOf.fill('2026-12-30');
  await page.getByRole('button', { name: 'Change margin' }).click();
  await expect(editor.getByLabel('Effective from')).toHaveValue('2026-12-30');
  await expect(preview).toHaveCount(0);
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await asOf.fill('2026-12-31');
  await runInDialog(page, 'Change margin', 'Apply', async () => {
    await editor.getByLabel('New margin').fill('1.25');
    await expect(editor.getByLabel('Effective from')).toHaveValue('2026-12-31');
    await editor.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(preview).toBeVisible();
  });
  // Shown by the property's unit, as the opening preview does: a rate as a percentage, in its history too.
  const margin = panel(page, 'Account terms').locator('details').filter({ hasText: 'Bonus margin' });
  await expect(margin.locator('summary .term-value')).toContainText('1.25%');
  await margin.locator('summary').click();
  await expect(margin.locator('.term-row')).toHaveText([/2026-01-02.*0%/, /2026-12-31.*1\.25%/]);

  // `selectOption` fires `input` and `change` together; a keystroke fires them apart, with a render between.
  await page.getByRole('button', { name: 'Account override', exact: true }).click();
  const override = actionDialog(page, 'Account override');
  const overridePreview = override.getByRole('heading', { name: 'Preview' });
  const type = override.getByLabel('Override type');
  await expect(type).toHaveValue('rate');
  await override.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(overridePreview).toBeVisible();
  await type.focus();
  await page.keyboard.press('c');
  await expect(type).toHaveValue('rule');
  await expect(overridePreview).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(override).toHaveCount(0);
});

// Separate: needs a type published with fixing off, a starting state no journey reaches.
// The release of the account's fixes is engine/src/tests/router.rs and src/lib/instalments.test.ts (initialFixes).
test('a type without instalment fixing offers no fixing when it re-solves', async ({ page }) => {
  const published = await page.evaluate(body => window.__postApi!('account-type-revisions', body), {
    configuration: { ...bundled('mortgage.json'), name: 'mortgage_without_fixing' },
    presentation: { ...bundled('mortgage.presentation.json'), schedule: { fixable: false } },
  });
  expect(published.status).toBe(201);
  await page.goto('#/accounts/new/' + (published.body as { product_revision: string }).product_revision);
  await page.getByLabel('Account mode').selectOption('forecast');
  await page.getByLabel('Account name').fill('Unfixable mortgage');
  await page.getByLabel('Opening date').fill('2027-03-15');
  await page.getByLabel('Loan amount').fill('300000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('heading', { name: 'Unfixable mortgage', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Re-solve instalments' }).click();
  const dialog = actionDialog(page, 'Re-solve instalments');
  await expect(dialog.getByRole('button', { name: 'Preview', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Fix an instalment' })).toHaveCount(0);
});

// Separate: it needs an Account Type published without a presentation document, a state no other journey reaches.
test('an Account Type without a document opens and works with engine names', async ({ page }) => {
  await page.goto('#/studio/account-types/new');
  await page.getByRole('navigation', { name: 'Draft sections' }).getByRole('link', { name: /^JSON/ }).click();
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  await config.getByRole('textbox', { name: 'Configuration JSON text' }).fill(JSON.stringify(reserve));
  await expect(config.getByRole('button', { name: 'Apply' })).toBeEnabled();
  await config.getByRole('button', { name: 'Apply' }).click();
  // No presentation document: the type is published with the engine's own names.
  await expect(page.locator('[data-tour="studio:draft-state"]')).toHaveText('Valid');
  await publishDraft(page);
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:open-account"]').click();
  await expect(page.getByRole('button', { name: 'Review opening' })).toBeVisible();

  await page.getByLabel('Account name').fill('Reserve');
  await page.getByLabel('Opening date').fill('2027-01-03');
  await page.getByLabel('Operating allowance').fill('10');
  await page.getByLabel('Review date').fill('2027-06-01');
  await page.getByLabel('Opening transaction').selectOption('receive_grant');
  await page.getByLabel('Opening amount').fill('125');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);

  await expect(page.getByText('Field and equipment reserve · USD · Business date 2027-01-03')).toBeVisible();
  await expect(page.locator('.metrics').first()).toContainText('Cash on hand');
  await expect(headerButtons(page)).toHaveText(['Post transaction', 'Run day ends', 'Run forecast']);
  const ledger = history(page);
  await expect(ledger.getByRole('columnheader')).toHaveText(
    ['Value date', 'Action date', 'Posting', 'Origin', 'Amount (USD)', 'Running Cash on hand']);
  await expect(ledger.getByRole('cell', { name: 'Receive grant' })).toBeVisible();
  await expect(ledger.getByLabel('Show accruals')).toHaveCount(0);

  await runInDialog(page, 'Post transaction', 'Post', async dialog => {
    await dialog.getByLabel('Transaction type').selectOption('receive_grant');
    await dialog.getByLabel('Amount', { exact: true }).fill('5');
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  });
  await expect(ledger.getByRole('cell', { name: 'USD 130.00' })).toBeVisible();

  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await expect(panel(page, 'Account terms').locator('.panel-head').getByRole('button'))
    .toHaveText(['Add account override', 'Set dated property', 'Set dated date']);
  await page.getByRole('button', { name: 'Set dated property' }).click();
  const property = actionDialog(page, 'Set dated property');
  await expect(property.getByLabel('Property')).toHaveValue('operating_allowance');
  await expect(property.getByLabel('Value', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Set dated date' }).click();
  const date = actionDialog(page, 'Set dated date');
  await expect(date.locator('select[name="date"]')).toHaveValue('review_date');
  await expect(date.getByLabel('New date')).toBeVisible();
});
