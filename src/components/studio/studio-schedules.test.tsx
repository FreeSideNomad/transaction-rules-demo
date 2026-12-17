import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';

test('a schedule row opens its side panel and previews dates', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/tiered-savings-v2/edit', studioWith());
  await screen.findByTestId('studio:draft-state');
  expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+$/);
  await user.click(within(screen.getByRole('navigation', { name: 'Draft sections' })).getByRole('link', { name: /Schedules/ }));
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/.+\/schedules/));
  await user.click(within(await screen.findByTestId('schedule:daily')).getByRole('button', { name: 'Details of daily' }));
  const panel = within(await screen.findByRole('complementary', { name: 'Schedule daily' }));
  expect(panel.getByLabelText('Frequency')).toHaveValue('Daily');
  expect(screen.getByTestId('schedule:daily:preview')).toHaveTextContent(/\d{4}-\d{2}-\d{2}/);
});
