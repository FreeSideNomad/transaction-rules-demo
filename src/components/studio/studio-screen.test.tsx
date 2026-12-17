import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { setSampleDelay } from './hooks/use-sample-account';
import { seeded, studioWith } from '../../test/studio-more';
import payIn from '../../test/fixtures/describe-tiered-savings-v2-pay-in.json';
import payInAccruedFirst from '../../test/fixtures/describe-tiered-savings-v2-pay-in-accrued-first.json';
import sampleSavings from '../../test/fixtures/sample-tiered-savings-v2-pay-in-accrued-first.json';
import sampleMortgage from '../../test/fixtures/sample-fixed-mortgage-v1.json';

type Json = Record<string, any>;
const user = () => userEvent.setup({ delay: null });
// The sample account is opened on the local date, so the requests (and their engine fixtures) are made for this day.
afterEach(() => setSystemTime());
const today = () => { setSystemTime(new Date(2026, 11, 17, 12)); setSampleDelay(0); };

/** Opens the edit draft of a revision and goes to its Account screen section through the nav. */
async function openScreen(u: ReturnType<typeof user>, revision: string, api: ReturnType<typeof studioWith>) {
  renderStudio(`#/studio/account-types/${revision}/edit`, api);
  await screen.findByTestId('studio:draft-state');
  expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+$/);
  await u.click(within(screen.getByRole('navigation', { name: 'Draft sections' })).getByRole('link', { name: /Account screen/ }));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/.+\/screen/));
  // The engine describes the draft at once instead of 800 ms after it opens.
  await u.click(screen.getByRole('button', { name: 'Validate' }));
}

test('reordering featured positions and relabelling an action shows in the preview', async () => {
  today();
  const savings = seeded['tiered-savings-v2'];
  const relabelled = structuredClone(savings.revision.presentation) as Json;
  relabelled.actions.find((action: Json) => action.id === 'deposit').label = 'Pay in';
  const reordered = structuredClone(relabelled);
  reordered.overview.featured_positions = ['accrued', 'balance'];
  const side = { draft: { configuration: savings.revision.configuration, presentation: reordered } };
  const form = { mode: 'live', opened_on: '2026-12-17', currency: 'USD', values: { initial_deposit: '0.01', margin_percent: '0' } };
  const u = user();
  await openScreen(u, 'tiered-savings-v2', studioWith({
    edits: [{ of: 'tiered-savings-v2', presentation: relabelled, answer: payIn }, { of: 'tiered-savings-v2', presentation: reordered, answer: payInAccruedFirst }],
    samples: [{ body: { left: side, right: side, form }, answer: sampleSavings }],
  }));
  const preview = () => within(screen.getByRole('region', { name: 'Account screen preview' }));
  expect((await preview().findAllByRole('button'))[0]).toBeVisible();
  const actions = within(screen.getByRole('table', { name: 'Actions' }));
  const label = within(actions.getAllByRole('row')[1]).getByLabelText(/^Label/);
  fill(label, 'Pay in');
  await u.type(label, '{Enter}');
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  expect(await preview().findByRole('button', { name: 'Pay in' })).toBeVisible();
  // The seeded presentation labels the second featured position "Interest earned".
  await u.click(await screen.findByRole('button', { name: 'Move Interest earned up' }));
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  await waitFor(() => expect(screen.getByRole('region', { name: 'Account screen preview' }).querySelector('[data-tour^="position:"]')).toHaveTextContent(/Interest earned/));
  expect(preview().getByRole('button', { name: 'Pay in' })).toBeVisible();
});

test('the schedule card and the summary instalment follow the engine, not the product kind', async () => {
  today();
  const mortgage = seeded['fixed-mortgage-v1'];
  const side = { draft: { configuration: mortgage.revision.configuration, presentation: mortgage.revision.presentation } };
  const form = { mode: 'live', opened_on: '2026-12-17', currency: 'USD', values: { loan_amount: '1', term_years: '30' } };
  const api = studioWith({ samples: [{ body: { left: side, right: side, form }, answer: sampleMortgage }] });
  const u = user();
  await openScreen(u, 'tiered-savings-v2', api);
  // The engine has described the draft: only then does the page know whether the type has instalments.
  await waitFor(() => expect(screen.getByTestId('studio:draft-state')).toHaveTextContent('Valid'));
  expect(screen.queryByRole('region', { name: 'Schedule' })).not.toBeInTheDocument();
  cleanup();
  await openScreen(u, 'fixed-mortgage-v1', api);
  expect(await screen.findByRole('region', { name: 'Schedule' })).toBeVisible();
  expect(screen.getByLabelText('Summary instalment label')).toBeVisible();
  // The sample account opens from the type's own opening form defaults, whatever its kind.
  const preview = screen.getByRole('region', { name: 'Account screen preview' });
  await waitFor(() => expect(preview.querySelector('[data-tour^="position:"]')).toBeVisible());
});
