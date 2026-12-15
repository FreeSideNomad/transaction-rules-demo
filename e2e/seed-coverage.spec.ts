import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, panel, resetWorkspace, test } from './fixtures';

const read = <T,>(file: string): T => JSON.parse(readFileSync('engine/fixtures/' + file, 'utf8')) as T;
const account = (name: string, dir = '') => ({
  id: read<{ id: string }>(dir + name + '.seed.json').id,
  accountType: read<AccountType>(dir + name + '.json'),
  presentation: read<Presentation>(dir + name + '.presentation.json'),
});
type AccountType = { transaction_types: { name: string; internal: boolean }[] };
type Presentation = { transaction_types: Record<string, { label: string }> };

// Every transaction type of these two sample accounts has a posting in their 2026 history
// (engine/src/tests/coverage.rs proves it for all accounts). Here the ledger the user sees
// shows a row for each type, by its presentation label.
const cases = [account('credit-card'), account('01-everyday-checking', 'catalog/')];

test.beforeEach(({ page }) => resetWorkspace(page));

for (const { id, accountType, presentation } of cases) {
  test(`${id} shows a posting of every transaction type`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'one engine is enough for a seed check');
    await page.goto(`#/accounts/detail/${id}`);
    const shown = await ledgerLabels(page);
    expect(labelsOf(accountType, presentation).filter(label => !shown.has(label)), 'labels with no ledger row').toEqual([]);
  });
}

/** The label of each transaction type the engine stores. Internal types never get a posting. */
function labelsOf(accountType: AccountType, presentation: Presentation) {
  return accountType.transaction_types.filter(type => !type.internal).map(type => presentation.transaction_types[type.name].label);
}

/** The labels of all the ledger's rows, on every page, with accruals shown and no position traced. */
async function ledgerLabels(page: Page) {
  const history = panel(page, 'Posting history');
  // A trace hides the rows that do not move the traced position, and accruals have their own toggle.
  await history.getByRole('button', { name: /Trace positions/ }).click();
  for (const item of await page.getByRole('menuitemcheckbox').all()) {
    if (await item.getAttribute('aria-checked') === 'true') await item.click();
  }
  await page.keyboard.press('Escape');
  const accruals = history.getByLabel('Show accruals');
  if (await accruals.count()) await accruals.check();

  const shown = new Set<string>();
  const next = history.getByRole('button', { name: 'Next' });
  for (;;) {
    // The label is the Posting cell's first text node, before its "Triggered postings" disclosure.
    const labels = await history.locator('tbody tr').evaluateAll(rows => {
      const column = [...rows[0].closest('table')!.querySelectorAll('th')].findIndex(heading => heading.textContent === 'Posting');
      return rows.map(row => row.children[column].firstChild?.textContent ?? '');
    });
    labels.forEach(label => shown.add(label));
    if (!(await next.count()) || !(await next.isEnabled())) return shown;
    await next.click();
  }
}
