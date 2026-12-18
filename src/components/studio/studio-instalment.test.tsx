import { expect, test } from 'bun:test';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fill } from '../../test/fill';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';

const user = () => userEvent.setup({ delay: null });

/** Opens the edit draft of a revision and goes to its Instalment section through the nav. */
async function openInstalment(u: ReturnType<typeof user>, revision: string) {
  renderStudio(`#/studio/account-types/${revision}/edit`, studioWith());
  await screen.findByTestId('studio:draft-state');
  expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+$/);
  await u.click(within(screen.getByRole('navigation', { name: 'Draft sections' })).getByRole('link', { name: /Instalment/ }));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/.+\/instalment/));
}

test('the mortgage instalment fields are labelled inputs', async () => {
  await openInstalment(user(), 'fixed-mortgage-v1');
  const card = within(await screen.findByRole('region', { name: 'Instalment' }));
  expect(card.getByLabelText('Instalment on')).toBeChecked();
  expect(card.getByLabelText('Paid on schedule')).not.toHaveValue('');
  expect(card.getByLabelText('Solve so this position reaches zero')).not.toHaveValue('');
  expect(card.getByLabelText('Solve for date')).not.toHaveValue('');
  expect(card.getByLabelText('Posts')).not.toHaveValue('');
});

test('savings shows instalment off and a constraint can be added and edited', async () => {
  const u = user();
  await openInstalment(u, 'tiered-savings-v2');
  expect(await screen.findByLabelText('Instalment on')).not.toBeChecked();
  const table = within(screen.getByRole('table', { name: 'Constraints' }));
  // The seeded savings type carries one constraint already: the header row plus that one.
  expect(table.getAllByRole('row')).toHaveLength(2);
  await u.click(screen.getByRole('button', { name: 'Add constraint' }));
  expect(table.getAllByRole('row')).toHaveLength(3);
  // The rule reads in its row and is edited at full width in the constraint's modal.
  expect(table.queryByRole('button', { name: /Show as|Insert/ })).toBeNull();
  expect(table.getByRole('group', { name: 'Rule of constraint 2' })).toHaveTextContent('true');
  await u.click(table.getByRole('button', { name: 'Details of constraint 2' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Constraint constraint2' }));
  expect(within(dialog.getByTestId('constraint:constraint2:expression')).getByRole('button', { name: 'Insert' })).toBeVisible();
  await u.click(dialog.getByRole('button', { name: 'Close Constraint constraint2' }));
  const message = table.getByLabelText('Message of constraint 2');
  fill(message, 'Balance must stay positive');
  await u.type(message, '{Enter}');
  await waitFor(() => expect(localStorage.getItem('studio.drafts.v1')).toContain('Balance must stay positive'));
  expect(table.getByLabelText('Message of constraint 2')).toHaveValue('Balance must stay positive');
  // The e2e test reloaded the page: the draft is opened again from what was stored.
  const id = /drafts\/([0-9a-f]+)/.exec(window.location.hash)![1];
  cleanup();
  renderStudio(`#/studio/drafts/${id}/instalment`, studioWith());
  const again = await screen.findByRole('table', { name: 'Constraints' });
  expect(within(again).getByLabelText('Message of constraint 2')).toHaveValue('Balance must stay positive');
});
