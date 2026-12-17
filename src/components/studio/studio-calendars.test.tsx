import { expect, test } from 'bun:test';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { studioApiWithCalendars } from '../../test/calendar-api';
import { renderStudio } from '../../test/render';

test('the calendar catalog lists lineages and the types bound to them', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/calendars', studioApiWithCalendars());
  const table = await screen.findByRole('table', { name: 'Calendars' });
  expect(within(table).getAllByRole('row').length).not.toBe(1);
  expect(within(table).getAllByRole('columnheader').map(header => header.textContent)).toEqual(['Calendar', 'Latest revision', 'Holidays', 'Used by']);
  await user.click(within(table).getAllByRole('link')[0]);
  const edit = (await screen.findAllByRole('button', { name: /Edit in a draft of/ }))[0];
  expect(edit).toBeVisible();
  await user.click(edit);
  await waitFor(() => expect(window.location.hash).toMatch(/drafts\/.+\/schedules/));
});

test('the Used by cell links to the revision of each bound type', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/calendars', studioApiWithCalendars());
  const row = within(await screen.findByRole('row', { name: /Bank fixture/ }));
  await user.click(row.getByRole('link', { name: 'Calendar mortgage' }));
  expect(window.location.hash).toMatch(/^#\/studio\/account-types\/calendar-mortgage-v1/);
});

test('a calendar revision shows a read-only month grid, holidays by year and the weekend in words', async () => {
  const user = userEvent.setup({ delay: null });
  renderStudio('#/studio/calendars', studioApiWithCalendars());
  await user.click(await screen.findByRole('link', { name: 'GB' }));
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^GB · revision \d+$/));
  expect(screen.getByText('Weekend: Saturday and Sunday')).toBeVisible();
  await user.selectOptions(screen.getByLabelText('Year', { exact: true }), '2026');
  await user.selectOptions(screen.getByLabelText('Month', { exact: true }), '2026-01');
  const grid = within(await screen.findByRole('group', { name: 'Days of 2026-01' }));
  expect(grid.getByRole('button', { name: '2026-01-01' })).toBeDisabled();
  expect(grid.getByRole('button', { name: '2026-01-01' })).toHaveAttribute('aria-pressed', 'true');
  expect(grid.getByRole('button', { name: '2026-01-02' })).toHaveAttribute('aria-pressed', 'false');
  const holidays = within(screen.getByRole('table', { name: 'Holidays in 2026' }));
  expect(holidays.getByRole('cell', { name: '2026-01-01' })).toBeVisible();
  expect(holidays.getByRole('cell', { name: "New Year's Day" })).toBeVisible();
  // Added on main by the findings sweep: a calendar revision that does not exist is reported in words, not as an error object.
  window.location.hash = '#/studio/calendars/no-such-calendar';
  expect(await screen.findByRole('link', { name: 'Back to Calendars' })).toBeVisible();
  expect(screen.queryByText(/^(Error|AccountHttpError): /)).not.toBeInTheDocument();
});
