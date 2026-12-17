import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';

test('a step is a card whose panel edits it and keeps the change in the draft', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/fixed-mortgage-v1/edit', studioWith());
  await screen.findByTestId('studio:draft-state');
  await user.click(within(screen.getByRole('navigation', { name: 'Draft sections' })).getByRole('link', { name: /Opening/ }));
  const card = await screen.findByTestId('step:0');
  expect(card).toBeVisible();
  await user.click(card);
  const panel = within(await screen.findByRole('complementary', { name: /Step 1/ }));
  await user.click(panel.getByLabelText('Adjust final instalment for step 1'));
  expect(panel.getByLabelText('Adjust final instalment for step 1')).not.toBeChecked();
  await waitFor(() => expect(localStorage.getItem('studio.drafts.v1')).toContain('"adjust_final":false'));
});
