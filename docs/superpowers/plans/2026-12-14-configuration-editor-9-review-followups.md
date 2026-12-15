# Configuration Editor Review Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the five Minor items (M5, M6, M7, M9, M11) left by the final review of the Product Studio Account Type editors.

**Architecture:** One engine change (`Scope` judges types over several samples) and four UI changes in `src/components/studio/`, with the pure logic in `src/lib/` so it has `bun` tests. Each task is shippable on its own.

**Tech Stack:** React 19, TypeScript, Bun tests, Playwright (Chromium), Rust engine compiled to WASM.

## Global Constraints

- Test first: see each new test fail before implementing.
- Cargo: `CARGO_BUILD_JOBS=4`, tests with `-- --test-threads=4`.
- Unit tests: `bun test src`. Type check and build: `bun run build`. E2E: `bunx playwright test --project chromium`.
- `bun run build:engine` rebuilds the WASM engine; needed before E2E and after any engine change.
- No API shape changes: `api/openapi.yaml` stays as it is.
- Transport-failure copy, exactly: `Couldn't reach the server. Try again.` It is used only when no HTTP answer arrived.
- Follow the style of the surrounding code (dense TSX, short comments saying why).

---

### Task 1 (M6): whole-number settings are judged on several samples

**Files:**
- Modify: `engine/src/configuration/expressions.rs` (`Scope`, `sample`, `check`, `type_of`, tests)
- Modify: `engine/src/tests/service.rs` (`the_bundled_configurations_have_no_problems`)

**Interfaces:** `Scope::check`, `Scope::type_of`, `Scope::reported_type` keep their signatures.

- [ ] **Step 1: Failing tests** in the `tests` module of `expressions.rs`:

```rust
    #[test]
    fn a_whole_number_setting_is_judged_beyond_the_all_zero_sample() {
        let scope = Scope::new(&mortgage()).unwrap();
        let property = &mortgage().properties[0];
        let date = &mortgage().dates[0];
        for source in [
            format!("account.{property} / 12"),
            format!("12 / (account.{property} + 1)"),
            format!("account.{property} > 12 ? account.{property} / 12 : 1"),
            format!("days_between(account.start_date, account.{date}) / 30"),
            "day(account.start_date) / 2 + 0.5".to_string(),
        ] {
            for place in [Place::ScheduleInterval, Place::ScheduleRepeats] {
                let found = scope.check(&source, place, "/p");
                assert_eq!(
                    found.first().map(|d| d.code.as_str()),
                    Some("expression_type"),
                    "{source}: {found:?}"
                );
            }
        }
    }

    #[test]
    fn whole_results_on_every_sample_are_accepted() {
        let scope = Scope::new(&mortgage()).unwrap();
        let property = &mortgage().properties[0];
        for source in [
            format!("account.{property} * 12"),
            format!("floor(account.{property} / 12)"),
            format!("max(1, account.{property})"),
        ] {
            assert!(
                scope.check(&source, Place::ScheduleRepeats, "/p").is_empty(),
                "{source}"
            );
        }
    }
```

Also extend `the_bundled_configurations_have_no_problems` in `engine/src/tests/service.rs` to every file under `engine/fixtures/catalog/` whose name ends in `.json` and not `.seed.json` / `.presentation.json` (use `include_str!` entries matching the `bundle!` list in `engine/src/seed.rs`, or iterate `std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/catalog"))` under `#[cfg(not(target_arch = "wasm32"))]`). It guards against new false positives.

- [ ] **Step 2:** `CARGO_BUILD_JOBS=4 cargo test --manifest-path engine/Cargo.toml --lib expressions -- --test-threads=4` → the first new test FAILS.

- [ ] **Step 3: Implement.** Replace the single cached sample with a list. Sample 0 stays the all-zero one so `type_of`/`reported_type` behave as before.

```rust
/// Inputs the type of an expression is judged on: a start date, the first property's
/// value and the first date's distance from the start. Zero alone hides `x / 12`;
/// the others are small, prime, large and month-end or leap-day values.
const SAMPLES: [(i16, i8, i8, i64, i64); 5] = [
    (2027, 1, 1, 0, 0),
    (2027, 1, 1, 1, 1),
    (2027, 1, 31, 7, 31),
    (2028, 2, 29, 13, 365),
    (2027, 12, 31, 1_000_003, 10_007),
];
```

`Scope.sample: OnceCell<Vec<(Date, transaction_rules::ForecastAccount)>>`; build each with property `i` = `base + i` (all zero for sample 0) and date `i` = start plus `offset * (i + 1)` days (all equal to start for sample 0), skipping a sample that does not open. Add `fn types_of<'a>(&'a self, source: &'a str) -> impl Iterator<Item = ValueType> + 'a` which evaluates on every sample at that sample's start date (skipping failures), and make `type_of` return `self.types_of(source).next()`. In `check`:

```rust
        match self.types_of(&sampled).find(|actual| !compatible(*actual, expected)) {
            Some(actual) => vec![/* the existing diagnostic */],
            None => Vec::new(),
        }
```

Check how `transaction_rules::Date` adds days (jiff-style `checked_add` with a span, or similar) in the crate source under `~/.cargo/registry/src/*/transaction-rules-0.3.1/`.

- [ ] **Step 4:** `CARGO_BUILD_JOBS=4 cargo test --locked --manifest-path engine/Cargo.toml -- --test-threads=4` → PASS.
- [ ] **Step 5:** Commit `Judge whole-number settings on several samples, not only all zeros`.

---

### Task 2 (M5): a rejected request shows the server's words; the palette can be retried

**Files:**
- Create: `src/lib/request-failure.ts`, `src/lib/request-failure.test.ts`
- Modify: `src/components/studio/{expression-editor,publish-failure}.tsx`, `use-vocabulary.ts`, `presentation-editor.tsx`, and the `Expressions` interfaces in `schedules-editor.tsx`, `transactions-editor.tsx`, `instalment-editor.tsx`, plus `configuration-editor.tsx`
- Modify: `e2e/configuration-editor.spec.ts`

**Interfaces — Produces:**
- `requestFailure(failure: unknown): string`
- `export interface VocabularyFailure { message: string; retry: () => void }` in `use-vocabulary.ts`; `useVocabulary` returns `{ vocabulary?, failure?: VocabularyFailure }`; every `vocabularyFailure?: string` prop becomes `vocabularyFailure?: VocabularyFailure`.

- [ ] **Step 1: Failing unit test**

```ts
import { describe, expect, test } from 'bun:test';
import { AccountHttpError, LineageConflict } from '../account-api';
import { requestFailure, UNREACHABLE } from './request-failure';

describe('request failure', () => {
  test('shows the problems the server named, each once', () => {
    const failure = new AccountHttpError(422, 'configuration_invalid', 'The configuration has problems.', [
      { path: '/configuration/positions/1', code: 'duplicate_name', message: 'Another position is named a.' },
      { path: '/configuration/positions/2', code: 'duplicate_name', message: 'Another position is named a.' },
    ]);
    expect(requestFailure(failure)).toBe('Another position is named a.');
  });

  test('shows the detail of a rejection without diagnostics', () => {
    expect(requestFailure(new AccountHttpError(500, 'internal_error', 'The account service stopped. Reload the page.')))
      .toBe('The account service stopped. Reload the page.');
    expect(requestFailure(new LineageConflict())).toBe(new LineageConflict().message);
  });

  test('says the server was not reached only when nothing answered', () => {
    expect(requestFailure(new TypeError('Failed to fetch'))).toBe(UNREACHABLE);
    expect(UNREACHABLE).toBe("Couldn't reach the server. Try again.");
  });
});
```

- [ ] **Step 2:** `bun test src/lib/request-failure.test.ts` → FAIL (module missing).
- [ ] **Step 3:** `src/lib/request-failure.ts`:

```ts
import { AccountHttpError, AccountRevisionConflict, LineageConflict } from '../account-api';

export const UNREACHABLE = "Couldn't reach the server. Try again.";

/** What to tell the user about a failed API call: the server's words when it answered. */
export function requestFailure(failure: unknown): string {
  if (failure instanceof AccountHttpError) {
    return failure.diagnostics.length
      ? [...new Set(failure.diagnostics.map(item => item.message))].join(' ')
      : failure.message;
  }
  if (failure instanceof LineageConflict || failure instanceof AccountRevisionConflict) return failure.message;
  return UNREACHABLE;
}
```

- [ ] **Step 4:** unit test PASSES.
- [ ] **Step 5: Failing E2E** (add to `e2e/configuration-editor.spec.ts`; `bun run build:engine` first). The account API runs in a Web Worker, so `page.route` cannot fail it; make the post to the worker throw instead, which is a genuine transport failure:

```ts
// The account API is a worker, so a transport failure is a post to it that throws.
const dropRequests = (page: Page, path: string) => page.evaluate(path => {
  const holder = window as unknown as { __drop?: string; __patched?: boolean };
  holder.__drop = path;
  if (holder.__patched) return;
  holder.__patched = true;
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
    const message = args[0] as { path?: string };
    if (holder.__drop && message.path?.includes(holder.__drop)) throw new Error('dropped');
    return (post as (...a: unknown[]) => void).apply(this, args);
  } as typeof post;
}, path);
const restoreRequests = (page: Page) => page.evaluate(() => { delete (window as unknown as { __drop?: string }).__drop; });

test('an unreachable server is named as such, and the palette can be retried', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  await page.getByRole('tablist', { name: 'Configuration sections' }).waitFor();
  await dropRequests(page, '/expression-');
  await page.getByRole('tablist', { name: 'Configuration sections' }).getByRole('tab', { name: 'Transactions' }).click();
  const amount = page.getByRole('textbox', { name: 'Amount of interestAccrued', exact: true });
  const row = page.getByRole('row').filter({ has: amount });
  // A new name makes the palette be asked for again, now that requests are dropped.
  await page.getByRole('button', { name: 'Show palette for Amount of interestAccrued' }).click();
  ...
});
```

The palette is fetched when the editor loads, so trigger the refetch by changing the names (add a position in the Names tab, then return to Transactions) while requests are dropped. Assert, in order: the row shows `The palette is unavailable. Couldn't reach the server. Try again.`; clicking `Validate Amount of interestAccrued` shows `Could not validate the expression. Couldn't reach the server. Try again.`; after `restoreRequests`, clicking the button `Retry the palette` shows the `Account` palette group and the message is gone.

Update the existing test `the palette says when it is unavailable because the names are invalid`: rename it to `the palette and validation show why the server rejected the names`; it expects the row to contain `The palette is unavailable.` followed by the server's diagnostic text for the duplicate name it creates, expects clicking Validate to show `Could not validate the expression.` with that same text, and expects `Couldn't reach the server` to have count 0.

- [ ] **Step 6:** `bunx playwright test --project chromium configuration-editor` → the two tests FAIL.
- [ ] **Step 7: Implement.**

`use-vocabulary.ts`: keep `failure` as a message in state, add `const [attempt, setAttempt] = useState(0)` to the effect's dependencies, catch with `failure => setState({ failure: requestFailure(failure) })`, and return

```ts
  return {
    vocabulary: state.vocabulary,
    failure: state.failure === undefined ? undefined : { message: state.failure, retry: () => setAttempt(n => n + 1) },
  };
```

`expression-editor.tsx`: the outcome becomes `{ kind: 'failed'; message: string }`, set from `failure => … setOutcome({ kind: 'failed', message: requestFailure(failure) })`, shown as `<span className="hint">Could not validate the expression. {outcome.message}</span>`. The palette line becomes

```tsx
    {open && vocabularyFailure && <p className="hint">The palette is unavailable. {vocabularyFailure.message}{' '}
      <Button type="button" variant="outline" size="xs" onClick={vocabularyFailure.retry}>Retry the palette</Button></p>}
```

`publish-failure.tsx`: the last line of `describePublishFailure` becomes `return { message: requestFailure(failure), diagnostics: [], conflict: false };`. Its callers' `try` blocks only call the API.

`presentation-editor.tsx`: `{described.failure && <p className="hint">The preview could not be updated. {described.failure}</p>}`.

- [ ] **Step 8:** `bun test src && bun run build && bunx playwright test --project chromium configuration-editor presentation` → PASS.
- [ ] **Step 9:** Commit `Show why the server rejected a request, and let the palette be retried`.

---

### Task 3 (M7): fallback names follow the draft

`useDescribe` offers positions, properties and dates in the presentation pickers. When describing fails, it retries without the presentation; when the configuration itself has problems that fails too and the old names stay.

**Files:**
- Modify: `src/lib/presentation-doc.ts`, `src/lib/presentation-doc.test.ts`, `src/components/studio/use-describe.ts`, `e2e/presentation-editor.spec.ts`

**Interfaces — Produces:** `draftNames(configuration: Record<string, unknown>): EngineNames`

- [ ] **Step 1: Failing unit test** in `presentation-doc.test.ts`:

```ts
  test('reads the names off a draft the engine would refuse', () => {
    const names = draftNames({
      name: 'Loan', positions: ['principal', 'principal', '', 7], properties: ['rate'], dates: ['maturity'],
      transaction_types: [{ name: 'advance' }, { name: 'interest' }, { name: 'fee', internal: true }, { name: 'tax' }, { name: 'repayment', frozen: true }, null],
      scheduled_transactions: [{ transaction_type: 'interest' }], triggered_transactions: [{ generated: 'tax' }],
      instalment: { transaction_type: 'advance' }, calendars: [{ name: 'ZA' }, { name: 'UK' }, { name: 'ZA' }],
    });
    expect(names).toEqual({
      name: 'Loan', positions: ['principal'], properties: ['rate'], dates: ['maturity'],
      transactionTypes: ['advance', 'interest', 'fee', 'tax', 'repayment'], externalTypes: ['repayment'],
      calendars: ['UK', 'ZA'], modes: ['forecast'], instalments: true,
    });
    expect(draftNames({ positions: 'no' })).toMatchObject({ name: '', positions: [], modes: ['live', 'forecast'], instalments: false });
  });
```

- [ ] **Step 2:** `bun test src/lib/presentation-doc.test.ts` → FAIL.
- [ ] **Step 3: Implement** in `presentation-doc.ts` (`isObject` already exists there):

```ts
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const texts = (v: unknown[]) => [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))];
const members = (v: unknown, key: string) => list(v).map(item => isObject(item) ? item[key] : undefined);

/** The names of a draft, as the engine would describe them, for while it cannot. */
export function draftNames(configuration: Record<string, unknown>): EngineNames {
  const instalment = isObject(configuration.instalment) ? configuration.instalment : undefined;
  const generated = new Set([
    ...members(configuration.scheduled_transactions, 'transaction_type'),
    ...members(configuration.triggered_transactions, 'generated'),
    instalment?.transaction_type,
  ]);
  const types = list(configuration.transaction_types).filter(isObject);
  return {
    name: typeof configuration.name === 'string' ? configuration.name : '',
    positions: texts(list(configuration.positions)),
    properties: texts(list(configuration.properties)),
    dates: texts(list(configuration.dates)),
    transactionTypes: texts(types.map(t => t.name)),
    externalTypes: texts(types.filter(t => !t.internal && !generated.has(t.name)).map(t => t.name)),
    calendars: texts(members(configuration.calendars, 'name')).sort(),
    modes: instalment ? ['forecast'] : ['live', 'forecast'],
    instalments: Boolean(instalment),
  };
}
```

- [ ] **Step 4:** unit test PASSES.
- [ ] **Step 5: Failing E2E** in `e2e/presentation-editor.spec.ts`: open `#/studio/account-types/tiered-savings-v2/edit`; in the configuration's `Advanced (JSON)` tab, parse the `Account Type configuration JSON` textbox, set `transaction_types[0].rules[0][1] = 'nope'` and `properties.push('extra_prop')`, and fill it back; open the `Presentation sections` tab `Labels`; expect the textbox `Label for property extra_prop` to be visible. Run it → FAIL.
- [ ] **Step 6: Implement** in `use-describe.ts`: in the failure handler, add `names: draftNames(config)` to the `setState` that records the diagnostics (before the bare retry, which still overwrites it when it succeeds), and change the `catch` comment to `/* the draft's own names stay */`.
- [ ] **Step 7:** `bun test src && bun run build && bunx playwright test --project chromium presentation` → PASS.
- [ ] **Step 8:** Commit `Keep the picker names current while the configuration has problems`.

---

### Task 4 (M9): trigger cycles and frozen-and-internal show at their rows

The engine reports `trigger_cycle` at `/configuration/triggered_transactions/{i}` and `invalid_kind` at `/configuration/transaction_types/{i}/internal`; no control reads either pointer.

**Files:**
- Modify: `src/components/studio/transactions-editor.tsx`, `e2e/configuration-editor.spec.ts`

- [ ] **Step 1: Failing E2E:** open `#/studio/account-types/tiered-savings-v2/edit`; edit the configuration JSON so `transaction_types[0]` has `frozen: true, internal: true`, and `triggered_transactions` is two entries `loopA` (trigger = type 0's name, generated = type 1's name) and `loopB` (the reverse), each with `amount_expression: '1'`; click `Validate`; open the `Transactions` tab. Expect: the group `Transaction type <type 0>` contains `.field-error` with `cannot be both frozen and internal`, and its `Kind of <type 0>` combobox has `aria-invalid="true"`; the `Triggered transactions` table row containing `loopA` contains `.field-error` with `form a cycle`, and `When of loopA` and `Posts of loopA` have `aria-invalid="true"`. Run → FAIL.
- [ ] **Step 2: Implement.**

In `TypeBlock`: `const dKind = useDiagnostics(base + '/internal');`, spread `{...dKind.props}` on the Kind `<select>`, and put `<DiagnosticText pointer={base + '/internal'} />` right after the Kind `<span>`.

In `TriggeredRow`:

```tsx
  // A cycle is reported on the row as a whole; a field's own problem takes precedence.
  const cycle = useDiagnostics(base);
  const trigger = useDiagnostics(base + '/trigger');
  const generated = useDiagnostics(base + '/generated');
```

pass `props={trigger.messages.length ? trigger.props : cycle.props}` to the When `Choice` and the same with `generated` to Posts, and add `<DiagnosticText pointer={base} />` in the When cell.

- [ ] **Step 3:** `bun run build && bunx playwright test --project chromium configuration-editor` → PASS.
- [ ] **Step 4:** Commit `Show trigger cycles and frozen-and-internal types at their rows`.

---

### Task 5 (M11): leaving for the rate grid asks first when there are unsaved edits

**Files:**
- Modify: `src/components/studio/{account-type-editor,configuration-editor,names-editor}.tsx`, `e2e/configuration-editor.spec.ts`

**Interfaces — Produces:** `ConfigurationEditor` and `NamesEditor` prop `confirmLeave: () => boolean` (true when it is fine to leave).

- [ ] **Step 1: Failing E2E:**

```ts
test('Edit rate tiers asks before discarding unsaved edits', async ({ page }) => {
  const edit = '#/studio/account-types/fixed-mortgage-v1/edit';
  const link = page.getByRole('link', { name: 'Edit rate tiers' });
  let asked = 0;
  let answer = false;
  page.on('dialog', dialog => { asked++; void (answer ? dialog.accept() : dialog.dismiss()); });
  // Nothing edited: no question.
  await page.goto(edit);
  await link.click();
  await expect(page).toHaveURL(/rates/);
  expect(asked).toBe(0);
  await page.goto(edit);
  await page.getByRole('button', { name: 'Add position' }).click();
  await link.click();
  expect(asked).toBe(1);
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByRole('button', { name: 'Rename position position1' })).toBeVisible();
  answer = true;
  await link.click();
  await expect(page).toHaveURL(/rates/);
});
```

Add a second assertion path in the same test or a new one: editing only the `Note` textbox also asks. Run → FAIL (`asked` stays 0).

- [ ] **Step 2: Implement.** In `AccountTypeEditor` keep what was loaded:

```ts
const [loaded, setLoaded] = useState<{ text: string; chosen: Record<string, string> }>();
// in the load effect, beside setConfiguration:
setLoaded({ text: pretty(without), chosen: picks });
// beside the other derived values:
const dirty = Boolean(loaded) && (configuration !== loaded!.text || !same(document, baseDocument)
  || Boolean(jsonError) || noteEdited || !same(chosen, loaded!.chosen));
const confirmLeave = () => !dirty || window.confirm('This Account Type has unsaved edits. Leave and discard them?');
```

(`without` is the effect's existing `withoutCalendars(...)` result, currently named `loaded`; rename it. `same` comes from `lib/presentation-doc`.) Pass `confirmLeave` through `ConfigurationEditor` to `NamesEditor`, and guard the link:

```tsx
{ratesHref && <a className="inline-link" href={ratesHref} onClick={event => {
  // A modified click opens elsewhere and leaves this draft in place.
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!confirmLeave()) event.preventDefault();
}}>Edit rate tiers</a>}
```

- [ ] **Step 3:** `bun test src && bun run build && bunx playwright test --project chromium configuration-editor` → PASS.
- [ ] **Step 4:** Commit `Ask before Edit rate tiers discards unsaved edits`.

---

### Finish (controller)

- [ ] Whole-branch review; fix findings.
- [ ] `cargo test`, `bun test src`, `bun run build`, API check (`bun run lint:api && bun run generate:api && git diff --exit-code`), `bunx playwright test --project chromium`.
- [ ] `git pull --rebase origin main`, `git push origin HEAD:main`, both workflows green, spot-check the live site, close the tab.

---

### Task 6 (follow-up to M11): one unsaved-edits guard for every Product Studio editor

Every Studio editor with a dirty draft asks before it is left by any hash-route change (sidebar, breadcrumb, in-page links, Back, Forward) and on reload or tab close. One shared guard replaces the per-link check of Task 5.

**Files:**
- Create: `src/lib/leave-guard.ts`, `src/lib/leave-guard.test.ts`, `src/components/use-unsaved-guard.ts`
- Modify: `src/main.tsx`, `src/components/studio/{account-type-editor,rate-editor,calendar-revision,configuration-editor,names-editor}.tsx`
- Test: `e2e/unsaved-guard.spec.ts`; adjust the two "Edit rate tiers" tests in `e2e/configuration-editor.spec.ts`

**Design**
- Message, exactly: `You have unsaved edits. Leave and discard them?`
- `hashchange` fires after the URL has changed, so a declined navigation is undone with `history.go`. Each visited entry is stamped with its position in `history.state` (`replaceState`), so the step back can be computed for Back and Forward as well as for a new link (an unstamped entry, one step back). Never rewrite an entry's URL to restore the page: that corrupts history.
- `leave-guard.ts` is pure: a factory taking `{ hash(), state(), replaceState(state), go(delta), confirm(message) }` and returning `{ hold(): () => void /* release */, dirty(): boolean, allow(): boolean }`. `allow()` is called on every `hashchange` and says whether the app should show the new route. It answers false without asking when the hash equals the one already shown (the revert landing), and false after a declined question (having called `go`). Bun tests cover: push declined and accepted, Back declined (`go(+1)`) and accepted, Forward declined (`go(-1)`), the revert landing not asking again, released holder not asking, state stamped on start and kept across a reload.
- `use-unsaved-guard.ts`: `useUnsavedGuard(dirty: boolean): () => void`. While `dirty`, holds the app's guard and listens for `beforeunload` (`event.preventDefault(); event.returnValue = ''`). The returned function releases at once; call it just before an editor sets `location.hash` itself after a successful publish.
- `main.tsx`: the `hashchange` listener syncs the route only when `allow()` is true. Create the app's guard at module level so the first entry is stamped before any navigation.
- Dirty: Account Type editor — the existing `dirty` (configuration, presentation and recipe, JSON errors, note, calendar picks); also for a new Account Type (no `base`), where `loaded` starts as the template with no picks. Rate grid — `!same(tables, toRateTables(base.configuration.rates))` or an edited note. Calendar revision — `holidaysDiffer(holidays, stored)` once loaded (call the hook before the early return).
- Remove `confirmLeave` from the configuration and names editors.

**E2E** (`e2e/unsaved-guard.spec.ts`, using `./fixtures`): with a dirty Account Type draft, (a) sidebar link `Account types` declined keeps the URL and the draft, accepted leaves; (b) `page.goBack()` declined keeps the URL and the draft, accepted goes back — reach the editor by clicking links so there is an in-app entry behind it. Also: a clean editor asks nothing; a dirty calendar draft and a dirty rate grid each ask on a sidebar link; publishing does not ask; `page.reload()` on a dirty draft raises a `beforeunload` dialog. Dialogs arrive asynchronously: use `expect.poll`.

Other E2E tests that edit and then navigate away may now be asked; give those tests an accepting dialog handler rather than weakening the guard.
