import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const sections = (page: Page) => page.getByRole('navigation', { name: 'Draft sections' });
const goTo = (page: Page, name: RegExp) => sections(page).getByRole('link', { name }).click();
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const preview = (page: Page) => page.getByRole('region', { name: 'Opening form preview' });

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

