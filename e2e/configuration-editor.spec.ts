import type { Page } from '@playwright/test';
import { confirmOpening, expect, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a transaction type is added with a rule and appears in the JSON', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await expect(config.getByRole('tab', { name: 'Names', selected: true })).toBeVisible();
  await config.getByRole('tab', { name: 'Transactions' }).click();
  await page.getByRole('button', { name: 'Add transaction type' }).click();
  await page.getByRole('button', { name: 'Rename transaction type transaction1' }).click();
  await page.getByRole('textbox', { name: 'New name for transaction type transaction1' }).fill('bonus');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Add rule to bonus' }).click();
  await page.getByRole('combobox', { name: 'Rule 1 position of bonus' }).selectOption('balance');
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(page.getByRole('textbox', { name: 'Account Type configuration JSON' })).toContainText('"bonus"');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue(/Transactions: added bonus/);
});

test('valid JSON with the wrong shape shows a problem instead of crashing', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await page.getByRole('textbox', { name: 'Account Type configuration JSON' })
    .fill('{"name":"x","transaction_types":[{"name":"a"}]}');
  await config.getByRole('tab', { name: 'Transactions' }).click();
  await expect(page.getByText('Fix the JSON in Advanced (JSON) to edit here.')).toBeVisible();
  await expect(page.getByText('transaction_types[0] has no rules list.')).toBeVisible();
});

test('an expression is built from the palette, validated, broken and highlighted', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Transactions' }).click();
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued', exact: true });
  const row = page.getByRole('row').filter({ has: amount });
  // The End key moves the caret on Windows and Linux but scrolls the page on macOS, so place it directly.
  const caretToEnd = () => amount.evaluate((input: HTMLInputElement) => {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  await amount.fill('');
  await row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  await expect(row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' })).toHaveAttribute('aria-controls', /.+/);
  const palette = (group: string) => row.getByRole('group', { name: group });
  await palette('Account').getByRole('button', { name: 'account.principal', exact: true }).click();
  await palette('Operators').getByRole('button', { name: '*', exact: true }).click();
  await palette('Account type').getByRole('button', { name: /^accountType\.interest\.get_rate/ }).click();
  // A function arrives with its parameters, and the first one is selected, ready to be replaced.
  await expect.poll(() => amount.evaluate((input: HTMLInputElement) =>
    input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0))).toBe('date');
  // the call's first parameter is selected, so this replaces it
  await palette('Variables').getByRole('button', { name: 'value_date', exact: true }).click();
  // Buttons steal focus, so put the caret on the second parameter the way a user would select it.
  await amount.evaluate((input: HTMLInputElement) => {
    const at = input.value.indexOf('amount');
    input.focus();
    input.setSelectionRange(at, at + 'amount'.length);
    input.dispatchEvent(new Event('select', { bubbles: true }));
  });
  await palette('Account').getByRole('button', { name: 'account.principal', exact: true }).click();
  await caretToEnd();
  await palette('Operators').getByRole('button', { name: '/', exact: true }).click();
  await caretToEnd();
  await amount.pressSequentially('365');
  await expect(amount).toHaveValue('account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await row.getByRole('button', { name: 'Validate Amount of interestAccrued' }).click();
  await expect(row.getByRole('status').filter({ hasText: 'Valid · number' })).toBeVisible();
  await amount.fill('account.principal * accountType.interest.get_rate(value_date, account.principal / 365');
  await row.getByRole('button', { name: 'Validate Amount of interestAccrued' }).click();
  const result = row.getByRole('status').filter({ has: page.locator('mark') });
  await expect(result).toBeVisible();
  await expect(result.locator('mark')).not.toHaveText('');
});

test('the palette and validation show why the server rejected the names', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  const broken = JSON.parse(await json.inputValue());
  broken.properties = [...broken.properties, broken.properties[0]];
  await json.fill(JSON.stringify(broken));
  await config.getByRole('tab', { name: 'Transactions' }).click();
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued', exact: true });
  const row = page.getByRole('row').filter({ has: amount });
  await row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  const reason = `Another property is named ${broken.properties[0]}.`;
  await expect(row.getByText(`The palette is unavailable. ${reason}`)).toBeVisible();
  await row.getByRole('button', { name: 'Validate Amount of interestAccrued' }).click();
  await expect(row.getByRole('status')).toContainText(`Could not validate the expression. ${reason}`);
  await expect(page.getByText("Couldn't reach the server")).toHaveCount(0);
});

// The account API is a worker, so a transport failure is a post to it that throws.
const dropRequests = (page: Page, path: string) => page.evaluate(path => {
  const holder = window as unknown as { __drop?: string; __patched?: boolean };
  holder.__drop = path;
  if (holder.__patched) return;
  holder.__patched = true;
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
    const message = args[0] as { path?: string };
    if (holder.__drop && message.path?.includes(holder.__drop)) throw new Error('dropped');
    return (post as (...a: unknown[]) => void).apply(this, args);
  } as typeof post;
}, path);
const restoreRequests = (page: Page) => page.evaluate(() => { delete (window as unknown as { __drop?: string }).__drop; });

test('an unreachable server is named as such, and the palette can be retried', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.waitFor();
  await dropRequests(page, '/expression-');
  // A new name makes the palette be asked for again, now that requests are dropped.
  await page.getByRole('button', { name: 'Add position' }).click();
  await config.getByRole('tab', { name: 'Transactions' }).click();
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued', exact: true });
  const row = page.getByRole('row').filter({ has: amount });
  await row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  await expect(row.getByText("The palette is unavailable. Couldn't reach the server. Try again.")).toBeVisible();
  await row.getByRole('button', { name: 'Validate Amount of interestAccrued' }).click();
  await expect(row.getByRole('status')).toContainText("Could not validate the expression. Couldn't reach the server. Try again.");
  // While requests are still dropped, the retry fails again and the message comes back.
  const toggle = row.getByRole('button', { name: 'Show palette for Amount of interestAccrued' });
  await row.getByRole('button', { name: 'Retry the palette' }).click();
  await expect(toggle).toBeFocused();
  await expect(row.getByText("The palette is unavailable. Couldn't reach the server. Try again.")).toBeVisible();
  await restoreRequests(page);
  await row.getByRole('button', { name: 'Retry the palette' }).click();
  await expect(toggle).toBeFocused();
  await expect(row.getByRole('group', { name: 'Account', exact: true })).toBeVisible();
  await expect(row.getByText(/The palette is unavailable/)).toHaveCount(0);
});

test('renaming a position follows its rules, expressions and labels, publishes and opens an account', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('button', { name: 'Rename position accrued' }).click();
  await page.getByRole('textbox', { name: 'New name for position accrued' }).fill('accrued_interest');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Transactions' }).click();
  await expect(page.getByRole('textbox', { name: 'Amount of interestCapitalized' })).toHaveValue('account.accrued_interest');
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Labels' }).click();
  await expect(page.getByRole('textbox', { name: 'Label for position accrued_interest' })).toHaveValue('Accrued interest');
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue(/renamed position accrued to accrued_interest/);
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { name: /revision 2/ })).toBeVisible();
  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account mode').selectOption('forecast');
  await page.getByLabel('Account name').fill('Renamed mortgage');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Loan amount').fill('200000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  // The label stays attached to the renamed position: the opening preview shows it as a metric with the position's value.
  await expect(page.locator('.metrics section').filter({ hasText: 'Accrued interest' }).locator('strong')).toHaveText('USD 0.00');
  await confirmOpening(page);
  await expect(page.getByText('Fixed-rate mortgage · revision 2')).toBeVisible();
  // The account opens and shows its solved schedule under the renamed position.
  await expect(page.getByRole('heading', { name: 'Instalment schedule' })).toBeVisible();
  await expect(page.getByText('USD 1,104.76').first()).toBeVisible();
});

test('a refused rename names the problem and leaves the JSON unchanged', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  const before = await json.inputValue();
  await config.getByRole('tab', { name: 'Names' }).click();
  await page.getByRole('button', { name: 'Rename position accrued' }).click();
  await page.getByRole('textbox', { name: 'New name for position accrued' }).fill('principal');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Another position is named principal.' })).toBeVisible();
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(json).toHaveValue(before);
});

test('names, replay minimums and settings are edited in the Names tab', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await page.getByRole('button', { name: 'Add position' }).click();
  await page.getByRole('textbox', { name: 'Replay minimum for position1' }).fill('0.01');
  await page.getByRole('textbox', { name: 'Back-value days' }).fill('30');
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(json).toContainText('"position1": "0.01"');
  await config.getByRole('tab', { name: 'Names' }).click();
  await page.getByRole('button', { name: 'Remove position position1' }).click();
  await expect(page.getByRole('button', { name: 'Rename position position1' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add rate' }).click();
  await expect(page.getByRole('link', { name: 'Edit rate tiers' })).toBeVisible();
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(json).toContainText('"max_back_value_days": 30');
  await config.getByRole('tab', { name: 'Names' }).click();
  // Only non-negative whole numbers are accepted, so a minus sign is ignored.
  await page.getByRole('textbox', { name: 'Back-value days' }).fill('-5');
  await expect(page.getByRole('textbox', { name: 'Back-value days' })).toHaveValue('30');
  await page.getByRole('textbox', { name: 'Back-value days' }).fill('');
  const version = page.getByRole('textbox', { name: 'Version', exact: true });
  await version.fill('2');
  await version.fill('');
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(json).not.toContainText('max_back_value_days');
  await expect(json).not.toContainText('"version"');
});

test('Edit rate tiers is not offered on a new Account Type', async ({ page }) => {
  await page.goto('#/studio/account-types/new');
  await page.getByRole('button', { name: 'Add rate' }).click();
  await expect(page.getByRole('button', { name: 'Rename rate rate1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit rate tiers' })).toHaveCount(0);
});

test('Edit rate tiers asks before discarding unsaved edits', async ({ page }) => {
  const edit = '#/studio/account-types/fixed-mortgage-v1/edit';
  const link = page.getByRole('link', { name: 'Edit rate tiers' });
  let asked = 0;
  let answer = false;
  page.on('dialog', dialog => { asked++; void (answer ? dialog.accept() : dialog.dismiss()); });
  // Nothing edited: no question.
  await page.goto(edit);
  await link.click();
  await expect(page).toHaveURL(/rates/);
  expect(asked).toBe(0);
  await page.goto(edit);
  await page.getByRole('button', { name: 'Add position' }).click();
  await link.click();
  await expect.poll(() => asked).toBe(1);
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByRole('button', { name: 'Rename position position1' })).toBeVisible();
  answer = true;
  await link.click();
  await expect(page).toHaveURL(/rates/);
  await expect.poll(() => asked).toBe(2);
  // The note alone is an unsaved edit too.
  answer = false;
  await page.goto(edit);
  await page.getByRole('textbox', { name: 'Note' }).fill('Why this revision');
  await link.click();
  await expect.poll(() => asked).toBe(3);
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Why this revision');
});

test('a calendar preselected by bind is not an unsaved edit, but choosing another one is', async ({ page }) => {
  let asked = 0;
  page.on('dialog', dialog => { asked++; void dialog.dismiss(); });
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await page.getByLabel('Year', { exact: true }).selectOption('2025');
  await page.getByRole('button', { name: /January 2nd, 2025/ }).click();
  await page.getByLabel('Description for 2025-01-02').fill('Studio holiday');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 2');
  await page.getByRole('link', { name: 'Use in a new Account Type revision' }).first().click();
  await expect(page).toHaveURL(/\/edit\?bind=/);
  const bound = page.url();
  const select = page.getByLabel('Calendar Bank fixture');
  const link = page.getByRole('link', { name: 'Edit rate tiers' });
  await expect(select.locator('option:checked')).toHaveText('revision 2');
  await link.click();
  await expect(page).toHaveURL(/rates/);
  expect(asked).toBe(0);
  await page.goto(bound);
  await select.selectOption({ label: 'revision 1' });
  await link.click();
  await expect.poll(() => asked).toBe(1);
  await expect(page).toHaveURL(/\/edit\?bind=/);
});

test('a property rename reaches the presentation labels', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('button', { name: 'Rename property margin' }).click();
  await page.getByRole('textbox', { name: 'New name for property margin' }).fill('bonus_margin');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Labels' }).click();
  await expect(page.getByRole('textbox', { name: 'Label for property bonus_margin' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Label for property margin' })).toHaveCount(0);
});

test('a name diagnostic shows beside its name after Validate, also while renaming', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  const broken = JSON.parse(await json.inputValue());
  broken.positions[1] = broken.positions[0];
  await json.fill(JSON.stringify(broken));
  await page.getByRole('button', { name: 'Validate' }).click();
  await config.getByRole('tab', { name: 'Names' }).click();
  const row = page.getByRole('region', { name: 'Positions' }).getByRole('listitem').nth(1);
  await expect(row.locator('.field-error')).toBeVisible();
  const message = await row.locator('.field-error').innerText();
  await row.getByRole('button', { name: `Rename position ${broken.positions[1]}` }).click();
  await expect(row.locator('.field-error')).toHaveText(message);
});

test('a month-end interest schedule and a savings constraint publish and read back', async ({ page }) => {
  const tabs = page.getByRole('tablist', { name: 'Configuration sections' });
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await tabs.getByRole('tab', { name: 'Schedules' }).click();
  await page.getByRole('combobox', { name: 'Frequency of interest' }).selectOption({ label: 'Month end' });
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { name: /revision 2/ })).toBeVisible();
  await expect(page.getByText(/interest: at month end every 1 month\(s\)/)).toBeVisible();

  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await tabs.getByRole('tab', { name: 'Instalment & constraints' }).click();
  await page.getByRole('button', { name: 'Add constraint' }).click();
  await expect(page.getByRole('table', { name: 'Constraints' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Name of constraint 1' }).fill('floor');
  await page.getByRole('textbox', { name: 'Expression of constraint 1' }).fill('account.balance >= 0');
  await page.getByRole('textbox', { name: 'Reason of constraint 1' }).fill('No overdraft');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { name: /revision 2/ })).toBeVisible();
  const table = page.getByRole('table', { name: 'Constraints' });
  await expect(table.getByText('floor')).toBeVisible();
  await expect(table.getByText('No overdraft')).toBeVisible();
});

test('a new Account Type is named in the Names tab and an existing one is read-only', async ({ page }) => {
  // Leaving the named draft asks first; this test is not about that.
  page.on('dialog', dialog => void dialog.accept());
  await page.goto('#/studio/account-types/new');
  await page.getByRole('textbox', { name: 'Account Type name' }).fill('gold-saver');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  await expect(page.getByRole('textbox', { name: 'Account Type configuration JSON' })).toContainText('"name": "gold-saver"');
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const name = page.getByRole('textbox', { name: 'Account Type name' });
  await expect(name).toHaveAttribute('readonly', '');
  await expect(page.getByText('The name is the lineage; it cannot change in a new revision.')).toBeVisible();
});

test('renaming a transaction type follows the instalment and the presentation label without JSON', async ({ page }) => {
  const tabs = page.getByRole('tablist', { name: 'Configuration sections' });
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await tabs.getByRole('tab', { name: 'Transactions' }).click();
  await page.getByRole('button', { name: 'Rename transaction type redemption' }).click();
  await page.getByRole('textbox', { name: 'New name for transaction type redemption' }).fill('repayment');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('group', { name: 'Transaction type repayment' })).toBeVisible();
  await tabs.getByRole('tab', { name: 'Instalment & constraints' }).click();
  await expect(page.getByRole('combobox', { name: 'Transaction type', exact: true })).toHaveValue('repayment');
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Labels' }).click();
  await expect(page.getByRole('textbox', { name: 'Label for transaction type repayment' })).toHaveValue('Repayment');
  await expect(page.getByRole('textbox', { name: 'Label for transaction type redemption' })).toHaveCount(0);
});

test('a rename is refused while the presentation JSON has an error and nothing changes', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('tablist', { name: 'Presentation sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const presentation = page.getByRole('textbox', { name: 'Presentation document JSON' });
  await presentation.fill('{ broken');
  await page.getByRole('button', { name: 'Rename position accrued' }).click();
  await page.getByRole('textbox', { name: 'New name for position accrued' }).fill('accrued_interest');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Fix the presentation JSON before renaming.' })).toBeVisible();
  await expect(presentation).toHaveValue('{ broken');
  await expect(page.getByRole('button', { name: 'Rename position accrued' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'New name for position accrued' })).toBeVisible();
});

test('a trigger cycle and a frozen and internal type show at their rows', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  const config = page.getByRole('tablist', { name: 'Configuration sections' });
  await config.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Account Type configuration JSON' });
  const broken = JSON.parse(await json.inputValue());
  const [first, second] = broken.transaction_types.map((type: { name: string }) => type.name);
  Object.assign(broken.transaction_types[0], { frozen: true, internal: true });
  broken.triggered_transactions = [
    { name: 'loopA', trigger: first, generated: second, amount_expression: '1' },
    { name: 'loopB', trigger: second, generated: first, amount_expression: '1' },
  ];
  await json.fill(JSON.stringify(broken));
  await page.getByRole('button', { name: 'Validate' }).click();
  await config.getByRole('tab', { name: 'Transactions' }).click();
  const type = page.getByRole('group', { name: `Transaction type ${first}`, exact: true });
  await expect(type.locator('.field-error')).toContainText('cannot be both frozen and internal');
  await expect(type.getByRole('combobox', { name: `Kind of ${first}` })).toHaveAttribute('aria-invalid', 'true');
  // loopA is the first row; loopB's selects are not marked, so the row is picked by its own select.
  const row = page.getByRole('table', { name: 'Triggered transactions' }).getByRole('row')
    .filter({ has: page.getByRole('combobox', { name: 'When of loopA' }) });
  await expect(row.locator('.field-error')).toContainText('form a cycle');
  await expect(row.getByRole('combobox', { name: 'When of loopA' })).toHaveAttribute('aria-invalid', 'true');
  await expect(row.getByRole('combobox', { name: 'Posts of loopA' })).toHaveAttribute('aria-invalid', 'true');
});

test('page-chrome badges keep their own style, not the Terms badge style', async ({ page }) => {
  await page.goto('#/studio/account-types/tiered-savings-v2/edit');
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const badge = page.locator('.badge', { hasText: 'JSON' });
  await expect(badge).toBeVisible();
  await expect(badge).toHaveCSS('border-radius', '5px');
  await expect(badge).toHaveCSS('font-weight', '740');
});
