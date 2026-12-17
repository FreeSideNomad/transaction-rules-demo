import { expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import type { AccountApi, CalendarRevision } from '../../../account-api';
import { runTestResets } from '../../../lib/test-reset';
import { useCalendarRevisions } from './use-calendar-revisions';

const revision = (label: string) => ({ revision: 'bank-v1', number: 1, calendar: { label } }) as unknown as CalendarRevision;
const answering = (answer: Promise<CalendarRevision>) => ({ getCalendar: () => answer }) as unknown as AccountApi;

function Shows({ api }: { api: AccountApi }) {
  const found = useCalendarRevisions(api, ['bank-v1']).revisions['bank-v1'] as unknown as { calendar: { label: string } } | undefined;
  return <p>{found ? found.calendar.label : 'waiting'}</p>;
}

// A request still out when the cache is reset (in the app, never; between component tests, always) must not fill the
// cache after it: a mount that rendered before it landed would skip its own request and wait for ever (CI run 50045245287).
test('a calendar that arrives after a reset is not kept, so a later mount fetches its own', async () => {
  let late!: (found: CalendarRevision) => void;
  render(<Shows api={answering(new Promise(resolve => { late = resolve; }))} />).unmount();
  runTestResets();
  late(revision('from before the reset'));
  await Promise.resolve();
  render(<Shows api={answering(Promise.resolve(revision('after the reset')))} />);
  expect(await screen.findByText('after the reset')).toBeVisible();
});
