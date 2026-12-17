import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const sections = (page: Page) => page.getByRole('navigation', { name: 'Draft sections' });
const goTo = (page: Page, name: RegExp) => sections(page).getByRole('link', { name }).click();
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const preview = (page: Page) => page.getByRole('region', { name: 'Opening form preview' });

test('the mortgage revision reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1?section=opening');
  await expect(heading(page)).toHaveText('Fixed-rate mortgage');
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();
  const fields = page.getByRole('table', { name: 'Fields' });
  await expect(fields.getByRole('row', { name: /Loan amount/ })).toBeVisible();
  await expect(fields.getByRole('row', { name: /Term/ })).toBeVisible();
  await expect(page.locator('[data-tour="step:0"]')).toContainText('Solve instalments from');
  await expect(page.getByRole('table', { name: 'Where values come from' }).getByRole('row', { name: /end_date/ })).toBeVisible();
  await page.locator('[data-tour="studio:nav:screen"]').click();
  await expect(page.getByRole('table', { name: 'Actions' }).getByRole('row', { name: /Re-solve instalments/ })).toBeVisible();
  await page.locator('[data-tour="studio:nav:overview"]').click();
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('row', { name: /principal Outstanding principal/ })).toBeVisible();
  // The document itself is in the JSON section only.
  await expect(page.getByText('"presentation_version"')).toHaveCount(0);
  await page.locator('[data-tour="studio:nav:json"]').click();
  await expect(page.getByRole('region', { name: 'Presentation JSON' })).toContainText('"presentation_version": 1');
});

test('the mortgage recipe is edited through its JSON and without it, holds Publish back while the JSON or the engine finds a problem, and opens an account with the new form', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /Opening form/);
  await expect(preview(page).getByLabel('Loan amount')).toBeVisible();
  await expect(preview(page).getByRole('button', { name: 'Preview only' })).toBeDisabled();
  // The presentation JSON and the opening preview stay in step.
  await goTo(page, /^JSON/);
  const pane = page.getByRole('region', { name: 'Presentation JSON' });
  await pane.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = pane.getByRole('textbox', { name: 'Presentation JSON text' });
  const document = JSON.parse(await text.inputValue());
  document.opening.fields[0].label = 'Mortgage principal';
  await text.fill(JSON.stringify(document, null, 2));
  await pane.getByRole('button', { name: 'Apply' }).click();
  await goTo(page, /Opening form/);
  await expect(preview(page).getByLabel('Mortgage principal')).toBeVisible();
  await page.locator('[data-tour="studio:publish"]').click();
  await expect(page.getByRole('dialog').getByLabel('Note')).toHaveValue(/renamed field Loan amount to Mortgage principal/);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await goTo(page, /^JSON/);
  await pane.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  await pane.getByRole('textbox', { name: 'Presentation JSON text' }).fill('{ nope');
  await expect(pane.getByRole('alert')).toContainText('Not valid JSON');
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  await pane.getByRole('button', { name: 'Revert' }).click();
  // While the configuration has problems, the pickers follow the draft's own names; then it is put back.
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const configText = config.getByRole('textbox', { name: 'Configuration JSON text' });
  const original = await configText.inputValue();
  const configuration = JSON.parse(original);
  configuration.transaction_types[0].rules[0][1] = 'nope';
  configuration.properties.push('extra_prop');
  await configText.fill(JSON.stringify(configuration, null, 2));
  await config.getByRole('button', { name: 'Apply' }).click();
  await goTo(page, /Opening form/);
  await expect(page.getByRole('table', { name: 'Where values come from' }).getByRole('row', { name: /extra_prop/ })).toBeVisible();
  await goTo(page, /^JSON/);
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  await config.getByRole('textbox', { name: 'Configuration JSON text' }).fill(original);
  await config.getByRole('button', { name: 'Apply' }).click();
  await goTo(page, /Opening form/);
  await expect(page.getByRole('table', { name: 'Where values come from' }).getByRole('row', { name: /extra_prop/ })).toHaveCount(0);

  // The same label is edited in the table, which the publish note then reports against the revision.
  const fields = page.getByRole('table', { name: 'Fields' });
  await expect(fields.getByLabel('Label of loan_amount')).toHaveValue('Mortgage principal');
  await fields.getByLabel('Label of loan_amount').fill('Mortgage amount');
  await fields.getByLabel('Label of loan_amount').press('Enter');
  await page.getByRole('button', { name: 'Add field' }).click();
  await fields.locator('[data-tour="opening-field:field_1"]').getByRole('button', { name: /More for row/ }).click();
  await page.getByRole('menuitem', { name: 'Details' }).click();
  await page.getByRole('button', { name: 'Rename field field_1' }).click();
  await page.getByLabel('New name for field field_1').fill('extra_months');
  await page.getByLabel('New name for field field_1').press('Enter');
  await page.getByRole('complementary', { name: 'Field extra_months' }).getByRole('button', { name: 'Close' }).click();
  const label = fields.getByLabel('Label of extra_months');
  await label.fill('Extra months');
  await label.press('Enter');
  await fields.getByLabel('Type of extra_months').selectOption('integer');
  await fields.getByLabel('Unit of extra_months').selectOption('months');
  await fields.getByLabel('Default of extra_months').fill('0');
  await fields.getByLabel('Default of extra_months').press('Enter');
  // Nothing uses the new field yet: the engine says so, and the draft cannot be published.
  await expect(page.locator('[data-tour="studio:nav:opening"]')).toContainText('problem');
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
  // The problem is listed with its section, and the engine's own message stands beside the field it is about, in the field's panel.
  const bar = page.getByRole('region', { name: 'Draft actions' });
  await expect(bar.getByRole('button', { name: /problem/ })).toBeVisible();
  await bar.getByRole('button', { name: /problem/ }).click();
  await expect(page.getByLabel('Problems')).toContainText('Opening form');
  await page.keyboard.press('Escape');
  await fields.locator('[data-tour="opening-field:extra_months"]').getByRole('button', { name: /More for row/ }).click();
  await page.getByRole('menuitem', { name: 'Details' }).click();
  const detail = page.getByRole('complementary', { name: 'Field extra_months' });
  await expect(detail.locator('.field-error').filter({ hasText: 'No value' }))
    .toContainText('No value of the opening uses the field extra_months.');
  await detail.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('[data-tour="studio:publish"]')).toHaveAttribute('title', /Fix the problems/);
  await expect(heading(page)).toHaveText('Fixed-rate mortgage');
  await page.getByLabel('Formula for end_date months', { exact: true }).selectOption({ label: 'Extra months' });
  await expect(page.locator('[data-tour="studio:nav:opening"]')).not.toContainText('problem');
  await expect(preview(page).getByLabel('Mortgage amount')).toBeVisible();
  await expect(preview(page).getByLabel('Extra months')).toBeVisible();
  await expect(page.locator('[data-tour="studio:publish"]')).toBeEnabled();
  await page.locator('[data-tour="studio:publish"]').click();
  const note = page.getByRole('dialog').getByLabel('Note');
  await expect(note).toHaveValue(/renamed field Loan amount to Mortgage amount/);
  await expect(note).toHaveValue(/added field Extra months/);
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:nav:opening"]').click();
  await expect(page.getByRole('table', { name: 'Fields' }).getByRole('row', { name: /Extra months/ })).toBeVisible();

  await page.locator('[data-tour="studio:open-account"]').click();
  // The opening page is up when its own submit button is; until then the revision's preview has the same labels.
  await expect(page.getByRole('button', { name: 'Review opening' })).toBeVisible();
  await page.getByLabel('Account name').fill('Extended mortgage');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Mortgage amount').fill('200000');
  await page.getByLabel('Extra months').fill('6');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByText('Fixed-rate mortgage · revision 2')).toBeVisible();
});

test('a field id must be unique and not empty', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /Opening form/);
  await page.locator('[data-tour="opening-field:term_years"]').getByRole('button', { name: /More for row/ }).click();
  await page.getByRole('menuitem', { name: 'Details' }).click();
  const panel = page.getByRole('complementary', { name: 'Field term_years' });
  await panel.getByRole('button', { name: 'Rename field term_years' }).click();
  const id = panel.getByLabel('New name for field term_years');
  await id.fill('loan_amount');
  await id.press('Enter');
  await expect(panel.getByRole('alert')).toContainText('There is already a field loan_amount.');
  await id.fill('');
  await id.press('Enter');
  await expect(panel.getByRole('alert')).toContainText('A field needs an id.');
  await id.press('Escape');
  await expect(page.getByLabel('Label of term_years')).toHaveValue('Term');
});

// Separate: it starts from a draft of Tiered savings, which no journey in this file passes through.
test('savings labels and actions are edited without JSON', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2');
  await page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance').fill('Savings balance');
  await page.getByRole('table', { name: 'Positions' }).getByLabel('Label of balance').press('Enter');
  await goTo(page, /Account screen/);
  const actions = page.getByRole('table', { name: 'Actions' });
  await actions.getByLabel('Label of deposit').fill('Pay in');
  await actions.getByLabel('Label of deposit').press('Enter');
  await publishDraft(page);
  await expect(heading(page)).toHaveText('Tiered savings');
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('row', { name: /balance Savings balance/ })).toBeVisible();
  await page.locator('[data-tour="studio:open-account"]').click();
  await page.getByLabel('Account name').fill('Relabelled savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('button', { name: 'Pay in', exact: true })).toBeVisible();
  await expect(page.getByText('Savings balance').first()).toBeVisible();
});

test('the mortgage configuration reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1?section=schedules');
  await expect(page.getByLabel('Frequency of interest')).toHaveValue('Monthly');
  await expect(page.getByLabel('Business-day rule of interest')).toHaveValue('AnyDay');
  await expect(page.getByRole('table', { name: 'Schedule types' }).getByRole('row', { name: /interest/ }).first()).toContainText('months');
  await page.locator('[data-tour="studio:nav:rules"]').click();
  await page.locator('[data-tour="rule:interestAccrued"]').click();
  const amount = page.locator('[data-tour="rule:interestAccrued:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await expect(amount.getByRole('textbox')).toHaveValue('account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await page.getByRole('button', { name: 'Details of interestCapitalized' }).click();
  const panel = page.getByRole('complementary', { name: 'Transaction type interestCapitalized' });
  await expect(panel.getByLabel('Operation of rule 2')).toHaveValue('Debit');
  await expect(panel.getByLabel('Position of rule 2')).toHaveValue('accrued');
  await page.locator('[data-tour="studio:nav:instalment"]').click();
  await expect(page.getByLabel('Solve so this position reaches zero')).toHaveValue('principal');
});

test('the balloon recipe edits its fixed instalment and an override step without JSON', async ({ page }) => {
  await openDraft(page, 'balloon-mortgage-v1', /Opening form/);
  const panel = page.getByRole('complementary', { name: /^Step / });
  await page.locator('[data-tour="step:0"]').click();
  await page.getByLabel('Fixed instalment position 1 for step 1').selectOption('first');
  await page.getByRole('combobox', { name: 'Amount for fixed instalment 1 of step 1', exact: true }).selectOption({ label: 'Fixed value' });
  await page.getByLabel('Amount for fixed instalment 1 of step 1 value').fill('1234');
  await panel.getByRole('button', { name: 'Close' }).click();
  // A solve step switched to an override, then to the other rate table type, keeps its tier.
  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('menuitem', { name: 'Solve step' }).click();
  await page.locator('[data-tour="step:1"]').click();
  await page.getByLabel('Kind for step 2').selectOption('override');
  await expect(page.getByLabel('Id for step 2')).toHaveValue('override-1');
  await page.getByLabel('Change type for step 2').selectOption({ label: 'Add rate table' });
  await page.getByRole('combobox', { name: 'Rate for tier 1 of step 2', exact: true }).selectOption({ label: 'Fixed value' });
  await page.getByLabel('Rate for tier 1 of step 2 value').fill('0.05');
  await page.getByRole('button', { name: 'Add tier for step 2' }).click();
  await expect(page.getByLabel('Start of tier 2 for step 2')).toHaveValue('100000000');
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('menuitem', { name: 'Override step' }).click();
  await page.locator('[data-tour="step:2"]').click();
  await page.getByLabel('Kind for step 3').selectOption('advance');
  await page.getByLabel('Kind for step 3').selectOption('override');
  await page.getByLabel('Change type for step 3').selectOption({ label: 'Suppress rule' });
  await expect(page.getByLabel('Id for step 3')).toHaveValue('override-2');

  // The JSON section reads the same draft.
  await goTo(page, /^JSON/);
  const document = JSON.parse(await page.getByRole('region', { name: 'Presentation JSON' }).locator('pre').innerText());
  expect(document.opening.steps[0].fixed[0].at).toBe('first');
  expect(document.opening.steps[0].fixed[0].amount).toEqual({ source: 'fixed', value: '1234' });
  expect(document.opening.steps[1]).toMatchObject({ kind: 'override', id: 'override-1',
    change: { type: 'add_rate', tiers: [{ from: '0', to: '100000000', rate: '0.05' }, { from: '100000000' }] } });
  expect(document.opening.steps[2]).toMatchObject({ kind: 'override', id: 'override-2', change: { type: 'suppress' } });

  // An empty override id is a problem shown at the step.
  await goTo(page, /Opening form/);
  await page.locator('[data-tour="step:2"]').click();
  await page.getByLabel('Id for step 3').fill('');
  await expect(panel.locator('.field-error').filter({ hasText: /id/i }).first()).toBeVisible();
});
