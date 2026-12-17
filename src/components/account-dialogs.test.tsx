import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguredAccountDetail } from './configured-accounts';
import { fakeApi, fixture } from '../test/fake-api';
import { fill } from '../test/fill';
import card from '../test/fixtures/account-credit-card.json';
import mortgage from '../test/fixtures/account-live-mortgage.json';
import unfixable from '../test/fixtures/account-unfixable-mortgage.json';
import checking from '../test/fixtures/account-fresh-everyday-checking.json';

type Fixture = { record: { id: string; snapshot: { openedOn: string; businessDate?: string } } };
const apiFor = (account: Fixture, terms?: unknown) => fakeApi({
  'GET /accounts/{id}': ({ params }) => { expect(params.id).toBe(account.record.id); return fixture(account); },
  // The request engine/src/tests/ui_fixtures.rs made the terms for: as of the business date of a live account, else the opening date.
  'GET /accounts/{id}/terms': ({ params, query }) => {
    expect([params.id, query.get('asOf')]).toEqual([account.record.id, account.record.snapshot.businessDate ?? account.record.snapshot.openedOn]);
    return fixture(terms);
  },
});

/** The dialog an action opened, as the e2e `actionDialog` finds it: by the action's label. */
const dialogOf = async (title: string) => within(await screen.findByRole('dialog', { name: title }));

test('the summary reads the prefilled inputs before anything is typed', async () => {
  const user = userEvent.setup({ delay: null });
  render(<ConfiguredAccountDetail id="credit-card" api={apiFor(card)} />);
  await user.click(await screen.findByRole('button', { name: 'Payment' }));
  expect((await screen.findByRole('dialog', { name: 'Payment' })).textContent).toContain('Posts Payment on 2026-12-31.');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBe(0));
  await user.click(screen.getByRole('button', { name: 'Run day ends' }));
  // The target has no default, so the empty input asks for one.
  const run = await dialogOf('Run day ends');
  expect(screen.getByRole('dialog', { name: 'Run day ends' }).textContent).toContain('Choose a target date.');
  fill(run.getByLabelText('Run through'), '2026-12-31');
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Run day ends' }).textContent).toContain('The business date is already 2026-12-31.'));
});

// One fresh account of each distinct set of actions (engine/src/tests/ui_fixtures.rs), as the seeded accounts are opened.
const directory = new URL('../test/fixtures/', import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(name, directory), 'utf8'));
const fresh = readdirSync(directory).filter(name => name.startsWith('account-fresh-')).map(name => name.slice('account-fresh-'.length, -'.json'.length));

// The focus a dialog hands back to its button is a browser behaviour: e2e/credit-card.spec.ts checks it.
test.each(fresh)('every action of a fresh %s account opens a dialog', async name => {
  const user = userEvent.setup({ delay: null });
  const account = read(`account-fresh-${name}.json`);
  const terms = read(`terms-fresh-${name}.json`);
  for (const tab of ['', '/terms'] as const) {
    const where = `${name}${tab}`;
    const { unmount } = render(<ConfiguredAccountDetail id={account.record.id} section={tab ? 'terms' : undefined} api={apiFor(account, terms)} />);
    const title = await screen.findByRole('heading', { level: 1 });
    // The header actions, and on the Terms tab the ones in the Account terms panel head (not the ledger's trace menu).
    const names = Array.from(title.closest('header')!.querySelectorAll('.actions button')).map(button => button.textContent!);
    if (tab) {
      const terms = (await screen.findByRole('heading', { name: 'Account terms', level: 2 })).closest('section')!;
      await within(terms).findByRole('heading', { name: 'Account properties' });
      names.push(...Array.from(terms.querySelectorAll('.panel-head > button')).map(button => button.textContent!));
    }
    // A forecast account is a projection: its overview has no actions, and its Terms tab still has the override.
    if (tab || account.record.snapshot.mode !== 'forecast') expect(names.length, where).toBeGreaterThan(0);
    for (const label of names) {
      await user.click(screen.getAllByRole('button', { name: label })[0]);
      expect(await screen.findByRole('dialog', { name: label }), `${where} ${label}`).toBeVisible();
      // One dialog at a time (the e2e test's strict locator implied it).
      expect(screen.getAllByRole('dialog').length, `${where} ${label}`).toBe(1);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryAllByRole('dialog').length).toBe(0));
    }
    unmount();
  }
});

test('there are fresh accounts of more than two kinds', () => { expect(fresh.length).toBeGreaterThan(2); });

test('re-solving a live mortgage offers only future instalments', async () => {
  const user = userEvent.setup({ delay: null });
  render(<ConfiguredAccountDetail id={mortgage.record.id} api={apiFor(mortgage)} />);
  await user.click(await screen.findByRole('button', { name: 'Re-solve instalments' }));
  const dialog = await dialogOf('Re-solve instalments');
  expect(screen.getByRole('dialog', { name: 'Re-solve instalments' }).textContent).toContain('Posted instalments stay as they are.');
  await user.click(dialog.getByRole('button', { name: 'Fix an instalment' }));
  const options = Array.from(dialog.getByLabelText('Instalment 1').querySelectorAll('option')).map(option => option.textContent!);
  expect(options[0]).toBe('2027-01-15');
  expect(options.length).toBeGreaterThan(0);
  expect(options.every(date => date > '2026-12-31')).toBe(true);
});

test('the schedule address of an account without a schedule shows its default section', async () => {
  render(<ConfiguredAccountDetail id={checking.record.id} section="schedule" api={apiFor(checking)} />);
  expect((await screen.findByRole('link', { name: 'History' })).getAttribute('aria-current')).toBe('page');
  expect(screen.queryAllByRole('link', { name: /schedule/i }).length).toBe(0);
});

test('a live forecast cannot end on or before the business date', async () => {
  const user = userEvent.setup({ delay: null });
  render(<ConfiguredAccountDetail id={mortgage.record.id} api={apiFor(mortgage)} />);
  expect((await screen.findByText(/Business date 2026-12-31/)).textContent).toContain('Business date 2026-12-31');
  await user.click(screen.getByRole('button', { name: 'Run forecast' }));
  expect((await dialogOf('Run forecast')).getByLabelText('Forecast through').getAttribute('min')).toBe('2027-01-01');
});

// Separate from the engine test of the same rule: this is what the dialog shows. The account is of a type published
// with fixing off (engine/src/tests/ui_fixtures.rs), so its dialog has no fixes to choose.
test('a type without instalment fixing offers no fixing when it re-solves', async () => {
  const user = userEvent.setup({ delay: null });
  render(<ConfiguredAccountDetail id={unfixable.record.id} api={apiFor(unfixable)} />);
  expect(await screen.findByRole('heading', { name: 'Unfixable mortgage', level: 1 })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Re-solve instalments' }));
  const dialog = await dialogOf('Re-solve instalments');
  expect(dialog.getByRole('button', { name: 'Preview' })).toBeVisible();
  expect(dialog.queryAllByRole('button', { name: 'Fix an instalment' }).length).toBe(0);
});
