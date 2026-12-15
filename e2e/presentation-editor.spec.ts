import { expect, panel, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('the mortgage revision reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fixed-rate mortgage · revision 1');
  const opening = panel(page, 'Opening');
  await expect(opening).toContainText('Asks for: Loan amount (USD, required, at least 1), Term (years, 1–40, default 30).');
  await expect(opening).toContainText('Sets: advance = Loan amount; payment = 0; end_date = opening date + Term years.');
  await expect(opening).toContainText('Then: solves instalments from opening date, adjusting the final instalment.');
  const positions = page.getByRole('table', { name: 'Positions' });
  await expect(positions.getByRole('row', { name: /principal Outstanding principal/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Actions' }).getByRole('row', { name: /Re-solve instalments/ })).toBeVisible();
  await expect(page.getByText('"presentation_version"')).toBeHidden();
  await page.getByText('Advanced (JSON)').click();
  await expect(page.getByText('"presentation_version": 1')).toBeVisible();
});

test('the presentation editor keeps JSON and the preview in step', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Loan amount')).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Preview only' })).toBeDisabled();
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByLabel('Presentation document JSON');
  const document = JSON.parse(await json.inputValue());
  document.opening.fields[0].label = 'Mortgage amount';
  await json.fill(JSON.stringify(document, null, 2));
  await page.getByRole('tab', { name: 'Opening' }).click();
  await expect(preview.getByLabel('Mortgage amount')).toBeVisible();
  await expect(page.getByLabel('Note')).toHaveValue('Opening: renamed field Loan amount to Mortgage amount');
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await json.fill('{ nope');
  await expect(page.getByText('Presentation document is not valid JSON')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish revision' })).toBeDisabled();
});

test('the mortgage recipe is edited without JSON and opens an account with the new form', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByLabel('Label for field loan_amount').fill('Mortgage amount');
  await page.getByRole('button', { name: 'Add field' }).click();
  await page.getByLabel('Id for field field_1').fill('extra_months');
  await page.getByLabel('Id for field field_1').blur();
  await page.getByLabel('Label for field extra_months').fill('Extra months');
  await page.getByLabel('Type for field extra_months').selectOption('integer');
  await page.getByLabel('Unit for field extra_months').selectOption('months');
  await page.getByLabel('Default for field extra_months').fill('0');
  // Nothing uses the new field yet: the engine says so beside it.
  await expect(page.getByRole('table', { name: 'Fields' })).toContainText('No value of the opening uses the field extra_months.');
  await page.getByLabel('Source for date end_date months', { exact: true }).selectOption({ label: 'Extra months' });
  await expect(page.getByRole('table', { name: 'Fields' })).not.toContainText('No value of the opening uses the field');
  const preview = page.getByRole('region', { name: 'Opening form preview' });
  await expect(preview.getByLabel('Mortgage amount')).toBeVisible();
  await expect(preview.getByLabel('Extra months')).toBeVisible();
  await expect(page.getByLabel('Note')).toHaveValue(
    'Opening: renamed field Loan amount to Mortgage amount, added field Extra months, changed form sections, changed end_date');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fixed-rate mortgage · revision 2');
  await expect(page.getByText('Asks for: Mortgage amount (USD, required, at least 1), Term (years, 1–40, default 30), Extra months (months, default 0).')).toBeVisible();

  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account name').fill('Extended mortgage');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Mortgage amount').fill('200000');
  await page.getByLabel('Extra months').fill('6');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await page.getByRole('button', { name: 'Open account' }).click();
  await expect(page.getByText('Fixed-rate mortgage · revision 2')).toBeVisible();
});

test('a publish failure lands beside the field it is about', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('button', { name: 'Add field' }).click();
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('table', { name: 'Fields' })).toContainText('No value of the opening uses the field');
  await expect(page.getByRole('alert')).toContainText('Opening › field');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit Account Type');
});

test('a field id must be unique and not empty', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const id = page.getByLabel('Id for field term_years');
  await id.fill('loan_amount');
  await id.blur();
  await expect(page.getByText('Use a unique, non-empty id.')).toBeVisible();
  await expect(page.getByLabel('Id for field term_years')).toHaveValue('term_years');
});

test('savings labels and actions are edited without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('tab', { name: 'Labels' }).click();
  await page.getByLabel('Label for position balance').fill('Savings balance');
  await page.getByLabel('Label for action 1', { exact: true }).fill('Pay in');
  await page.getByLabel('Instalments can be fixed').selectOption('');
  await expect(page.getByLabel('Note')).toHaveValue('Labels: balance; Actions: changed Pay in');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 2');
  await expect(page.getByRole('table', { name: 'Positions' }).getByRole('row', { name: /balance Savings balance/ })).toBeVisible();
  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account name').fill('Relabelled savings');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Initial deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await page.getByRole('button', { name: 'Open account' }).click();
  await expect(page.getByRole('button', { name: 'Pay in', exact: true })).toBeVisible();
  await expect(page.getByText('Savings balance').first()).toBeVisible();
});

test('the mortgage configuration reads without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1');
  const engine = panel(page, 'Engine configuration');
  await expect(engine).toContainText('interest: every 1 month(s) from account.start_date + months(1) until account.end_date; no business-day adjustment.');
  const scheduled = engine.getByRole('table', { name: 'Scheduled transactions' });
  await expect(scheduled.getByRole('row', { name: /interestAccrued/ })).toContainText(
    'account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await expect(page.getByRole('table', { name: 'Transaction type rules' }).getByRole('row', { name: /interestCapitalized/ }))
    .toContainText('Debit Accrued interest (accrued)');
  await expect(engine).toContainText('reaches zero on');
});

test('the pickers follow the draft while the configuration has problems', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  const configuration = JSON.parse(await json.inputValue());
  configuration.transaction_types[0].rules[0][1] = 'nope';
  configuration.properties.push('extra_prop');
  await json.fill(JSON.stringify(configuration, null, 2));
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Labels' }).click();
  await expect(page.getByRole('textbox', { name: 'Label for property extra_prop' })).toBeVisible();
});

test('the balloon recipe edits its fixed instalment and an override step without JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/balloon-mortgage-v1/edit');
  await page.getByLabel('Fixed instalment position 1 for step 1').selectOption('first');
  await page.getByRole('combobox', { name: 'Amount for fixed instalment 1 of step 1', exact: true }).selectOption({ label: 'Fixed value' });
  await page.getByLabel('Amount for fixed instalment 1 of step 1 value').fill('1234');
  // A solve step switched to an override, then to the other rate table type, keeps its tier.
  await page.getByRole('button', { name: 'Add solve step' }).click();
  await page.getByLabel('Kind for step 2').selectOption('override');
  await expect(page.getByLabel('Id for step 2')).toHaveValue('override-1');
  await page.getByLabel('Change type for step 2').selectOption({ label: 'Add rate table' });
  await page.getByRole('combobox', { name: 'Rate for tier 1 of step 2', exact: true }).selectOption({ label: 'Fixed value' });
  await page.getByLabel('Rate for tier 1 of step 2 value').fill('0.05');
  await page.getByRole('button', { name: 'Add tier for step 2' }).click();
  await expect(page.getByLabel('Start of tier 2 for step 2')).toHaveValue('100000000');
  await page.getByRole('button', { name: 'Add override step' }).click();
  await page.getByLabel('Kind for step 3').selectOption('advance');
  await page.getByLabel('Kind for step 3').selectOption('override');
  await page.getByLabel('Change type for step 3').selectOption({ label: 'Suppress rule' });
  await expect(page.getByLabel('Id for step 3')).toHaveValue('override-2');

  // The JSON tab reads the same draft.
  const tabs = page.getByRole('tablist', { name: 'Presentation sections' });
  await tabs.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const document = JSON.parse(await page.getByLabel('Presentation document JSON').inputValue());
  expect(document.opening.steps[0].fixed[0].at).toBe('first');
  expect(document.opening.steps[0].fixed[0].amount).toEqual({ source: 'fixed', value: '1234' });
  expect(document.opening.steps[1]).toMatchObject({ kind: 'override', id: 'override-1',
    change: { type: 'add_rate', tiers: [{ from: '0', to: '100000000', rate: '0.05' }, { from: '100000000' }] } });
  expect(document.opening.steps[2]).toMatchObject({ kind: 'override', id: 'override-2', change: { type: 'suppress' } });

  // An empty override id is a problem the editor shows at the step.
  await tabs.getByRole('tab', { name: 'Opening' }).click();
  await expect(page.getByLabel('Fixed instalment position 1 for step 1')).toHaveValue('first');
  await page.getByLabel('Id for step 3').fill('');
  const step = page.locator('.layout-group').filter({ has: page.getByLabel('Id for step 3') });
  await expect(step.locator('.field-error')).toBeVisible();
  await expect(step.locator('.field-error')).toContainText(/id/i);
});
