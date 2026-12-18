import type { Locator, Page } from '@playwright/test';
import { actionDialog, expect, panel, resetWorkspace, runInDialog, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

const tiles = (page: Page) => page.locator('.metrics section strong.money');

// One line, no overflow, right-aligned and unbroken, whatever the text inside.
async function expectOneLineTile(page: Page, index: number) {
  const box = await tiles(page).nth(index).evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      textAlign: style.textAlign,
      whiteSpace: style.whiteSpace,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2,
    };
  });
  expect(box.textAlign).toBe('right');
  expect(box.whiteSpace).toBe('nowrap');
  expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
  expect(box.height).toBeLessThan(1.6 * box.lineHeight);
}

const metric = (page: Page, name: string) => page.locator('.metrics section').filter({ hasText: name }).locator('strong');

test('the revolving card names its currency once and shows its figures as right-aligned amounts, takes a payment through a dialog that traps focus and shows a refusal, lists what the payment triggered, keeps it after a reload and runs day ends', async ({ page }) => {
  // The accounts list right-aligns its amounts as tabular figures.
  await page.goto('#/accounts');
  const cell = page.locator('tr').filter({ hasText: 'Revolving card' }).first().locator('td.numeric').first();
  await expect(cell).toBeVisible();
  expect(((await cell.textContent()) ?? '')).toMatch(/^USD\s/);
  const style = await cell.evaluate((el) => ({ align: getComputedStyle(el).textAlign, variant: getComputedStyle(el).fontVariantNumeric }));
  expect(style.align).toBe('right');
  expect(style.variant).toContain('tabular-nums');

  await page.goto('#/accounts/credit-card');
  await expect(page.getByRole('heading', { name: 'Revolving card', level: 1, exact: true })).toBeVisible();
  await expect(page.getByText('Revolving credit card · USD · Business date 2026-12-31')).toBeVisible();
  await expect(metric(page, 'Purchases')).toHaveText('842.46');
  await expect(metric(page, 'Cash advances')).toHaveText('0.00');
  await expect(page.locator('header.page-title').getByRole('button')).toHaveText([
    'Purchase', 'Cash advance', 'Balance transfer', 'Payment', 'Run day ends',
  ]);
  // The overview tiles show amounts without a code, on one right-aligned line: the header above names the currency once.
  const count = await tiles(page).count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const text = ((await tiles(page).nth(i).textContent()) ?? '').replace(/ /g, ' ');
    expect(text).toMatch(/^-?[\d,]+\.\d{2,6}$/);
    await expectOneLineTile(page, i);
  }
  // The history right-aligns its amounts and shows no dollar sign.
  const history = panel(page, 'Posting history');
  await expect(history).toBeVisible();
  const header = history.locator('th.numeric').first();
  await expect(header).toBeVisible();
  expect(await header.evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
  const cells = history.locator('td.numeric');
  expect(await cells.count()).toBeGreaterThan(0);
  expect(await cells.first().evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
  await expect(page.locator('body')).not.toContainText(/\$\d/);

  // The payment dialog traps focus and hands it back.
  const opener = page.getByRole('button', { name: 'Payment', exact: true });
  await opener.click();
  const dialog = actionDialog(page, 'Payment');
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  // A header action of another kind hands focus back the same way (the component test only checks that each action opens).
  const dayEnds = page.getByRole('button', { name: 'Run day ends', exact: true });
  await dayEnds.click();
  await expect(actionDialog(page, 'Run day ends')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(actionDialog(page, 'Run day ends')).toHaveCount(0);
  await expect(dayEnds).toBeFocused();

  // A post the server refuses shows its error inside the dialog, which stays open.
  await opener.click();
  await dialog.getByLabel('Amount', { exact: true }).fill('100');
  await dialog.getByLabel('Value date').fill('2020-01-01'); // before the account opened
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Value date').fill('2026-12-31');
  await expect(dialog).toContainText('Posts Payment of');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  // The payment clears no interest, fees or cash advances, so all 100 goes to purchases.
  await expect(metric(page, 'Purchases')).toHaveText('742.46');

  // A year of history fills many pages: trace only the payment, so that the ledger lists payments and
  // what they triggered, and go to the last page, where the new payment is.
  await traceOnly(page, 'Payment to allocate');
  await lastPage(page);
  const payment = history.locator('tbody tr').filter({ hasText: 'Triggered postings (5)' }).last();
  await expect(payment).toContainText('2026-12-31');
  await payment.getByText('Triggered postings (5)').click();
  await expect(payment.locator('li')).toHaveText([
    'Payment to billed interest 0.00',
    'Payment to fees 0.00',
    'Payment to cash advances 0.00',
    'Payment to purchases 100.00 · Payment to allocate, Purchases',
    'Payment to balance transfers 0.00',
  ]);
  await expect(history.locator('tbody tr').filter({ hasText: 'Triggered by Payment' }).last()).toContainText('Payment to purchases');

  await page.reload();
  await expect(metric(page, 'Purchases')).toHaveText('742.46');

  // Run day ends goes through a dialog that says what it will run, and runs without a preview.
  await page.getByRole('button', { name: 'Run day ends', exact: true }).click();
  const run = actionDialog(page, 'Run day ends');
  await run.getByLabel('Run through').fill('2027-01-02');
  await expect(run).toContainText(/Runs day ends from \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \(2 days\)/);
  await run.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(run).toHaveCount(0);
  await expect(page.getByText(/Business date 2027-01-02/)).toBeVisible();

  // A 15-digit negative amount stays on one line, also on a phone.
  await tiles(page).first().evaluate((el) => { el.textContent = 'USD -999,999,999,999,999.00'; });
  await expectOneLineTile(page, 0);
  await page.setViewportSize({ width: 375, height: 812 });
  await expectOneLineTile(page, 0);
});

/** Leaves only the named position traced in the ledger. */
async function traceOnly(page: Page, name: string) {
  const history = panel(page, 'Posting history');
  await history.getByRole('button', { name: /Trace positions/ }).click();
  for (const item of await page.getByRole('menuitemcheckbox').all()) {
    const wanted = (await item.textContent())?.trim() === name;
    if (wanted !== (await item.getAttribute('aria-checked') === 'true')) await item.click();
  }
  await page.keyboard.press('Escape');
}

async function lastPage(page: Page) {
  const next = panel(page, 'Posting history').getByRole('button', { name: 'Next' });
  while (await next.isEnabled()) await next.click();
}

async function applyAction(page: Page, button: string, primary: string, fill: (dialog: Locator) => Promise<void>) {
  await runInDialog(page, button, primary, async dialog => {
    await fill(dialog);
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  });
}

const runDayEnds = (page: Page, through: string) => applyAction(page, 'Run day ends', 'Run', async dialog => {
  await dialog.getByLabel('Run through').fill(through);
});

const pay = (page: Page, amount: string, date: string) => applyAction(page, 'Payment', 'Post', async dialog => {
  await dialog.getByLabel('Amount', { exact: true }).fill(amount);
  await dialog.getByLabel('Value date').fill(date);
});

const ledgerRow = (page: Page, text: string | RegExp) => panel(page, 'Posting history').locator('tbody tr').filter({ hasText: text });

// The ledger shows 20 rows a page, oldest first: step on to the page that holds the row.
async function findRow(page: Page, text: string | RegExp) {
  const history = panel(page, 'Posting history');
  const next = history.getByRole('button', { name: 'Next' });
  for (let step = 0; step < 40; step += 1) {
    if (await ledgerRow(page, text).count()) return ledgerRow(page, text).first();
    if (!await next.isEnabled()) break;
    await next.click();
  }
  throw new Error('no ledger row with ' + String(text));
}

// Separate: the journey above pays the card and runs its day ends, which would change the January statement this compares with the untouched twin.
test('a late-fee waiver on one card shows up when it is compared with its twin', async ({ page }) => {
  // 0. Over 2026 the card paid the statements of January and June in full, in February and July, and so owes no interest on
  // purchases for those cycles (the grace period), while the twin paid part each time and was billed.
  // Accruals are hidden by default; the billing rows are the engine's.
  await page.goto('#/accounts/credit-card');
  await traceOnly(page, 'Billed interest');
  await findRow(page, /2026-03-31.*Purchase interest billed/);
  await expect(ledgerRow(page, /2026-02-28.*Purchase interest billed/)).toHaveCount(0);
  await page.goto('#/accounts/credit-card-twin');
  await traceOnly(page, 'Billed interest');
  await findRow(page, /2026-02-28.*Purchase interest billed/);

  // 1. Waive the late fee on the card only. The engine refuses account rules that start before the
  // business date, so the waiver starts on the card's business date, 2026-12-31.
  await page.goto('#/accounts/credit-card/terms');
  await page.getByRole('button', { name: 'Account override', exact: true }).click();
  const dialog = actionDialog(page, 'Account override');
  await dialog.getByLabel('Override type').selectOption({ label: 'Change posting rule' });
  await dialog.locator('select').filter({ has: page.getByRole('option', { name: 'late_fee · Scheduled posting' }) }).selectOption({ label: 'late_fee · Scheduled posting' });
  await dialog.getByLabel('Rule change').selectOption({ label: 'Suppress rule' });
  await dialog.getByLabel('Effective from').fill('2026-12-31');
  await dialog.getByLabel('Ends before (optional)').fill('2027-02-01');
  await expect(dialog).toContainText('From 2026-12-31 to 2027-02-01 (exclusive).');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Preview' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel(page, 'Override applied')).toBeVisible();
  const overrides = panel(page, 'Account terms').locator('section.term-section').filter({ has: page.getByRole('heading', { name: /^Overrides/ }) });
  await expect(overrides.getByRole('heading', { name: 'Overrides (1)', level: 3 })).toBeVisible();
  const waiver = overrides.locator('.term-row').filter({ hasText: 'Late fee' });
  await expect(waiver).toHaveCount(1);
  await expect(waiver).toContainText('2026-12-31 to 2027-02-01 (exclusive)');
  await expect(waiver.locator('.term-badge')).toHaveText(['Scheduled transaction', 'In effect']);

  // 2. Both cards run to 2027-02-01. Neither pays in January, so both owe a late fee on 2027-01-15.
  for (const id of ['credit-card', 'credit-card-twin']) {
    await page.goto('#/accounts/' + id);
    await runDayEnds(page, '2027-02-01');
  }

  // The waived card has no late fee on 2027-01-15; the twin charged $35.00.
  await page.goto('#/accounts/credit-card');
  await expect(ledgerRow(page, /2027-01-15.*Late fee/)).toHaveCount(0);
  await page.goto('#/accounts/credit-card-twin');
  await expect(await findRow(page, /2027-01-15.*Late fee/)).toContainText('35.00');

  // 3. Compare, from the card.
  await page.goto('#/accounts/credit-card');
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await page.getByLabel('Compare with').selectOption({ label: 'Revolving card · twin' });
  await expect(page).toHaveURL(/#\/accounts\/detail\/credit-card\/compare\?with=credit-card-twin$/);
  await expectComparison(page);

  // 4. A reload keeps the choice and the numbers.
  await page.reload();
  await expectComparison(page);
});

// The figures here are the ones the app showed. Both cards are at 2027-02-01.
async function expectComparison(page: Page) {
  const compare = panel(page, 'Compare');
  await expect(compare.getByLabel('Compare with')).toHaveValue('credit-card-twin');
  await expect(compare.getByRole('table', { name: /^Positions on/ })).toBeVisible();
  await expect(compare.getByText('The accounts are at different business dates')).toHaveCount(0);

  const positions = compare.getByRole('table', { name: /^Positions on/ });
  await expect(positions.getByRole('columnheader')).toHaveText(['Position', 'Revolving card', 'Revolving card · twin', 'Difference']);
  await expect(positions.getByRole('row').filter({ hasText: 'Fees' }).getByRole('cell'))
    .toHaveText(['USD 0.00', 'USD 35.00', 'USD +35.00 more on Revolving card · twin']);

  // The waiver is the card's only override.
  const overrides = compare.getByRole('table', { name: 'Account overrides by account' });
  await expect(overrides.getByRole('row')).toHaveCount(2);
  const waiver = overrides.getByRole('row').filter({ hasText: 'late_fee' });
  await expect(waiver.getByRole('rowheader')).toHaveText('late_fee · Scheduled posting');
  await expect(waiver.getByRole('cell')).toHaveText(['2026-12-31 to 2027-02-01', 'Revolving card']);

  // The twin's January late fee is among the postings only one card has.
  const postings = compare.getByRole('table', { name: 'Postings that only one account has' });
  await expect(postings.getByRole('row').filter({ hasText: '2027-01-15' }).filter({ hasText: 'Late fee' }).getByRole('cell'))
    .toHaveText(['2027-01-15', 'Late fee', 'USD 35.00', 'Revolving card · twin']);
}
