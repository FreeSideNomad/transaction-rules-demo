import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const sections = (page: Page) => page.getByRole('navigation', { name: 'Draft sections' });
const goTo = (page: Page, name: RegExp) => sections(page).getByRole('link', { name }).click();
const jsonOf = (page: Page) => page.getByRole('region', { name: 'Configuration JSON' }).locator('pre');
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** Replaces the configuration through Edit JSON (advanced), the way a person would paste one. */
async function applyConfiguration(page: Page, change: (configuration: Record<string, any>) => void) {
  await goTo(page, /^JSON/);
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' });
  const configuration = JSON.parse(await text.inputValue());
  change(configuration);
  await text.fill(JSON.stringify(configuration, null, 2));
  await config.getByRole('button', { name: 'Apply' }).click();
  await expect(config.getByRole('textbox')).toHaveCount(0);
  return configuration;
}

test('a transaction type is added with a rule and appears in the JSON and the suggested note', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2', /Transactions & rules/);
  await page.getByRole('button', { name: 'Add transaction type' }).click();
  await page.getByRole('button', { name: 'Rename transaction1' }).click();
  const name = page.getByLabel('New name for transaction1');
  await name.fill('bonus');
  await name.press('Enter');
  await page.getByRole('button', { name: 'Details of bonus' }).click();
  const panel = page.getByRole('complementary', { name: 'Transaction type bonus' });
  await panel.getByRole('button', { name: 'Add position rule' }).click();
  await panel.getByLabel('Position of rule 1').selectOption('balance');
  await goTo(page, /^JSON/);
  await expect(jsonOf(page)).toContainText('"bonus"');
  await page.locator('[data-tour="studio:publish"]').click();
  await expect(page.getByRole('dialog').getByLabel('Note')).toHaveValue(/Transactions: added bonus/);
});

test('valid JSON with the wrong shape is refused with a problem and the sections still show the draft', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2', /^JSON/);
  const config = page.getByRole('region', { name: 'Configuration JSON' });
  await config.getByRole('button', { name: 'Edit JSON (advanced)' }).click();
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' });
  const configuration = JSON.parse(await text.inputValue());
  configuration.transaction_types = [{ name: 'a' }];
  await text.fill(JSON.stringify(configuration));
  await expect(config.getByRole('alert')).toContainText('transaction_types[0] has no rules list.');
  await expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await goTo(page, /Transactions & rules/);
  await expect(page.getByRole('table', { name: 'Transaction types' })).toContainText('deposit');
});

/** The interest rule's amount of the mortgage, in text. */
async function openInterestAmount(page: Page) {
  await openDraft(page, 'fixed-mortgage-v1', /Transactions & rules/);
  await page.locator('[data-tour="rule:interestAccrued"]').click();
  const amount = page.locator('[data-tour="rule:interestAccrued:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  return amount;
}

test('an expression is built from the Insert menu, validated, then broken', async ({ page }) => {
  const amount = await openInterestAmount(page);
  const box = amount.getByRole('textbox');
  const insert = async (item: string | RegExp, exact = false) => {
    await amount.getByRole('button', { name: 'Insert' }).click();
    await page.getByRole('menuitem', { name: item, exact }).click();
  };
  await box.fill('');
  await insert('account.principal');
  await insert('*', true);
  // A function arrives with its parameters.
  await insert(/accountType\.interest\.get_rate/);
  await expect(box).toHaveValue(/^account\.principal \* accountType\.interest\.get_rate\(.+\)$/);
  await box.fill('account.principal * accountType.interest.get_rate(value_date, account.principal) / 365');
  await box.press('Enter');
  await expect(amount.getByRole('status')).toHaveText('Valid · number');
  await box.fill('account.principal * accountType.interest.get_rate(value_date, account.principal / 365');
  await box.press('Enter');
  await expect(amount.getByRole('status')).not.toHaveText(/^Valid/);
  await expect(amount.getByRole('status')).not.toHaveText('');
});

test('the palette and validation show why the server rejected the names', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1');
  const broken = await applyConfiguration(page, c => { c.properties = [...c.properties, c.properties[0]]; });
  const reason = `Another property is named ${broken.properties[0]}.`;
  await goTo(page, /Transactions & rules/);
  await page.locator('[data-tour="rule:interestAccrued"]').click();
  const amount = page.locator('[data-tour="rule:interestAccrued:amount"]');
  await amount.getByRole('button', { name: 'Insert' }).click();
  await expect(page.getByText(`The palette is unavailable. ${reason}`)).toBeVisible();
  await page.keyboard.press('Escape');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.principal');
  await amount.getByRole('textbox').press('Enter');
  await expect(amount.getByRole('status')).toContainText(`Could not validate the expression. ${reason}`);
  await expect(page.getByText("Couldn't reach the server")).toHaveCount(0);
});

// The account API is a worker, so a transport failure is a post to it that throws.
const dropRequests = (page: Page, path: string) => page.evaluate(path => {
  const holder = window as unknown as { __drop?: string; __patched?: boolean; __asked?: number };
  holder.__asked = 0;
  holder.__drop = path;
  if (holder.__patched) return;
  holder.__patched = true;
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
    const message = args[0] as { path?: string };
    if (holder.__drop && message.path?.includes(holder.__drop)) { holder.__asked = (holder.__asked ?? 0) + 1; throw new Error('dropped'); }
    return (post as (...a: unknown[]) => void).apply(this, args);
  } as typeof post;
}, path);
/** How many requests the page has tried to send to the dropped path since dropRequests. */
const droppedRequests = (page: Page) => page.evaluate(() => (window as unknown as { __asked?: number }).__asked ?? 0);
const restoreRequests = (page: Page) => page.evaluate(() => { delete (window as unknown as { __drop?: string }).__drop; });

test('an unreachable server is named as such, and the palette can be retried', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /Transactions & rules/);
  await page.locator('[data-tour="rule:interestAccrued"]').click();
  const amount = page.locator('[data-tour="rule:interestAccrued:amount"]');
  await dropRequests(page, '/expression-');
  const unavailable = page.getByText("The palette is unavailable. Couldn't reach the server. Try again.");
  await amount.getByRole('button', { name: 'Insert' }).click();
  await expect(unavailable).toBeVisible();
  // While requests are still dropped, the retry asks the server again, fails again and the message stays.
  const before = await droppedRequests(page);
  expect(before).toBeGreaterThan(0);
  await page.getByRole('menuitem', { name: 'Retry the palette' }).click();
  await expect.poll(() => droppedRequests(page)).toBeGreaterThan(before);
  await expect(unavailable).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(amount.getByRole('button', { name: 'Insert' })).toBeFocused();
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await amount.getByRole('textbox').fill('account.principal');
  await amount.getByRole('textbox').press('Enter');
  await expect(amount.getByRole('status')).toContainText("Could not validate the expression. Couldn't reach the server. Try again.");
  await restoreRequests(page);
  await amount.getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: 'Retry the palette' }).click();
  await expect(page.getByRole('menuitem', { name: 'account.principal' })).toBeVisible();
  await expect(page.getByText(/The palette is unavailable/)).toHaveCount(0);
});

test('renaming a position follows its rules, expressions and labels, publishes and opens an account', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1');
  const positions = page.getByRole('table', { name: 'Positions' });
  await positions.getByRole('button', { name: 'Rename accrued' }).click();
  const name = page.getByLabel('New name for accrued');
  await name.fill('accrued_interest');
  await name.press('Enter');
  await expect(positions.getByLabel('Label of accrued_interest')).toHaveValue('Accrued interest');
  await goTo(page, /Transactions & rules/);
  await page.locator('[data-tour="rule:interestCapitalized"]').click();
  const amount = page.locator('[data-tour="rule:interestCapitalized:amount"]');
  await amount.getByRole('button', { name: 'Show as text' }).click();
  await expect(amount.getByRole('textbox')).toHaveValue('account.accrued_interest');
  await page.locator('[data-tour="studio:publish"]').click();
  await expect(page.getByRole('dialog').getByLabel('Note')).toHaveValue(/renamed position accrued to accrued_interest/);
  await page.getByRole('dialog').locator('[data-tour="studio:publish-confirm"]').click();
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();

  await page.locator('[data-tour="studio:open-account"]').click();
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

test('a refused rename names the problem and leaves the draft unchanged', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /^JSON/);
  const before = await jsonOf(page).innerText();
  await goTo(page, /Overview/);
  await page.getByRole('table', { name: 'Positions' }).getByRole('button', { name: 'Rename accrued' }).click();
  const name = page.getByLabel('New name for accrued');
  await name.fill('principal');
  await name.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Another position is named principal.' })).toBeVisible();
  await name.press('Escape');
  await goTo(page, /^JSON/);
  expect(await jsonOf(page).innerText()).toBe(before);
});

test('names, replay minimums and settings are edited in Overview', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1');
  const positions = page.getByRole('table', { name: 'Positions' });
  await positions.getByRole('button', { name: 'Add position' }).or(page.getByRole('button', { name: 'Add position' })).click();
  const minimum = positions.getByLabel('Replay minimum of position1');
  await minimum.fill('0.01');
  await minimum.press('Enter');
  const days = page.getByLabel('Max back-value days');
  await days.fill('30');
  await days.press('Tab');
  await goTo(page, /^JSON/);
  await expect(jsonOf(page)).toContainText('"position1": "0.01"');
  await expect(jsonOf(page)).toContainText('"max_back_value_days": 30');
  await goTo(page, /Overview/);
  // Only whole numbers are accepted: a minus sign is refused where it was typed and the setting stays.
  await days.fill('-5');
  await days.press('Tab');
  await expect(page.getByText('Enter a whole number.')).toBeVisible();
  await goTo(page, /^JSON/);
  await expect(jsonOf(page)).toContainText('"max_back_value_days": 30');
  await goTo(page, /Overview/);
  await days.fill('');
  await days.press('Tab');
  const version = page.getByLabel('Version', { exact: true });
  await version.fill('2');
  await version.press('Tab');
  await version.fill('');
  await version.press('Tab');
  await positions.getByRole('row').filter({ has: page.getByRole('button', { name: 'Rename position1' }) }).getByRole('button', { name: /More for row/ }).click();
  await page.getByRole('menuitem', { name: /Delete/ }).click();
  await expect(page.getByRole('button', { name: 'Rename position1' })).toHaveCount(0);
  await goTo(page, /^JSON/);
  await expect(jsonOf(page)).not.toContainText('max_back_value_days');
  await expect(jsonOf(page)).not.toContainText('"version"');
  await expect(jsonOf(page)).not.toContainText('position1');
});

test('a property rename reaches the presentation labels', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2');
  const properties = page.getByRole('table', { name: 'Properties' });
  await properties.getByRole('button', { name: 'Rename margin' }).click();
  const name = page.getByLabel('New name for margin');
  await name.fill('bonus_margin');
  await name.press('Enter');
  await expect(properties.getByLabel('Label of bonus_margin')).toBeVisible();
  await expect(properties.getByLabel('Label of margin')).toHaveCount(0);
});

test('a name the engine refuses is counted on Overview and listed in the problems', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1');
  const broken = await applyConfiguration(page, c => { c.positions[1] = c.positions[0]; });
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.locator('[data-tour="studio:nav:overview"]')).toContainText('problem');
  const problems = page.getByLabel('Problems');
  await expect(problems).toContainText(`Another position is named ${broken.positions[0]}.`);
  // The message also stands beside the name, and stays there while the name is being renamed.
  await goTo(page, /Overview/);
  const row = page.getByRole('table', { name: 'Positions' }).getByRole('row').nth(2);
  const message = row.locator('.field-error').first();
  await expect(message).toBeVisible();
  const text = await message.innerText();
  expect(text).toContain(`Another position is named ${broken.positions[0]}.`);
  await row.getByRole('button', { name: `Rename ${broken.positions[1]}` }).click();
  await expect(row.locator('.field-error').first()).toHaveText(text);
  await expect(page.locator('[data-tour="studio:publish"]')).toBeDisabled();
});

test('a month-end interest schedule and a savings constraint publish and read back', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /Schedules/);
  await page.getByLabel('Frequency of interest').selectOption({ label: 'Month end' });
  await publishDraft(page);
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:nav:schedules"]').click();
  await expect(page.getByLabel('Frequency of interest')).toHaveValue('MonthEnd');

  await openDraft(page, 'tiered-savings-v2', /Instalment/);
  await page.getByRole('button', { name: 'Add constraint' }).click();
  const table = page.getByRole('table', { name: 'Constraints' });
  await table.getByLabel('Name of constraint 2').fill('floor');
  await table.getByLabel('Name of constraint 2').press('Enter');
  await table.getByLabel('Message of constraint 2').fill('No overdraft');
  await table.getByLabel('Message of constraint 2').press('Enter');
  await table.getByRole('row').last().getByRole('button', { name: 'Show as text' }).click();
  await table.getByLabel('Rule of constraint 2').fill('account.balance >= 0');
  await table.getByLabel('Rule of constraint 2').press('Enter');
  await publishDraft(page);
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:nav:instalment"]').click();
  const published = page.getByRole('table', { name: 'Constraints' });
  await expect(published).toContainText('floor');
  await expect(published).toContainText('No overdraft');
  await expect(published.getByRole('row').filter({ hasText: 'floor' })).toContainText('Balance >= 0');
});

test('a new Account Type is named in Overview and an existing one cannot be renamed', async ({ page }) => {
  await page.goto('#/studio/account-types/new');
  await expect(page).toHaveURL(/#\/studio\/drafts\/[0-9a-f]+$/);
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('gold-saver');
  await name.press('Tab');
  await goTo(page, /^JSON/);
  await expect(jsonOf(page)).toContainText('"name": "gold-saver"');
  await openDraft(page, 'tiered-savings-v2');
  await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Identity' })).toContainText('tiered_savings');
});

test('renaming a transaction type follows the instalment and the presentation label without JSON', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /Transactions & rules/);
  const row = page.locator('[data-tour="transaction-type:redemption"]');
  await row.getByRole('button', { name: 'Rename redemption' }).click();
  const name = page.getByLabel('New name for redemption');
  await name.fill('repayment');
  await name.press('Enter');
  await expect(page.locator('[data-tour="transaction-type:repayment"]').getByLabel('Label of repayment')).toHaveValue('Repayment');
  await expect(page.getByLabel('Label of redemption')).toHaveCount(0);
  await goTo(page, /Instalment/);
  await expect(page.getByLabel('Posts', { exact: true })).toHaveValue('repayment');
});

test('a trigger cycle, and a type that is frozen and internal, are counted and marked where they are fixed', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2');
  let first = '';
  await applyConfiguration(page, c => {
    const [one, two] = c.transaction_types.map((type: { name: string }) => type.name);
    first = one;
    Object.assign(c.transaction_types[0], { frozen: true, internal: true });
    c.triggered_transactions = [
      { name: 'loopA', trigger: one, generated: two, amount_expression: '1' },
      { name: 'loopB', trigger: two, generated: one, amount_expression: '1' },
    ];
  });
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.locator('[data-tour="studio:nav:rules"]')).toContainText('problem');
  await goTo(page, /Transactions & rules/);
  await page.getByRole('button', { name: `Details of ${first}` }).click();
  const panel = page.getByRole('complementary', { name: `Transaction type ${first}` });
  await expect(panel.getByLabel('Internal')).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.getByText('cannot be both frozen and internal')).toBeVisible();
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.locator('[data-tour="rule:loopA"]').click();
  const rule = page.getByRole('complementary', { name: 'Rule loopA' });
  await expect(rule.getByText(/form a cycle/).first()).toBeVisible();
  // The cycle is a problem of the rule itself, so it stands in the field of the trigger that starts it.
  await expect(rule.locator('.studio-field').filter({ hasText: 'Trigger' }).locator('.field-error')).toContainText('form a cycle');
});

test('the header badge keeps the page-chrome style, not the Terms badge style', async ({ page }) => {
  await openDraft(page, 'tiered-savings-v2');
  const badge = page.locator('.studio-title .badge');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveCSS('border-radius', '5px');
  await expect(badge).toHaveCSS('font-weight', '740');
});
