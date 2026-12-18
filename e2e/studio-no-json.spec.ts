import { confirmOpening, expect, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await resetWorkspace(page);
});

test('a new Account Type is built, published and opened without JSON', async ({ page }) => {
  const visited: string[] = [];
  page.on('framenavigated', frame => visited.push(frame.url()));
  const nav = page.getByRole('navigation', { name: 'Draft sections' });
  const commit = async (field: ReturnType<typeof page.getByLabel>, value: string) => { await field.fill(value); await field.press('Enter'); };

  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'New Account Type' }).click();

  // Overview: the name, the label and one position.
  await commit(page.getByLabel('Name', { exact: true }), 'simple_saver');
  await commit(page.getByLabel('Label', { exact: true }), 'Simple saver');
  await page.getByRole('button', { name: 'Add position' }).click();
  const positions = page.getByRole('table', { name: 'Positions' });
  await page.getByRole('button', { name: 'Rename position1' }).click();
  await page.getByLabel('New name for position1').fill('balance');
  await page.getByLabel('New name for position1').press('Enter');
  await commit(positions.getByLabel('Label of balance'), 'Balance');
  await positions.getByLabel('Unit of balance').selectOption('currency');

  // Rates: a table with one effective date and one tier, 0 to 1,000,000 at 2%.
  await nav.getByRole('link', { name: 'Rates' }).click();
  await page.getByRole('button', { name: 'Add rate table' }).click();
  await page.getByRole('button', { name: 'Rename rate1' }).click();
  await page.getByLabel('New name for rate1').fill('interest');
  await page.getByLabel('New name for rate1').press('Enter');
  const card = page.locator('[data-tour="rate:interest"]');
  await card.getByRole('button', { name: 'Add effective date' }).click();
  await commit(card.getByLabel('Effective from'), '2026-01-01');
  await expect(card.locator('[data-tour="rate:interest:tier:1:from"]')).toHaveValue('0');
  await commit(card.locator('[data-tour="rate:interest:tier:1:to"]'), '1000000');
  await commit(card.locator('[data-tour="rate:interest:tier:1:rate"]'), '2');

  // Schedules: a daily schedule starting on the account's start date.
  await nav.getByRole('link', { name: /Schedules/ }).click();
  await page.getByRole('button', { name: 'Add schedule' }).click();
  await page.getByRole('button', { name: 'Rename schedule1' }).click();
  await page.getByLabel('New name for schedule1').fill('daily');
  await page.getByLabel('New name for schedule1').press('Enter');
  // The row reads; the schedule is edited in its details modal.
  await expect(page.getByRole('group', { name: 'Every of daily' })).toContainText('1');
  await expect(page.getByRole('group', { name: 'Starts of daily' })).toContainText(/start/i);
  await page.getByRole('button', { name: 'Details of daily' }).click();
  const schedule = page.getByRole('dialog', { name: 'Schedule daily' });
  await schedule.getByLabel('Frequency').selectOption('Daily');
  await schedule.getByRole('button', { name: 'Close' }).click();

  // Rules: two transaction types and a scheduled rule.
  await nav.getByRole('link', { name: /Transactions & rules/ }).click();
  await page.getByRole('button', { name: 'Add transaction type' }).click();
  await page.getByRole('button', { name: 'Add transaction type' }).click();
  for (const [from, to, label] of [['transaction1', 'deposit', 'Deposit'], ['transaction2', 'interest', 'Interest']]) {
    await page.getByRole('button', { name: 'Rename ' + from }).click();
    await page.getByLabel('New name for ' + from).fill(to);
    await page.getByLabel('New name for ' + from).press('Enter');
    await commit(page.getByLabel('Label of ' + to), label);
    await page.getByRole('button', { name: 'Details of ' + to }).click();
    const panel = page.getByRole('dialog', { name: 'Transaction type ' + to });
    await panel.getByRole('button', { name: 'Add position rule' }).click();
    await expect(panel.getByLabel('Operation of rule 1')).toHaveValue('Credit');
    await expect(panel.getByLabel('Position of rule 1')).toHaveValue('balance');
    await panel.getByRole('button', { name: 'Close' }).click();
  }
  await page.getByLabel('Accrual of interest').check();
  // A checkbox is one small size everywhere (16 px), not the size of a text input; its cell is the easy target.
  const accrual = page.getByLabel('Accrual of interest');
  expect(await accrual.evaluate(box => [box.getBoundingClientRect().width, box.getBoundingClientRect().height])).toEqual([16, 16]);
  expect(await accrual.evaluate(box => box.closest('label')!.getBoundingClientRect().height)).toBeGreaterThanOrEqual(32);
  await expect(page.locator('[data-tour="transaction-type:deposit"]')).toContainText('Yes');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByRole('menuitem', { name: 'Scheduled' }).click();
  const rule = page.getByRole('dialog', { name: 'Rule scheduled1' });
  await rule.getByLabel('Schedule', { exact: true }).selectOption('daily');
  await rule.getByLabel('Timing').selectOption('EndOfDay');
  await rule.getByLabel('Posts').selectOption('interest');
  const amount = rule.locator('[data-tour="rule:scheduled1:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('');
  const box = amount.getByRole('textbox');
  const insert = async (item: string | RegExp, exact = false) => {
    await amount.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: item, exact }).click();
    await expect(box).toBeFocused();
  };
  await insert('account.balance');
  await insert('*', true);
  await insert(/^accountType\.interest\.get_rate/);
  await insert('value_date');   // replaces the selected first parameter
  await box.press('ArrowRight'); await box.press('ArrowRight');
  for (let i = 0; i < 6; i++) await box.press('Shift+ArrowRight');   // the second parameter, "amount"
  expect(await box.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!))).toBe('amount');
  await insert('account.balance');
  await box.press('ArrowRight');   // past the closing bracket
  await box.pressSequentially(' / 365');
  await box.press('Enter');
  await expect(box).toHaveValue('account.balance * accountType.interest.get_rate(value_date, account.balance) / 365');
  await expect(amount.getByRole('status')).toHaveText(/^Valid/);
  await expect(page.locator('[data-tour="transaction-type:interest"]')).toContainText('No');

  // Opening form: one required currency field, and the opening transaction is a deposit of it.
  await page.locator('[data-tour="studio:panel:close"]').click();
  await nav.getByRole('link', { name: 'Opening form' }).click();
  const sources = page.getByRole('region', { name: 'Where values come from' });
  await page.getByRole('button', { name: 'Add field' }).click();
  const fields = page.getByRole('table', { name: 'Fields' });
  const row = fields.getByRole('row').last();
  await commit(row.getByLabel(/^Label/), 'Opening deposit');
  await row.getByLabel(/^Type/).selectOption('decimal');
  await row.getByLabel(/^Unit/).selectOption('currency');
  await row.getByLabel(/^Required/).check();
  await sources.getByLabel('Opening transaction', { exact: true }).selectOption({ label: 'Deposit' });
  const openingAmount = sources.getByRole('combobox', { name: 'Amount of the opening transaction', exact: true });
  await openingAmount.selectOption('field');
  await sources.getByRole('combobox', { name: 'Amount of the opening transaction field' }).selectOption({ label: 'Opening deposit' });
  await expect(page.getByRole('region', { name: 'Opening form preview' }).getByLabel('Opening deposit')).toBeVisible();

  // Account screen: feature the balance and offer a Deposit button.
  await nav.getByRole('link', { name: 'Account screen' }).click();
  // The engine features every position until the author orders them, so the balance is already shown.
  await expect(page.getByRole('group', { name: 'Featured positions' })).toContainText('Balance');
  await page.getByRole('button', { name: 'Add action' }).click();
  const actions = page.getByRole('table', { name: 'Actions' });
  await commit(actions.getByLabel('Label of action_1'), 'Deposit');
  await actions.getByLabel('Kind of action_1').selectOption('post');
  await actions.getByLabel('Transaction type of action_1').selectOption({ label: 'Deposit' });
  await expect(page.getByRole('region', { name: 'Account screen preview' }).getByRole('button', { name: 'Deposit' })).toBeVisible();

  // Validate, publish and open an account.
  await page.locator('[data-tour="studio:validate"]').click();
  await expect(page.locator('[data-tour="studio:draft-state"]')).toContainText('Valid');
  await publishDraft(page, 'Built without JSON');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simple saver');
  await page.locator('[data-tour="studio:open-account"]').click();
  await expect(page).toHaveURL(/accounts\/new\//);
  await page.getByLabel('Account name').fill('First saver');
  await page.getByLabel('Opening date').fill('2027-01-01');
  await page.getByLabel('Opening deposit').fill('1000');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await confirmOpening(page);
  await expect(page.getByRole('heading', { name: 'First saver', level: 1 })).toBeVisible();
  await expect(page.getByText('1,000.00').first()).toBeVisible();

  expect(visited.some(url => /\/rules$/.test(url))).toBe(true);   // the collector sees hash navigation
  expect(visited.filter(url => /\/json(\?|$)|[?&]section=json/.test(url))).toEqual([]);
});
