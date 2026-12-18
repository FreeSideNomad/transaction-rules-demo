import { expect, test } from 'bun:test';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';

const user = () => userEvent.setup({ delay: null });
const sections = () => screen.getByRole('navigation', { name: 'Draft sections' });

/** Opens the edit draft of a revision and goes to its Rules section through the nav. */
async function openRules(u: ReturnType<typeof user>, revision: string) {
  renderStudio(`#/studio/account-types/${revision}/edit`, studioWith());
  await screen.findByTestId('studio:draft-state');
  expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+$/);
  await u.click(within(sections()).getByRole('link', { name: /Transactions & rules/ }));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/.+\/rules/));
}

test('transaction type labels are edited next to the type', async () => {
  const u = user();
  await openRules(u, 'tiered-savings-v2');
  const label = within(await screen.findByTestId('transaction-type:deposit')).getByLabelText('Label of deposit');
  fill(label, 'Money in');
  await u.type(label, '{Enter}');
  await waitFor(() => expect(localStorage.getItem('studio.drafts.v1')).toContain('Money in'));
  expect(within(screen.getByTestId('transaction-type:deposit')).getByLabelText('Label of deposit')).toHaveValue('Money in');
  // The e2e test reloaded the page: the draft is opened again from what was stored.
  const id = /drafts\/([0-9a-f]+)/.exec(window.location.hash)![1];
  cleanup();
  renderStudio(`#/studio/drafts/${id}/rules`, studioWith());
  expect(await within(await screen.findByTestId('transaction-type:deposit')).findByLabelText('Label of deposit')).toHaveValue('Money in');
});

test('a transaction type opens its details and a rule is added to it', async () => {
  const u = user();
  await openRules(u, 'tiered-savings-v2');
  await u.click(within(await screen.findByTestId('transaction-type:deposit')).getByRole('button', { name: 'Details of deposit' }));
  const panel = within(await screen.findByRole('dialog', { name: 'Transaction type deposit' }));
  await u.click(panel.getByRole('button', { name: 'Add position rule' }));
  expect(await panel.findByLabelText('Position of rule 2')).toBeVisible();
});

test('a scheduled rule can be added and its schedule start is an expression field', async () => {
  const u = user();
  await openRules(u, 'tiered-savings-v2');
  await u.click(await screen.findByRole('button', { name: 'Add rule' }));
  await u.click(await screen.findByRole('menuitem', { name: 'Scheduled' }));
  expect(await screen.findByRole('dialog', { name: /Rule scheduled1/ })).toBeVisible();
  await u.click(screen.getByTestId('studio:panel:close'));
  await u.click(within(sections()).getByRole('link', { name: /Schedules/ }));
  await u.click(await screen.findByRole('button', { name: 'Details of daily' }));
  expect(within(await screen.findByTestId('schedule:daily:start')).getByRole('button', { name: 'Show as text' })).toBeVisible();
});
