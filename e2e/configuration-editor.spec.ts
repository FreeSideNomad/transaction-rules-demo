import type { Page } from '@playwright/test';
import { confirmOpening, expect, openDraft, publishDraft, resetWorkspace, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const sections = (page: Page) => page.getByRole('navigation', { name: 'Draft sections' });
const goTo = (page: Page, name: RegExp) => sections(page).getByRole('link', { name }).click();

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

test('an unreachable server is named as such, the palette can be retried, and then an expression is built from the Insert menu, validated and broken', async ({ page }) => {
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
  await page.keyboard.press('Escape');

  // With the server back, an expression is built from the Insert menu, validated, then broken.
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
  await page.locator('[data-tour="studio:panel:close"]').click();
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
  await expect(page.locator('.metrics section').filter({ hasText: 'Accrued interest' }).locator('strong')).toHaveText('0.00');
  await confirmOpening(page);
  await expect(page.getByText('Fixed-rate mortgage · revision 2')).toBeVisible();
  // The account opens and shows its solved schedule under the renamed position.
  await expect(page.getByRole('heading', { name: 'Instalment schedule' })).toBeVisible();
  await expect(page.getByText('1,104.76', { exact: true }).first()).toBeVisible();
});

test('a month-end interest schedule and a savings constraint publish and read back', async ({ page }) => {
  await openDraft(page, 'fixed-mortgage-v1', /Schedules/);
  await page.getByRole('button', { name: 'Details of interest' }).click();
  const schedule = page.getByRole('dialog', { name: 'Schedule interest' });
  await schedule.getByLabel('Frequency').selectOption({ label: 'Month end' });
  await schedule.getByRole('button', { name: 'Close' }).click();
  await publishDraft(page);
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:nav:schedules"]').click();
  await expect(page.locator('[data-tour="schedule:interest"]')).toContainText('Month end');

  await openDraft(page, 'tiered-savings-v2', /Instalment/);
  await page.getByRole('button', { name: 'Add constraint' }).click();
  const table = page.getByRole('table', { name: 'Constraints' });
  await table.getByLabel('Name of constraint 2').fill('floor');
  await table.getByLabel('Name of constraint 2').press('Enter');
  await table.getByLabel('Message of constraint 2').fill('No overdraft');
  await table.getByLabel('Message of constraint 2').press('Enter');
  await table.getByRole('button', { name: 'Details of constraint 2' }).click();
  const constraint = page.getByRole('dialog', { name: 'Constraint floor' });
  await constraint.getByRole('button', { name: 'Show as text' }).click();
  await constraint.getByLabel('Rule of constraint 2').fill('account.balance >= 0');
  await constraint.getByLabel('Rule of constraint 2').press('Enter');
  await constraint.getByRole('button', { name: 'Close' }).click();
  await publishDraft(page);
  await expect(page.getByText('Revision 2', { exact: true })).toBeVisible();
  await page.locator('[data-tour="studio:nav:instalment"]').click();
  const published = page.getByRole('table', { name: 'Constraints' });
  await expect(published).toContainText('floor');
  await expect(published).toContainText('No overdraft');
  await expect(published.getByRole('row').filter({ hasText: 'floor' })).toContainText('Balance >= 0');
});

