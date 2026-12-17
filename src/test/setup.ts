// Preloaded by `bun test` (bunfig.toml). Gives every test file a browser-like global DOM (happy-dom),
// so component tests (*.test.tsx) can render with @testing-library/react. Pure *.test.ts files run in it too.
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { plugin } from 'bun';
import { afterEach, expect, setDefaultTimeout } from 'bun:test';

GlobalRegistrator.register({ url: 'http://localhost/' });

// Components import their stylesheets (`import './x.css'`); a test has no use for the rules.
plugin({
  name: 'css as nothing',
  setup(build) { build.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })); },
});

// Loaded only now: Testing Library binds `screen` to the `document` that exists when it is first imported.
const [{ cleanup, configure }, matchers] = await Promise.all([import('@testing-library/react'), import('@testing-library/jest-dom/matchers')]);
expect.extend(matchers);
// The app marks what tours and e2e tests point at with data-tour; `getByTestId('studio:new')` finds those.
configure({ testIdAttribute: 'data-tour' });
// findBy… waits up to 5 s: past the 800 ms a Studio draft waits to be described (use-draft.ts), with room for a
// loaded CI machine. A test may take 20 s, so a missing element fails with Testing Library's message, not a timeout.
configure({ asyncUtilTimeout: 5000 });
setDefaultTimeout(20_000);

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});
