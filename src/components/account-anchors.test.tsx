import { expect, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfiguredAccountDetail, OpenConfiguredAccount } from './configured-accounts';
import { fakeApi, fixture, problem } from '../test/fake-api';
import tieredSavings from '../test/fixtures/account-type-tiered-savings-v2.json';
import preview from '../test/fixtures/preview-opening-tiered-savings-v2.json';
import opened from '../test/fixtures/opened-tiered-savings-v2.json';
import account from '../test/fixtures/account-tiered-savings-v2.json';
import refused from '../test/fixtures/withdrawal-refused.json';

const at = (key: string) => screen.findByTestId(key);

test('the open account page carries its anchors', async () => {
  const user = userEvent.setup({ delay: null });
  const api = fakeApi({
    'GET /account-type-revisions/{revision}': () => fixture(tieredSavings),
    // The request engine/src/tests/ui_fixtures.rs made for this fixture.
    'POST /account-opening-previews': ({ body }) => {
      expect(body).toEqual({ productRevision: 'tiered-savings-v2',
        form: { mode: 'live', opened_on: '2026-12-01', currency: 'USD', values: { initial_deposit: '100', margin_percent: '0' } } });
      return fixture(preview);
    },
    'POST /accounts': ({ body }) => {
      expect(body).toEqual({ label: 'Anchors', previewId: preview.id });
      return fixture(opened);
    },
  });
  const { container } = render(<OpenConfiguredAccount revision="tiered-savings-v2" api={api} />);
  await screen.findByLabelText('Account name');
  expect(container.querySelector('select[name="mode"]')).toBeVisible();
  await user.type(screen.getByLabelText('Account name'), 'Anchors');
  await user.clear(screen.getByLabelText('Opening date'));
  await user.type(screen.getByLabelText('Opening date'), '2026-12-01');
  await user.type(screen.getAllByLabelText(/deposit/i)[0], '100');
  await user.click(await at('opening:review'));
  expect(await at('opening:confirm')).toBeVisible();
  // As e2e/fixtures.ts confirmOpening does: the page's button, then the dialog's.
  await user.click(screen.getByRole('button', { name: 'Open account' }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Open account' })).getByRole('button', { name: 'Open account' }));
  await waitFor(() => expect(window.location.hash).toBe('#/accounts/detail/' + opened.id));
});

test('the action dialog carries its anchors', async () => {
  const user = userEvent.setup({ delay: null });
  const api = fakeApi({
    'GET /accounts/{id}': () => fixture(account),
    // The request engine/src/tests/ui_fixtures.rs made for this fixture.
    'POST /accounts/{id}/previews': ({ params, headers, body }) => {
      expect([params.id, headers.get('if-match'), body]).toEqual([opened.id, '"1"',
        { action: { kind: 'post', transaction_type: 'withdrawal', amount: '99999999', value_date: '2026-12-01' } }]);
      return problem(422, refused);
    },
  });
  render(<ConfiguredAccountDetail id={opened.id} api={api} />);
  await user.click(await at('action:withdraw'));
  const dialog = within(await at('dialog'));
  await user.type(dialog.getAllByLabelText(/amount/i)[0], '99999999');
  await user.click(await at('dialog:preview'));
  expect(await at('dialog:error')).toBeVisible();
  expect(await at('dialog:error')).toHaveTextContent(refused.detail);
});

test('the account screen carries tour anchors', async () => {
  const user = userEvent.setup({ delay: null });
  render(<ConfiguredAccountDetail id={opened.id} api={fakeApi({ 'GET /accounts/{id}': () => fixture(account) })} />);
  for (const key of ['positions', 'position:balance', 'action:deposit', 'nav:terms', 'ledger']) expect(await at(key)).toBeVisible();
  await user.click(await at('action:deposit'));
  expect(await at('dialog')).toBeVisible();
  expect(await at('dialog:preview')).toBeVisible();
  expect(await at('dialog:apply')).toBeVisible();
});
