import { expect, resetWorkspace, test } from './fixtures';

const pieces = [
  { kind: 'identity', description: 'Every kind of piece.' },
  { kind: 'position', name: 'principal', label: 'Principal', unit: 'currency', replay_minimum: '0' },
  { kind: 'property', name: 'loan_amount', label: 'Loan amount', unit: 'currency' },
  { kind: 'property', name: 'fee_rate', label: 'Fee rate', unit: 'percent' },
  { kind: 'date', name: 'maturity', label: 'Maturity date' },
  { kind: 'rate', name: 'interest', effective: '2026-01-01', tiers: [{ from: '0', to: '10000', rate: '2.5' }, { from: '10000', to: '1000000000', rate: '3' }] },
  { kind: 'calendar', name: 'US' },
  { kind: 'schedule', name: 'monthly', frequency: 'Monthly', interval: '1', start: 'account.start_date + months(1)', end_type: 'EndDate', end: 'account.maturity', adjustment: 'NextBusinessDay', calendar: 'US' },
  { kind: 'transaction_type', name: 'disburse', label: 'Loan advance', rules: [['Credit', 'principal']] },
  { kind: 'transaction_type', name: 'repayment', label: 'Repayment', rules: [['Debit', 'principal']], maximum_precision: true },
  // The Studio offers only types that no rule or instalment posts as opening transactions and actions.
  { kind: 'transaction_type', name: 'advance', label: 'Advance', rules: [['Credit', 'principal']] },
  { kind: 'transaction_type', name: 'payment', label: 'Payment', rules: [['Debit', 'principal']] },
  { kind: 'rule', name: 'disburse', schedule: 'monthly', timing: 'StartOfDay', transaction_type: 'disburse', amount: 'account.loan_amount' },
  { kind: 'trigger', name: 'fee', trigger: 'disburse', generated: 'repayment', amount: 'transaction.amount * account.fee_rate' },
  { kind: 'constraint', name: 'covered', expression: 'account.principal >= 0', reason: 'Overpaid' },
  { kind: 'instalment', schedule: 'monthly', transaction_type: 'repayment', solve_for_zero_position: 'principal', solve_for_date: 'maturity', timing: 'EndOfDay' },
  { kind: 'field', id: 'loan_amount', label: 'Loan amount', type: 'decimal', unit: 'currency', required: true, min: '1' },
  { kind: 'field', id: 'fee_percent', label: 'Fee', type: 'decimal', unit: 'percent', default: '1' },
  { kind: 'field', id: 'term_months', label: 'Term', type: 'integer', unit: 'months', default: '12' },
  { kind: 'source', target: 'property:loan_amount', value: { source: 'field', field: 'loan_amount' } },
  { kind: 'source', target: 'property:fee_rate', value: { source: 'percent', of: { source: 'field', field: 'fee_percent' } } },
  { kind: 'source', target: 'date:maturity', value: { source: 'date_offset', from: { source: 'opened_on' }, months: { source: 'field', field: 'term_months' } } },
  { kind: 'opening_transaction', transaction_type: 'advance', amount: { source: 'field', field: 'loan_amount' } },
  { kind: 'opening_step', step: { kind: 'solve', from: { source: 'opened_on' }, adjust_final: true } },
  { kind: 'overview', featured_positions: ['principal'], summary_position: 'principal', summary_instalment_label: 'Monthly payment' },
  { kind: 'action', id: 'day_end', action: 'advance', label: 'Run day ends' },
  { kind: 'action', id: 'pay', action: 'post', label: 'Pay', transaction_type: 'payment' },
  { kind: 'schedule_view', fixable: true },
];

test('every kind of piece plays through the real Studio controls', async ({ page }) => {
  test.setTimeout(180_000);
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  await page.evaluate(() => localStorage.setItem('tour.debug', '1'));
  await page.locator('[data-tour="studio:new"]').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\/([^/]+)/);
  // A tour run's draft is named at the start; a blank draft is named here, so that it can describe.
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('play_all');
  await page.keyboard.press('Enter');
  const draftId = /#\/studio\/drafts\/([^/?]+)/.exec(page.url())![1];
  const held = await page.evaluate(async ({ draftId, pieces }) => {
    const play = (window as unknown as { __tourPlay: { playPieces(step: unknown, options: unknown): Promise<void>; held(pieces: unknown[], id: string): boolean[] } }).__tourPlay;
    await play.playPieces({ id: 'all', screen: 'studio:overview', anchor: 'x', text: '', build: pieces }, { draftId, reducedMotion: true });
    return play.held(pieces, draftId);
  }, { draftId, pieces });
  expect(held).toEqual(pieces.map(() => true));
});

test('a studio tour starts a draft, ticks its checklist from Next and moves on by itself', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: /^Start Build/ }).first().click();
  await expect(page).toHaveURL(/#\/studio\/drafts\/[^/]+/);
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await expect(card).toContainText('1 of');
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('2 of');
  // Playing the step's pieces ticks them and moves on by itself.
  await expect(card.getByRole('list', { name: 'What this step adds' }).getByRole('listitem').first()).toBeVisible();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('3 of');
  await expect(page.locator('[data-tour="studio:identity:description"]')).toHaveValue(/savings account/);
});

test('Back from an unfinished build step to a finished one stays there', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: /^Start Build/ }).first().click();
  const card = page.getByRole('complementary', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('2 of');
  await card.getByRole('button', { name: 'Next' }).click();
  // Step 2 completed and the tour moved on to step 3, whose pieces are not built yet.
  await expect(card).toContainText('3 of');
  await card.getByRole('button', { name: 'Back' }).click();
  await expect(card).toContainText('2 of');
  await page.waitForTimeout(1500);
  await expect(card).toContainText('2 of');
});

test('on a narrow screen a section change plays on the section picker the screen shows', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await resetWorkspace(page);
  await page.goto('#/studio/account-types');
  await page.evaluate(() => localStorage.setItem('tour.debug', '1'));
  await page.locator('[data-tour="studio:new"]').click();
  await expect(page).toHaveURL(/#\/studio\/drafts\/([^/]+)/);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('play_narrow');
  await page.keyboard.press('Enter');
  const draftId = /#\/studio\/drafts\/([^/?]+)/.exec(page.url())![1];
  const picker = page.getByLabel('Section', { exact: true });
  await expect(picker).toBeVisible();
  // The pointer's every stop, and where the picker is: the play must point at it, not at the hidden section list.
  const result = await page.evaluate(async ({ draftId }) => {
    const stops: string[] = [];
    new MutationObserver(records => {
      for (const record of records) {
        const nodes = record.type === 'childList' ? Array.from(record.addedNodes) : [record.target];
        for (const node of nodes) if (node instanceof HTMLElement && node.classList.contains('tour-pointer')) stops.push(node.style.transform);
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    const pickerBox = document.querySelector('select.studio-nav-select')!.getBoundingClientRect();
    const play = (window as unknown as { __tourPlay: { playPieces(step: unknown, options: unknown): Promise<void> } }).__tourPlay;
    await play.playPieces({ id: 'narrow', screen: 'studio:overview', anchor: 'x', text: '',
      build: [{ kind: 'transaction_type', name: 'deposit', label: 'Deposit', rules: [] }] }, { draftId, reducedMotion: false });
    const points = stops.map(stop => (/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(stop) ?? []).slice(1).map(Number));
    return { points, picker: [pickerBox.left + pickerBox.width / 2, pickerBox.top + pickerBox.height / 2] };
  }, { draftId });
  await expect(page).toHaveURL(/\/rules$/);
  await expect(picker).toHaveValue('rules');
  // Never the hidden list's link, whose box is empty at the top left corner; once, the picker's centre.
  expect(result.points.filter(([x, y]) => x === 0 && y === 0)).toEqual([]);
  expect(result.points.some(([x, y]) => Math.abs(x - result.picker[0]) < 1 && Math.abs(y - result.picker[1]) < 1)).toBe(true);
});
