import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderStudio } from '../../test/render';
import { studioWith } from '../../test/studio-more';
import { fill } from '../../test/fill';
import { studioApiWithCalendars } from '../../test/calendar-api';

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



// Tour anchors are data-tour attributes; the preload makes them Testing Library's test ids.
const at = (key: string) => screen.findByTestId(key);

test('a published revision shows its bound calendars and previews with them', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/calendar-mortgage-v1?section=schedules', studioApiWithCalendars());
  const card = await screen.findByTestId('calendar:bank_fixture');
  expect(card).toBeVisible();
  expect(card).toHaveTextContent('Bound: revision');
  await waitFor(() => expect(within(card).getByRole('button', { name: 'View holidays' })).toBeEnabled());
  // The interest schedule names settlement_fixture, which closes Monday 2025-03-17: the date moves to the next business day.
  await user.click(within(await at('schedule:interest')).getByRole('button', { name: /Details/ }));
  const preview = await at('schedule:interest:preview');
  fill(within(preview).getByLabelText('Preview from'), '2025-03-17');
  expect(await within(preview).findByText(/↷ 2025-03-18/)).toBeVisible();
  expect(preview).not.toHaveTextContent('not moved off non-business days');
  // The redemption schedule names none, so the calendar accounts are opened with applies: the presentation preselects branch_fixture,
  // which is closed on 2025-02-17 (bank_fixture, the default, is not) and open on 2025-04-21 (bank_fixture is closed).
  await user.click(within(await at('schedule:redemption')).getByRole('button', { name: /Details/ }));
  const redemption = await at('schedule:redemption:preview');
  fill(within(redemption).getByLabelText('Preview from'), '2025-02-17');
  expect(await within(redemption).findByText(/↷ 2025-02-18/)).toBeVisible();
  fill(within(redemption).getByLabelText('Preview from'), '2025-04-21');
  expect(await within(redemption).findByText(/2025-04-21/)).toBeVisible();
  expect(redemption).not.toHaveTextContent('↷ 2025-04-22');
});

test('a draft leaves calendars to Schedules: its JSON shows them but they are chosen there', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/account-types/calendar-mortgage-v1/edit', studioApiWithCalendars());
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/[0-9a-f]+/));
  await user.click(await screen.findByRole('link', { name: /Schedules/ }));
  expect(await at('calendar:bank_fixture')).toBeVisible();
  await user.click(within(await screen.findByRole('navigation', { name: 'Draft sections' })).getByRole('link', { name: /^JSON/ }));
  const config = within(await screen.findByRole('region', { name: 'Configuration JSON' }));
  expect(screen.getByRole('region', { name: 'Configuration JSON' })).toHaveTextContent('Calendars are chosen in Schedules');
  await user.click(config.getByRole('button', { name: 'Edit JSON (advanced)' }));
  const text = config.getByRole('textbox', { name: 'Configuration JSON text' }) as HTMLTextAreaElement;
  const configuration = JSON.parse(text.value);
  expect(configuration.calendars.length).toBeGreaterThan(0);
  configuration.calendars = [];
  fill(text, JSON.stringify(configuration, null, 2));
  expect(config.getByRole('alert')).toHaveTextContent('Choose calendars in Schedules, not here.');
  expect(config.getByRole('button', { name: 'Apply' })).toBeDisabled();
});
