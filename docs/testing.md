# Testing

## Which layer a check belongs in

- **Rust unit and service tests** (`cargo test`): engine behaviour, money, dates, repository contracts, the REST
  router against OpenAPI, and the engine fixtures the component tests read (`ui_fixtures`).
- **Front-end unit tests** (`*.test.ts`, `bun run test`): pure modules in `src/lib` and hooks' logic with no DOM.
- **Component tests** (`*.test.tsx`, happy-dom): what one screen shows and does with given data: headings, labels,
  counts, tour anchors, which controls exist or are disabled and why, dialogs that open, requests a click sends. The
  data is an engine fixture made from the exact request the screen sends.
- **E2E journeys** (`e2e/`, Playwright): only what needs a real browser, the real worker and OPFS: persistence across
  reloads and tabs, the workspace lock, offline, real keystrokes, focus and scrolling, layout and narrow screens,
  money moving end to end through the worker, browser history, and the three browser engines (`@cross`).
  A check that passes with happy-dom and a fixture does not belong here.

## End-to-end tests: extend a journey, don't add one

New or surviving e2e coverage goes into an existing journey that already passes through that screen or state, as
steps and assertions. A new journey is allowed only when it needs a fresh context (first visit, second tab, offline),
a starting state no journey reaches, or when adding it to a journey would make that journey depend on unrelated
state. The reason is written as a comment in the test.

## How the e2e suite stays fast

Each Playwright worker seeds one shared browser context once and saves the workspace as a snapshot (`e2e/fixtures.ts`).
A test's page starts pristine (storage cleared) and its worker restores the snapshot at boot, but only when an earlier
page may have written to it: e2e builds mark the workspace before any request other than a GET
(`SqliteStore::mark_changed`, so a preview or a refused request counts too) and after any request that wrote
(`note_changes`), and the restore
skips syncing but keeps its rollback journal, so a page closed mid-restore leaves the workspace whole. Restoring the 12.6 MB workspace for
every test was most of the suite's time (profiled on CI, runs 50032540701 and 50038702055). Pages runs Chromium in
three shards of three workers beside its build job: four workers overload the 4-vCPU runner, the whole suite on one
runner took 7.4-10.2 min (run 50043021711), and two shards 3.4 and 5.6 min (run 50045245287). A test that changes the context itself (a fake clock, permissions,
context options) asks for `test.use({ freshContext: true })`, and so does one that needs a first visit's empty storage
from the start.

## Component tests

A component test renders one screen in a test DOM, drives it as a person would, and checks what it shows. It is the
place for checks that need React and the DOM but not a browser: headings, labels, counts, tour anchors, what a click
opens. It runs in `bun run test` (`bun test --timeout 20000 src`; a bare `bun test src` has a 5 s limit per test) with the pure unit tests, in milliseconds, so prefer it to an e2e test for anything
that does not need real browser behaviour (layout, focus order, OPFS, the worker, WASM loading).

- Files: `src/**/*.test.tsx`, next to the component. `bun run typecheck:test` (`tsconfig.test.json`) type-checks
  every test and `src/test/`; CI runs it beside `bun test src`.
- DOM: `src/test/setup.ts` (preloaded by `bunfig.toml`) registers happy-dom globally, loads CSS imports as nothing,
  adds the `@testing-library/jest-dom` matchers to bun's `expect`, and after each test unmounts, clears storage,
  resets the URL and runs the module resets (below). Testing Library's test id is `data-tour`, the app's tour
  anchor: `screen.findByTestId('studio:new')`. A Studio draft is never described on its own timer here: a test clicks
  Validate (`setValidateDelay` in use-draft.ts restores a delay).
- Queries: use the e2e test's own accessible queries (`getByRole`, `getByLabelText`). Playwright matches names as
  substrings; Testing Library matches them whole, so use a regular expression where a name carries a count.
  Use `userEvent.setup({ delay: null })` for input. `findBy…` waits up to 5 s and a test may take 20 s (set in the
  preload), so a missing element fails with Testing Library's message, not a test timeout.
- **No stylesheet applies.** A DOM test cannot catch an element that a stylesheet hides (`display: none` from a
  class, zero size, off screen, covered): `toBeVisible` sees only the `hidden` attribute, inline styles and
  detachment, and computed styles of pseudo-elements are empty. A check of a CSS rule reads `src/styles.css` (see
  `src/components/terms.test.tsx`). Visibility that depends on CSS belongs in an e2e journey.
- **Module state outlives a test.** A variable at module level (a cache, a once-per-page flag, the draft store)
  keeps its value from one test to the next, because every test file shares one module registry. A module that
  holds such state registers how to put it back with `onTestReset(() => …)` (`src/lib/test-reset.ts`); the preload
  runs them after each test. Add one when you add module state.

```tsx
import { expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { ConfiguredAccountDetail } from './configured-accounts';
import { fakeApi, fixture } from '../test/fake-api';
import account from '../test/fixtures/account-credit-card.json';

test('the account page names the account', async () => {
  render(<ConfiguredAccountDetail id="credit-card" api={fakeApi({ 'GET /accounts/{id}': () => fixture(account) })} />);
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(account.record.label);
});
```

### The fake API

Components take the API as a prop. `fakeApi(routes)` (`src/test/fake-api.ts`) is the app's own REST client
(`createRestAccountApi`) over a fake server, so the client's paths, If-Match headers and error mapping run too.
`routes` maps an operation of `api/openapi.yaml`, written `'GET /accounts/{id}'`, to a handler that receives
`{ params, query, headers, body }` and returns the operation's success body, typed from the schema. It can also return
`problem(status, body)` (a problem response, e.g. a refusal read from a fixture), `reply(status, body?)` (any other
status, such as 204) or `pending()` (never answers). A request no route answers gets 501, which the client throws as
`not stubbed: GET /…`. A throw inside a handler (a failed `expect`) fails the test after it
ends, even if the component caught the failed request and showed it. Where two routes fit a request, the one with more
literal segments answers; two equally specific ones are an error. Fixtures pass through `fixture(json)`, the one cast tests make (JSON imports widen string
unions). Where a route answers with a fixture made from a request, check that the component sent that same request
(see `src/components/account-anchors.test.tsx`), so the two cannot drift.

Studio screens route by URL hash: `renderStudio('#/studio/…', api)` (`src/test/render.tsx`) renders the route and
follows the Studio's links and redirects.

### Fixtures

Responses come from the real engine, not from hand-written JSON. `engine/src/tests/ui_fixtures.rs` seeds the demo
workspace, sends a list of requests through the HTTP router and compares each reply with `src/test/fixtures/<name>.json`.
Random ids in the id fields (`id`, `previewId`, `revision`, …) are numbered in order of appearance, so the files are
stable; a second test checks that a workspace seeded afresh gives the same files. The Rust test fails when the engine
changes a reply, or when a `.json` file there is no longer generated. To add a fixture, add a request to `fixtures()`
there, then regenerate (this also removes files no longer generated):

```sh
UPDATE_UI_FIXTURES=1 cargo test --manifest-path engine/Cargo.toml ui_fixtures
```
