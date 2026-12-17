import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { seeded, studioWith } from '../../test/studio-more';
import feesOffTheLine from '../../test/fixtures/describe-credit-card-v1-fees-off-the-line.json';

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
