import { expect, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguredAccountDetail } from './configured-accounts';
import { fakeApi, fixture } from '../test/fake-api';
import savings from '../test/fixtures/account-savings-history.json';
import terms from '../test/fixtures/terms-savings-history.json';

const api = fakeApi({
  'GET /accounts/{id}': ({ params }) => { expect(params.id).toBe(savings.record.id); return fixture(savings); },
  'GET /accounts/{id}/terms': ({ params, query }) => {
    expect([params.id, query.get('asOf')]).toEqual([savings.record.id, '2026-01-12']);
    return fixture(terms);
  },
});

/** The panel a heading names, as the e2e `panel()` helper finds it. */
const panel = async (name: string) => within((await screen.findByRole('heading', { name, level: 2 })).closest('section')!);
const dayRows = (ledger: ReturnType<typeof within>) => ledger.getAllByRole('row').slice(1).map((row: HTMLElement) => row.textContent!);
const ordinaryRows = (ledger: ReturnType<typeof within>) => dayRows(ledger).filter((row: string) => !row.includes('Daily interest'));

test('savings shows its actions, ledger columns and filters without changing the totals', async () => {
  const user = userEvent.setup({ delay: null });
  const { container } = render(<ConfiguredAccountDetail id={savings.record.id} api={api} />);
  const ledger = await panel('Posting history');
  const header = within(container.querySelector('header.page-title')!);
  expect(header.getAllByRole('button').map(button => button.textContent)).toEqual(['Deposit', 'Withdraw', 'Run day ends']);
  expect(ledger.getAllByRole('columnheader').map(cell => cell.textContent))
    .toEqual(['Value date', 'Action date', 'Posting', 'Origin', 'Amount', 'Running Balance']);
  const interest = () => ledger.queryAllByRole('cell', { name: 'Daily interest' });
  expect(ledger.getAllByRole('cell', { name: 'Deposit' }).length).toBeGreaterThan(0);
  expect(interest().length).toBe(0);

  const metrics = container.querySelector('.metrics')!;
  const totals = metrics.textContent;
  const rows = ordinaryRows(ledger);
  await user.click(ledger.getByLabelText('Show accruals'));
  expect(interest().length).toBeGreaterThan(0);
  await user.click(ledger.getByLabelText('External'));
  expect(ledger.queryAllByRole('cell', { name: 'Deposit' }).length).toBe(0);
  expect(metrics.textContent).toBe(totals);
  await user.click(ledger.getByLabelText('External'));
  await user.click(ledger.getByLabelText('Show accruals'));
  expect(ordinaryRows(ledger)).toEqual(rows);
  for (const origin of ['External', 'Engine', 'Adjustment']) await user.click(ledger.getByLabelText(origin));
  expect(ledger.getByText('No postings match the filters.')).toBeVisible();
});

test('the Terms tab of savings has its own and the account override actions', async () => {
  render(<ConfiguredAccountDetail id={savings.record.id} section="terms" api={api} />);
  const terms = await panel('Account terms');
  await terms.findByRole('heading', { name: 'Account properties' });
  const head = terms.getByRole('heading', { name: 'Account terms', level: 2 }).closest('.panel-head')!;
  expect(within(head as HTMLElement).getAllByRole('button').map(button => button.textContent)).toEqual(['Change margin', 'Account override']);
});

test('tracing a position shows the accruals that move it', async () => {
  const user = userEvent.setup({ delay: null });
  render(<ConfiguredAccountDetail id={savings.record.id} api={api} />);
  const ledger = await panel('Posting history');
  const interest = () => ledger.queryAllByRole('cell', { name: 'Daily interest' });
  expect(ledger.getByLabelText('Show accruals')).not.toBeChecked();
  expect(interest().length).toBe(0);

  const trace = async (position: string) => {
    await user.click(ledger.getByRole('button', { name: /^Trace positions/ }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: position }));
    await user.keyboard('{Escape}');
  };
  await trace('Interest earned');
  expect(await ledger.findByRole('columnheader', { name: 'Running Interest earned' })).toBeVisible();
  expect(interest().length).toBeGreaterThan(0);
  // Only the rows the trace needs: the toggle still says off.
  expect(ledger.getByLabelText('Show accruals')).not.toBeChecked();
  // The origin filter still decides about them.
  await user.click(ledger.getByLabelText('Engine'));
  expect(interest().length).toBe(0);
  await user.click(ledger.getByLabelText('Engine'));

  await trace('Interest earned');
  await waitFor(() => expect(interest().length).toBe(0));
});

test('an account names its currency once, in its header, and its amounts carry no code', async () => {
  const { container } = render(<ConfiguredAccountDetail id={savings.record.id} api={api} />);
  const ledger = await panel('Posting history');
  expect(container.querySelector('header.page-title')).toHaveTextContent(savings.record.snapshot.currency);
  const metrics = container.querySelector('.metrics')!;
  expect(metrics.textContent).toMatch(/\d\.\d\d/);
  expect(metrics.textContent).not.toContain(savings.record.snapshot.currency);
  const cells = ledger.getAllByRole('cell').map(cell => cell.textContent ?? '');
  expect(cells.some(text => /^-?[\d,]+\.\d\d/.test(text))).toBe(true);
  expect(cells.filter(text => text.includes(savings.record.snapshot.currency))).toEqual([]);
});
