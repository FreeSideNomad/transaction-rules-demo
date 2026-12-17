# Testing

## Component tests

A component test renders one screen in a test DOM, drives it as a person would, and checks what it shows. It is the
place for checks that need React and the DOM but not a browser: headings, labels, counts, tour anchors, what a click
opens. It runs in `bun test src` with the pure unit tests, in milliseconds, so prefer it to an e2e test for anything
that does not need real browser behaviour (layout, focus order, OPFS, the worker, WASM loading).

- Files: `src/**/*.test.tsx`, next to the component.
- DOM: `src/test/setup.ts` (preloaded by `bunfig.toml`) registers happy-dom globally, loads CSS imports as nothing,
  adds the `@testing-library/jest-dom` matchers to bun's `expect`, and after each test unmounts, clears storage and
  resets the URL. Testing Library's test id is `data-tour`, the app's tour anchor: `screen.findByTestId('studio:new')`.
- Queries: use the e2e test's own accessible queries (`getByRole`, `getByLabelText`). Playwright matches names as
  substrings; Testing Library matches them whole, so use a regular expression where a name carries a count.
  Use `userEvent.setup({ delay: null })` for input. `findBy…` waits up to 5 s and a test may take 20 s (set in the
  preload), so a missing element fails with Testing Library's message, not a test timeout.
- No stylesheet applies: `toBeVisible` sees `hidden` and inline styles only, and computed styles of pseudo-elements
  are empty. A check of a CSS rule reads `src/styles.css` (see `src/components/terms.test.tsx`).

```tsx
import { expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { ConfiguredAccountDetail } from './configured-accounts';
import { fakeApi } from '../test/fake-api';
import account from '../test/fixtures/account-credit-card.json';
import type { AccountDetailResource } from '../account-api';

test('the account page names the account', async () => {
  render(<ConfiguredAccountDetail id="credit-card" api={fakeApi({ getAccount: async () => account as AccountDetailResource })} />);
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(account.record.label);
});
```

### The fake API

Components take the API as a prop. `fakeApi(overrides)` (`src/test/fake-api.ts`) returns an `AccountApi` whose methods
reject with `not stubbed: <name>` unless overridden; stub only what the screen calls. `problem(status, body)` makes the
error the REST client throws for a problem response. Where a stub answers with a fixture made from a request, check
that the component sent that same request (see `src/components/account-anchors.test.tsx`), so the two cannot drift.

Studio screens route by URL hash: `renderStudio('#/studio/…', api)` (`src/test/render.tsx`) renders the route and
follows the Studio's links and redirects.

### Fixtures

Responses come from the real engine, not from hand-written JSON. `engine/src/tests/ui_fixtures.rs` seeds the demo
workspace, sends a list of requests through the HTTP router and compares each reply with `src/test/fixtures/<name>.json`;
random 32-hex ids are numbered in order of appearance so the files are stable. When the engine changes a reply, the
Rust test fails. To add a fixture, add a request to `fixtures()` there, then regenerate:

```sh
UPDATE_UI_FIXTURES=1 cargo test --manifest-path engine/Cargo.toml ui_fixtures
```
