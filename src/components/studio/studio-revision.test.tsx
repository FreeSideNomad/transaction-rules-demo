import { expect, setSystemTime, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { seeded, studioWith } from '../../test/studio-more';
import feesOffTheLine from '../../test/fixtures/describe-credit-card-v1-fees-off-the-line.json';
import type { PublishedAccountType } from '../../account-api';
import { comparing } from '../../test/comparison-api';
import { fixture } from '../../test/fake-api';
import { fill } from '../../test/fill';
import { revisions, studioApi } from '../../test/studio-api';
import sampleAccount from '../../test/fixtures/comparison-sample-tiered-savings-v2.json';
import fixedMortgageSecond from '../../test/fixtures/account-type-fixed-mortgage-v2.json';

type Json = Record<string, any>;

/** Opens the credit card's edit draft from the revision page and goes to its Account screen section. */
async function openScreen(u: ReturnType<typeof userEvent.setup>, api: ReturnType<typeof studioWith>) {
  renderStudio('#/studio/account-types/credit-card-v1', api);
  await u.click(await screen.findByTestId('studio:edit-draft'));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\//));
  await u.click(await screen.findByTestId('studio:nav:screen'));
  // The engine describes the draft at once instead of 800 ms after it opens.
  await u.click(await screen.findByRole('button', { name: 'Validate' }));
}

test('a chart line keeps every position it sums, and they are edited as a list', async () => {
  const u = userEvent.setup({ delay: null });
  // The chart-line editor is behind the charts feature toggle, off by default.
  localStorage.setItem('feature.charts', '1');
  const card = seeded['credit-card-v1'];
  const edited = structuredClone(card.revision.presentation) as Json;
  edited.overview.chart.lines[0].positions = edited.overview.chart.lines[0].positions.filter((position: string) => position !== 'fees');
  await openScreen(u, studioWith({ edits: [{ of: 'credit-card-v1', presentation: edited, answer: feesOffTheLine }] }));
  const line = async () => within(await screen.findByRole('group', { name: 'Positions in line 1' }));
  // The positions are named by their labels once the engine has described the draft.
  const fees = await (await line()).findByRole('checkbox', { name: 'Fees' });
  expect((await line()).getAllByRole('checkbox', { checked: true })).toHaveLength(5);
  await u.click(fees);
  expect((await line()).getAllByRole('checkbox', { checked: true })).toHaveLength(4);
  await u.click(screen.getByRole('button', { name: 'Validate' }));
  await waitFor(() => expect(screen.getByTestId('studio:draft-state')).toHaveTextContent('Valid'));
  expect(screen.getByTestId('studio:nav:screen')).not.toHaveTextContent('problem');
});

test('with charts off, the overview editor has no chart lines', async () => {
  const u = userEvent.setup({ delay: null });
  await openScreen(u, studioWith());
  expect(await screen.findByRole('group', { name: 'Featured positions' })).toBeVisible();
  expect(screen.queryByRole('group', { name: 'Positions in line 1' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add line' })).not.toBeInTheDocument();
});


// Tour anchors are data-tour attributes; the preload makes them Testing Library's test ids.
const at = (key: string) => screen.findByTestId(key);

test('a revision renders read-only sections, history and actions', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2', studioApi());
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Tiered savings');
  expect(screen.getByText('Revision 1')).toBeVisible();
  expect(within(await screen.findByRole('table', { name: 'Positions' })).queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Draft actions' })).not.toBeInTheDocument();
  await user.click(await at('studio:nav:rates'));
  await waitFor(() => expect(window.location.hash).toMatch(/tiered-savings-v2\?section=rates$/));
  expect(await at('rate:interest:preview')).toBeVisible();
  expect(await screen.findByRole('complementary', { name: 'History' })).toHaveTextContent('revision 1');
  await user.click(await at('studio:edit-draft'));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\//));
});

test('Edit as draft reuses the lineage edit draft, and the account screen previews a revision', async () => {
  const user = userEvent.setup({ delay: null });
  // The preview opens a sample account dated today: the clock is the day the engine fixture was made for.
  setSystemTime(new Date('2026-12-17T12:00:00'));
  try {
    renderStudio('#/studio/account-types/tiered-savings-v2?section=screen', studioApi({
      'POST /account-type-comparisons': comparing({
        left: 'tiered-savings-v2', right: 'tiered-savings-v2',
        form: { mode: 'live', opened_on: '2026-12-17', currency: 'USD', values: { initial_deposit: '0.01', margin_percent: '0' } },
      }, sampleAccount),
    }));
    const preview = await screen.findByRole('region', { name: 'Account screen preview' });
    expect(await within(preview).findByTestId('position:balance')).toBeVisible();
    await user.click(await at('studio:edit-draft'));
    await waitFor(() => expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+$/));
    const first = window.location.hash;
    window.location.hash = '#/studio/account-types/tiered-savings-v2';
    await user.click(await at('studio:edit-draft'));
    await waitFor(() => expect(window.location.hash).toBe(first));
  } finally { setSystemTime(); }
});

// The mortgage lineage after a second revision was published from the first (ui_fixtures.rs makes it from that request).
const withSecondMortgage = () => studioApi({
  'GET /account-type-revisions': ({ query }) => {
    const all = [...Object.values(revisions), fixedMortgageSecond].map(revision => fixture<PublishedAccountType>(revision));
    const lineage = query.get('lineage');
    return lineage === null ? all : all.filter(revision => revision.lineage === lineage);
  },
  'GET /account-type-revisions/{revision}': ({ params }) => {
    const found = [...Object.values(revisions), fixedMortgageSecond].find(revision => revision.product_revision === params.revision);
    if (!found) throw new Error(`no fixture for revision ${params.revision}`);
    return fixture(found);
  },
});

test('an older revision links to the latest, and Compare and Open account work', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/fixed-mortgage-v1', withSecondMortgage());
  expect(await screen.findByText('Revision 2 is the latest', { exact: false })).toBeVisible();
  const history = await screen.findByRole('complementary', { name: 'History' });
  expect(history).toHaveTextContent('revision 2');
  expect(history).toHaveTextContent('Second');
  expect(history).toHaveTextContent('edited from revision 1');
  await user.selectOptions(screen.getByLabelText('Compare with'), 'revision 2');
  await waitFor(() => expect(window.location.hash).toMatch(/^#\/studio\/compare\?left=.*&right=/));
  window.location.hash = '#/studio/account-types/fixed-mortgage-v1';
  expect(await at('studio:open-account')).toHaveAttribute('href', '#/accounts/new/fixed-mortgage-v1');
  await user.click(screen.getByRole('button', { name: 'Duplicate' }));
  fill(await at('studio:duplicate-name'), 'mortgage_copy');
  await user.click(await at('studio:duplicate-confirm'));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\//));
});

test('a revision reads as headed lists with their counts', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/fixed-mortgage-v1', studioApi());
  expect(await screen.findByRole('region', { name: 'Positions' })).toHaveTextContent('defined');
  expect(within(screen.getByRole('table', { name: 'Positions' })).getAllByRole('row').length).not.toBe(1);
  await user.click(await at('studio:nav:rules'));
  expect(within(await screen.findByRole('table', { name: 'Transaction types' })).getAllByRole('row').length).not.toBe(1);
  expect(await at('rules')).toBeVisible();
  await user.click(await at('studio:nav:schedules'));
  expect(within(await screen.findByRole('table', { name: 'Schedule types' })).getAllByRole('row').length).not.toBe(1);
});
