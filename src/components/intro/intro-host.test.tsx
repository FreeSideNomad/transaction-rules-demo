import { expect, test } from 'bun:test';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IntroHost, replayIntro } from './intro-host';
import { MUSIC_CREDIT } from './intro-content';
import { TourProvider } from '../tour/tour-provider';
import { TourOverlay } from '../tour/tour-overlay';
import { fakeApi, fixture } from '../../test/fake-api';
import { setWorkspaceStatusForTest } from '../../worker-fetch';
import tours from '../../test/fixtures/tours.json';
import tour from '../../test/fixtures/tour-calendar-mortgage-future.json';
import opened from '../../test/fixtures/opened-tour-calendar-mortgage-future.json';
import account from '../../test/fixtures/account-tour-calendar-mortgage-future.json';

/** A first visit to the app, with the intro allowed to play under automation (happy-dom reports a webdriver, as the
 *  e2e browsers do): it opens over the app, and the workspace is ready to serve the tours. */
async function firstVisit() {
  localStorage.setItem('intro-autoplay', '1');
  const started: string[] = [];
  const api = fakeApi({
    'GET /tours': () => fixture(tours),
    'GET /tours/{id}': ({ params }) => { expect(params.id).toBe(tour.id); return fixture(tour); },
    // The request engine/src/tests/ui_fixtures.rs made for these fixtures: the tour's own id, no body.
    'POST /tours/{id}/accounts': ({ params }) => { started.push(params.id); return fixture(opened); },
    'GET /accounts/{id}': ({ params }) => { expect(params.id).toBe(opened.id); return fixture(account); },
  });
  setWorkspaceStatusForTest({ state: 'ready' });
  render(<TourProvider api={api}><IntroHost api={api} /><TourOverlay /></TourProvider>);
  const intro = await screen.findByRole('dialog', { name: /Post yesterday/ });
  return { intro: within(intro), started, user: userEvent.setup({ delay: null }) };
}

const counter = () => document.querySelector('.intro-counter');

test('Next walks all six scenes and Replay starts again', async () => {
  const { intro, user } = await firstVisit();
  await user.click(intro.getByRole('button', { name: 'Pause' }));
  const headlines = [
    'Money that arrives late still lands on the right day.', 'Every live account knows its future.',
    'Make an exception without a new product.', 'Launch a product without a release.', 'Don’t take our word for it.',
  ];
  for (const [index, headline] of headlines.entries()) {
    await user.click(intro.getByRole('button', { name: 'Next' }));
    expect(intro.getByRole('heading', { level: 1 })).toHaveTextContent(new RegExp(`^${headline}$`));
    expect(counter()).toHaveTextContent(new RegExp(`^${index + 2} / 6$`));
  }
  // The credit's licence is a link inside it: match the whole line, as Playwright's getByText does.
  expect(intro.getByText((_, element) => element?.classList.contains('intro-credit') === true && element.textContent === MUSIC_CREDIT)).toBeVisible();
  await user.click(intro.getByRole('button', { name: 'Replay' }));
  expect(counter()).toHaveTextContent(/^1 \/ 6$/);
});

test('a concept page starts its own tour', async () => {
  const { intro, started, user } = await firstVisit();
  await user.click(intro.getByRole('button', { name: 'Pause' }));
  await user.click(intro.getByRole('button', { name: 'Next' }));
  await user.click(intro.getByRole('button', { name: 'Next' }));
  await user.click(await intro.findByRole('button', { name: 'Start this tour' }));
  expect(await screen.findByRole('complementary', { name: 'Guided tour' })).toHaveTextContent('1 of 8');
  expect(started).toEqual(['calendar-mortgage-future']);
});

test('the top bar replays the intro', async () => {
  const { intro, user } = await firstVisit();
  await user.click(intro.getByRole('button', { name: /Skip intro · Esc/ }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Post yesterday/ })).toBeNull());
  // The top bar's Intro button (src/main.tsx) calls replayIntro; e2e/intro.spec.ts clicks the button itself.
  act(() => { replayIntro(); });
  expect(await screen.findByRole('dialog', { name: /Post yesterday/ })).toBeVisible();
  expect(counter()).toHaveTextContent(/^1 \/ 6$/);
});
