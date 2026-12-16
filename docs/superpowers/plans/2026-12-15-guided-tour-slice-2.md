# Guided Tour, Slice 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the mortgage and credit-card guided tours on live accounts (transaction-rules 0.4.0), on the slice 1 player, verified in the browser and deployed to Pages.

**Architecture:** Slice 1 delivered the player (`src/components/tour/`), the tour routes and the first tour document. This slice adds two tour documents. It widens the document format in four ways:
- a `schedule` screen;
- a `with` account for the compare screen;
- `expect.instalments`;
- preview-only forecast steps.

It also teaches two dialogs to start prefilled: the solve dialog's fixed instalments and the account override form. Nothing in the overlay, provider or storage changes shape.

**Tech Stack:** Rust (axum, rusqlite, serde_json), `transaction-rules` 0.4.0, React 19, TypeScript, openapi-fetch, Bun tests, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-15-guided-tour-design.md](../specs/2026-12-15-guided-tour-design.md), section 4, scenarios 2 and 3. **Slice 1 plan:** [2026-12-15-guided-tour-slice-1.md](2026-12-15-guided-tour-slice-1.md).

## Global Constraints

- **Starts only after the live switch is on `main`.** That is [2026-12-15-live-instalment-accounts.md](2026-12-15-live-instalment-accounts.md), reconciled for 0.4.0. Task 0 checks this.
- Pin and engine rules come from the live plan: `transaction-rules = "=0.4.0"`, and call only APIs listed at `https://docs.rs/transaction-rules/0.4.0`.
- Run Rust with `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. `cargo test` takes one name filter.
- Tours live in `engine/fixtures/tours/<id>.tour.json` and are included with `include_str!` in `engine/src/tours.rs`. They are never stored in SQLite.
- Step `screen` ∈ `history`, `terms`, `compare`, `schedule`. Step `anchor` is a `data-tour` key. Anchors never contain CSS selectors.
- A step's `with` names a seed id on the same product revision as the tour's seed. It is allowed only on the `compare` screen and routes to `…/compare?with=<id>`. The tour reads that account and never changes it.
- An action step carries three things, all of which the runner requires:
  - `control`: the id of a display action in the type's presentation;
  - `values`: the strings put into that dialog, by input name;
  - `action`: the API request the native test runs.

  `control`'s kind must equal `action.kind`.
- Value keys beyond plain input names:
  - `fixed:<YYYY-MM-DD>` (solve only) prefills one fixed instalment.
  - `override_type`, `rule`, `rule_change`, `from`, `to` and `expression` (override only) prefill the override form.
  - `rule` is `<Kind>:<name>`, for example `ScheduledTransaction:late_fee`.
- `expect.positions` holds exact decimal strings by position name. `expect.new_postings` counts rows added by the step, by transaction type; its `adjustment` key counts rows with `adjustment: true`. `expect.instalments` holds exact amounts of schedule rows by date.
- **A `forecast` step is preview-only.**
  - The forecast dialog has no apply button.
  - When played, the driver previews, pauses, then closes the dialog.
  - The native runner previews and does not apply.
  - The step needs no `expect`.
  - The overlay moves to the next step once the play finishes. By hand, the visitor presses Next.
- Text is plain. `{name}` placeholders (letters, digits, underscore) take the step's `values`. Placeholders never name a `fixed:` key.
- `localStorage` key `tour` holds `{"tourId","accountId","step"}`. Nothing else is stored.
- Below 640 px the step card docks to the bottom. Under `prefers-reduced-motion`, values appear at once and the pointer stays still.
- Figures in `expect` come from the native runner (`print_tour_figures`). Never hand-compute them.
- Money in the UI shows as `USD 1,000.00` through `formatMoney` or `<Money>`.
- The YAML is the API source of truth. After editing `api/openapi.yaml`, run `bun run generate:api`, which rewrites `api/openapi.json` and `src/api/schema.d.ts`, then `bun run lint:api`.
- Run `rustfmt` only on the Rust files you touch, never a repo-wide `cargo fmt`. `public/engine/` is a git-ignored local WASM build, so run `bun run build:engine` before any Playwright run that needs engine changes.
- Playwright: copy `playwright.config.ts` to an untracked `playwright.local.config.ts` with `const port = 4367;` and run `bunx playwright test -c playwright.local.config.ts --project chromium <spec>`. Never commit the copy.
- Commit messages end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Before the push to `main`:** a Claude whole-branch review and a Codex review. Run `codex exec review --base origin/main "<focus>"`, verify its Critical and Important findings, fix the real ones, and log the rest with a reason. If `codex` cannot run, stop and report.

## Decisions this plan makes

- **The mortgage tour runs on Calendar Mortgage (`calendar-mortgage`), not Fixed Mortgage.** Spec scenario 2 ends on "the calendar-shifted instalment", and only `calendar-mortgage-v1` has a calendar (`fixed-mortgage-v1` has none). Both are fixed-rate 30-year mortgages opened 2026-01-15 for USD 500,000. Task 0 records this in the spec.
- **Extending maturity needs a `date` action.** Calendar Mortgage's presentation has none, so Task 3 adds `{"id": "maturity", "kind": "date", "date": "end_date", "label": "Extend maturity"}`. This is a presentation change, not a configuration change.
- **The payment holiday is applied, not only previewed.** That lets the next steps (maturity, compare) build on it.
- **Baselines for compare are the seeded accounts:** `calendar-mortgage` for the mortgage tour and `credit-card-twin` for the card. A visitor who changed a seed sees a different baseline. The live plan's upgrade already replaces untouched seeds; this plan accepts the rest.

## Files

| File | Responsibility |
|---|---|
| `engine/src/tours.rs` | `Step.with`, `Expect.instalments`, `SCREENS` + `schedule`, stricter `problems()` |
| `engine/src/tests/tours.rs` | Validation tests; the runner checks instalments and previews forecast steps |
| `api/openapi.yaml` (+ generated) | `TourStep.with`, `screen` enum, `expect.instalments` |
| `src/lib/tour.ts` (+ test) | `screenPath`, instalment expectations, `isPreviewOnly` |
| `src/components/tour/tour-provider.tsx`, `tour-overlay.tsx`, `tour-driver.ts` | Route with `with`; preview-only steps; wait for the preview result anchor |
| `src/components/account-action-dialog.tsx` | `dialog:preview-result` anchor; `fixed:<date>` prefill; `initial` for the override form |
| `src/components/account-override-form.tsx` | Named selects and an `initial` prop |
| `src/components/configured-accounts.tsx` | Anchors `schedule`, `nav:schedule`, `comparison` |
| `engine/fixtures/calendar-mortgage.presentation.json` | The `maturity` date action |
| `engine/fixtures/tours/calendar-mortgage-future.tour.json` (new) | Tour 2 |
| `engine/fixtures/tours/credit-card-waiver.tour.json` (new) | Tour 3 |
| `e2e/tour.spec.ts` | Three tours end to end, one step each by hand |
| `PLAN.md`, `INFORMATION-ARCHITECTURE.md`, the spec | Record the slice |

---

### Task 0: Preconditions and spec alignment (controller)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-15-guided-tour-design.md`

- [ ] **Step 1: Check that the live switch has landed.** On a branch rebased on `origin/main`, run each command:

```bash
grep -n 'transaction-rules = "=0.4.0"' engine/Cargo.toml
grep -rn "modes: \['forecast'\]" src engine/src/accounts.rs
grep -n "'schedule'" src/main.tsx src/components/configured-accounts.tsx
grep -n "posted" api/openapi.yaml | head -3
```

The expected output is:
- the first command prints the pin;
- the second prints nothing;
- the third prints the Schedule section route;
- the fourth shows `posted` on `Instalment`.

If any of these fails, stop: this slice waits.

- [ ] **Step 2: Check that the seeds this plan uses are live at 2026-12-31.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml every_instalment_seed_is_live_at_year_end -- --test-threads 4`. The test comes from live plan Task 8. Expected: PASS. Then confirm that `engine/fixtures/credit-card.seed.json` and `credit-card-twin.seed.json` still open with `"mode": "live"`.

- [ ] **Step 3: Align the spec.** In section 4 and "Engine assumptions", make these edits:
  - Replace "Transaction-rules 0.3.2" with "transaction-rules 0.4.0".
  - Title scenario 2 "(Calendar Mortgage)" and add one sentence: "Calendar Mortgage is used because only it has a calendar, which step 8 needs."
  - Add to step 3: "A forecast is preview-only: the dialog has no apply."
  - Add to section 3's document format: the `schedule` screen, `with`, `expect.instalments`, the `fixed:<date>` and override value keys, and the preview-only rule.
  - In "Delivery", change "after the switch to live accounts on transaction-rules 0.3.2" to "0.4.0".

  Commit with the message "Align the guided tour spec with live accounts on 0.4.0". This commit is docs-only, so it may be pushed on its own.

---

### Task 1: Widen the tour document in the engine and API

**Files:**
- Modify: `engine/src/tours.rs` (`SCREENS`, `Expect`, `Step`, `problems`)
- Modify: `engine/src/tests/tours.rs` (validation tests; `run`, `every_tour_reaches_its_expected_figures`, `print_tour_figures`)
- Modify: `api/openapi.yaml` (`TourStep`), then regenerate
- Modify: `src/account-api.ts` (if it re-declares `TourStep` instead of deriving it from `schema.d.ts`)

**Interfaces:**
- Produces: `Step.with: Option<String>`, `Expect.instalments: BTreeMap<String, String>`, and `SCREENS = ["history", "terms", "compare", "schedule"]`.
- Produces: in TS, `TourStep['with']?: string`, `TourStep['screen']` including `'schedule'`, and `TourStep['expect']['instalments']?: Record<string, string>`.
- Produces: the runner previews and does not apply a step whose `action.kind == "forecast"`. Its results carry `instalments: Value`, the applied snapshot's `instalments` (or `Null`).

- [ ] **Step 1: Write the failing validation tests.** Append to `engine/src/tests/tours.rs`:

```rust
fn tiered_tour_with(edit: impl FnOnce(&mut serde_json::Value)) -> tours::Tour {
    let mut document = serde_json::to_value(tours::find("tiered-savings-backdate").unwrap()).unwrap();
    edit(&mut document);
    serde_json::from_value(document).unwrap()
}

#[test]
fn a_step_may_name_the_schedule_screen() {
    let tour = tiered_tour_with(|doc| doc["steps"][0]["screen"] = json!("schedule"));
    assert!(!tours::problems(&tour).iter().any(|p| p.contains("unknown screen")), "{:?}", tours::problems(&tour));
}

#[test]
fn with_must_be_a_seed_on_the_same_revision_and_only_on_compare() {
    let unknown = tiered_tour_with(|doc| { doc["steps"][0]["screen"] = json!("compare"); doc["steps"][0]["with"] = json!("nope"); });
    assert!(tours::problems(&unknown).iter().any(|p| p.contains("unknown seed nope")));
    let other = tiered_tour_with(|doc| { doc["steps"][0]["screen"] = json!("compare"); doc["steps"][0]["with"] = json!("credit-card"); });
    assert!(tours::problems(&other).iter().any(|p| p.contains("another product revision")));
    let wrong_screen = tiered_tour_with(|doc| doc["steps"][0]["with"] = json!("tiered-savings"));
    assert!(tours::problems(&wrong_screen).iter().any(|p| p.contains("only on the compare screen")));
}

#[test]
fn values_must_be_strings_named_after_the_controls_inputs() {
    let tour = tiered_tour_with(|doc| {
        doc["steps"][2]["values"]["colour"] = json!("blue");
        doc["steps"][2]["values"]["amount"] = json!(1000);
    });
    let problems = tours::problems(&tour);
    assert!(problems.iter().any(|p| p.contains("no input colour")), "{problems:?}");
    assert!(problems.iter().any(|p| p.contains("amount is not a string")), "{problems:?}");
}

#[test]
fn placeholders_must_name_values_and_step_ids_must_be_unique() {
    let tour = tiered_tour_with(|doc| {
        doc["steps"][2]["text"] = json!("Post {missing}.");
        doc["steps"][1]["id"] = doc["steps"][0]["id"].clone();
    });
    let problems = tours::problems(&tour);
    assert!(problems.iter().any(|p| p.contains("placeholder missing")), "{problems:?}");
    assert!(problems.iter().any(|p| p.contains("duplicate step id")), "{problems:?}");
}

#[test]
fn instalment_expectations_need_an_instalment_type() {
    let tour = tiered_tour_with(|doc| doc["steps"][2]["expect"]["instalments"] = json!({ "2027-01-15": "1" }));
    assert!(tours::problems(&tour).iter().any(|p| p.contains("has no instalments")));
}
```

  `credit-card` is a seed of `credit-card-v1`, and `tiered-savings` is the tiered tour's own seed. Use `tiered-savings` as the same-revision example only in the screen test. If step indices differ in the fixture, use the deposit step's index for `[2]`.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml tours:: -- --test-threads 4`. Expected: the new tests fail to compile on `with` and `instalments`, or fail their assertions.

- [ ] **Step 3: Widen the types.** In `engine/src/tours.rs`:

```rust
pub(crate) const SCREENS: &[&str] = &["history", "terms", "compare", "schedule"];

/// The inputs each display-action kind offers, by the name its dialog gives them.
const INPUTS: &[(&str, &[&str])] = &[
    ("post", &["amount", "value_date", "type"]),
    ("property", &["value", "from", "property"]),
    ("date", &["value", "from", "date"]),
    ("advance", &["to"]),
    ("forecast", &["to"]),
    ("solve", &["from"]),
    ("override", &["override_type", "rule", "rule_change", "from", "to", "expression"]),
];
```

  Add the following to `Expect`:

```rust
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub instalments: BTreeMap<String, String>,
```

  Add the following to `Step`, after `anchor`:

```rust
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub with: Option<String>,
```

- [ ] **Step 4: Extend `problems()`.**
  - Bind the tour's seed: `let Some((bundle, tour_seed)) = seed::find_seed(&tour.seed) else { … }`.
  - Before the step loop, compute `let instalment_type = configuration.get("instalment").is_some_and(|v| !v.is_null());` and `let mut seen = std::collections::HashSet::new();`.
  - Inside the loop, after the screen check, add:

```rust
        if !seen.insert(step.id.as_str()) {
            say(format!("duplicate step id {}", step.id));
        }
        if let Some(other) = &step.with {
            if step.screen != "compare" {
                say("with is only on the compare screen".to_owned());
            }
            match seed::find_seed(other) {
                None => say(format!("unknown seed {other}")),
                Some((_, found)) if found.product_revision != tour_seed.product_revision => {
                    say(format!("with {other} is on another product revision"));
                }
                Some(_) => {}
            }
        }
        let values = step.values.clone().unwrap_or_default();
        for name in placeholders(&step.text) {
            if !values.contains_key(&name) {
                say(format!("placeholder {name} has no value"));
            }
        }
        if let Some(kind) = step.control.as_ref()
            .and_then(|control| controls.iter().find(|item| item["id"] == control.as_str()))
            .and_then(|item| item["kind"].as_str())
        {
            let inputs = INPUTS.iter().find(|(k, _)| *k == kind).map_or(&[][..], |(_, names)| *names);
            for (name, value) in &values {
                if !value.is_string() {
                    say(format!("value {name} is not a string"));
                }
                let fixed = kind == "solve" && name.strip_prefix("fixed:").is_some_and(|d| d.len() == 10);
                if !fixed && !inputs.contains(&name.as_str()) {
                    say(format!("control {} has no input {name}", step.control.as_deref().unwrap_or("")));
                }
            }
        }
        if step.expect.as_ref().is_some_and(|e| !e.instalments.is_empty()) && !instalment_type {
            say(format!("{} has no instalments", bundle_name(&configuration)));
        }
```

  Add these helpers at the bottom of the module:

```rust
/// The `{name}` placeholders in a step's text.
fn placeholders(text: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find('{') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else { break };
        let name = &after[..end];
        if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            names.push(name.to_owned());
        }
        rest = &after[end + 1..];
    }
    names
}

fn bundle_name(configuration: &Value) -> String {
    configuration["name"].as_str().unwrap_or("the account type").to_owned()
}
```

  Keep the existing control and action checks unchanged.

- [ ] **Step 5: Teach the runner forecast previews and instalments.** In `engine/src/tests/tours.rs` `run`:
  - Return 4-tuples `(String, Value, Value, Added)`, where the third element is `applied["snapshot"]["instalments"].clone()`.
  - For a step whose `action["kind"] == "forecast"`, call `preview_action` only. Assert the preview succeeded and push `(step.id, Value::Null, Value::Null, Added::new())` without applying.

  In `every_tour_reaches_its_expected_figures`:
  - Skip forecast steps for `expect`. Replace `.expect("an action step has expect")` with `let Some(expect) = step.expect.as_ref() else { assert_eq!(step.action.as_ref().unwrap()["kind"], "forecast", "{} {id}: an action step has expect", tour.id); continue; };`.
  - After the `new_postings` loop, add:

```rust
            for (date, value) in &expect.instalments {
                let row = instalments.as_array().into_iter().flatten()
                    .find(|row| row["date"] == date.as_str())
                    .unwrap_or_else(|| panic!("{} {id}: no instalment on {date}", tour.id));
                assert_eq!(
                    Decimal::from_str(row["amount"].as_str().unwrap()).unwrap().normalize(),
                    Decimal::from_str(value).unwrap().normalize(),
                    "{} {id}: instalment {date}", tour.id
                );
            }
```

  Make `print_tour_figures` also print each step's open instalments, as `date amount fixed adjusted`. Print only the first 8 rows with `posted == false`.

- [ ] **Step 6: Widen the API schema.** In `api/openapi.yaml` `TourStep`:
  - change `screen` to `{ type: string, enum: [history, terms, compare, schedule] }`;
  - add `with: { type: string, description: 'A seed account to compare with; compare screen only.' }`;
  - under `expect.properties`, add `instalments: { type: object, additionalProperties: { type: string } }`.

  Run `bun run generate:api` and `bun run lint:api`. Expected: lint passes. If `src/account-api.ts` re-declares tour types by hand, derive them from `components['schemas']` instead.

- [ ] **Step 7: Run everything.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`, `bun test src` and `bun run build`. Expected: all pass. The tiered tour is unchanged and still meets its figures. The conformance test still covers `GET /tours/{id}`, so add nothing there.

- [ ] **Step 8: Commit.** Message: "Let tour steps name the schedule, a comparison account and expected instalments".

---

### Task 2: Teach the player the new step shapes

**Files:**
- Modify: `src/lib/tour.ts`, `src/lib/tour.test.ts`
- Modify: `src/components/tour/tour-provider.tsx` (`screenPath`)
- Modify: `src/components/tour/tour-overlay.tsx` (`onNext` for preview-only steps)
- Modify: `src/components/tour/tour-driver.ts` (`playStep`, `names`)
- Modify: `src/components/account-action-dialog.tsx` (`data-tour="dialog:preview-result"` on the preview section)
- Modify: `src/components/configured-accounts.tsx` (anchors `schedule`, `nav:schedule`, `comparison`)

**Interfaces:**
- Consumes: Task 1's `TourStep` type.
- Produces: `screenPath(accountId: string, step: TourStep): string` in `src/lib/tour.ts`, moved out of the provider. It is `configuredAccountPath(accountId) + (screen === 'history' ? '' : '/' + screen) + (with ? '?with=' + encodeURIComponent(with) : '')`. Import `configuredAccountPath` from `src/components/account-paths.ts`.
- Produces: `isPreviewOnly(step: TourStep): boolean`, true when `step.action?.kind === 'forecast'`.
- Produces: `meetsExpectation` also checks `expect.instalments` against `after.snapshot.instalments`.
- Produces: anchors `schedule` (the Schedule table), `nav:schedule` (the Schedule link), `comparison` (the comparison section) and `dialog:preview-result` (the dialog's preview section).

- [ ] **Step 1: Write the failing unit tests.** Append to `src/lib/tour.test.ts`, using the file's existing step and account builders. If its builders have other names, adapt these calls to them.

```ts
test('screenPath routes the schedule and a compare account', () => {
  expect(screenPath('a1', { ...step, screen: 'schedule' })).toBe('#/accounts/detail/a1/schedule');
  expect(screenPath('a1', { ...step, screen: 'compare', with: 'calendar-mortgage' }))
    .toBe('#/accounts/detail/a1/compare?with=calendar-mortgage');
  expect(screenPath('a1', { ...step, screen: 'history' })).toBe('#/accounts/detail/a1');
});

test('instalment expectations compare amounts by date', () => {
  const withRows = (amount: string) => ({ ...account, snapshot: { ...account.snapshot,
    instalments: [{ date: '2027-03-15', amount, fixed: true, adjusted: false, posted: false }] } });
  const expecting = { ...step, expect: { instalments: { '2027-03-15': '6000' } } };
  expect(meetsExpectation(expecting, account, withRows('6000.00'))).toBe(true);
  expect(meetsExpectation(expecting, account, withRows('5999'))).toBe(false);
  expect(meetsExpectation(expecting, account, account)).toBe(false);
});

test('a forecast step is preview-only', () => {
  expect(isPreviewOnly({ ...step, action: { kind: 'forecast', to: '2027-12-31' } })).toBe(true);
  expect(isPreviewOnly(step)).toBe(false);
});
```

  Run `bun test src/lib/tour.test.ts`. Expected: FAIL (missing exports).

- [ ] **Step 2: Implement them** in `src/lib/tour.ts`:

```ts
import { configuredAccountPath } from '../components/account-paths';

export const screenPath = (accountId: string, step: TourStep) =>
  configuredAccountPath(accountId) + (step.screen === 'history' ? '' : '/' + step.screen)
  + (step.with ? '?with=' + encodeURIComponent(step.with) : '');

export const isPreviewOnly = (step: TourStep) => step.action?.kind === 'forecast';
```

  Then, in `meetsExpectation`, before `return true`:

```ts
  const scheduled = after.snapshot.instalments ?? [];
  for (const [date, amount] of Object.entries(expect.instalments ?? {})) {
    const row = scheduled.find(candidate => candidate.date === date);
    if (!row || normal(row.amount) !== normal(amount)) return false;
  }
```

  If `after.snapshot` is a union where only one member declares `instalments`, read it as `'instalments' in after.snapshot ? after.snapshot.instalments ?? [] : []`. Delete the provider's local `screenPath` and import this one. Its routing effect passes `step`.

  Run `bun test src/lib/tour.test.ts`. Expected: PASS.

- [ ] **Step 3: Add the anchors.**
  - `configured-accounts.tsx`:
    - put `data-tour="nav:schedule"` on the Schedule link that live plan Task 7 added;
    - put `data-tour="schedule"` on the `ScheduleTable` root `<section>`;
    - wrap `<AccountComparisonSection …>` so it renders inside an element with `data-tour="comparison"`, or pass the attribute to its root if it spreads props.
  - `account-action-dialog.tsx`: put `data-tour="dialog:preview-result"` on `<section className="dialog-preview">`.

- [ ] **Step 4: Change the driver.** In `src/components/tour/tour-driver.ts`:
  - Replace `await find('table', signal, dialog);` with `await find('[data-tour="dialog:preview-result"]', signal, dialog);`.
  - Add these entries to `names`: `'dialog:preview-result': 'the preview'`, `schedule: 'the instalment schedule'`, `'nav:schedule': 'the Schedule tab'`, `comparison: 'the comparison'`.
  - Directly after the existing `if (!still) await sleep(1200, signal);` and before the apply click, add the preview-only exit:

```ts
    if (isPreviewOnly(step)) {
      dismiss(dialog);
      const closed = performance.now();
      while (document.contains(dialog) && performance.now() - closed < TIMEOUT) await sleep(50, signal);
      return;
    }
``` A select whose value already equals the step's value needs no typing: in the values loop, `if (field.value === String(value)) continue;`.

- [ ] **Step 5: Advance after a preview-only play.** In `tour-overlay.tsx` `onNext`, after `await playStep(…)` resolves for a step where `isPreviewOnly(step)` is true, call the provider's `next()`. For other action steps, keep waiting for `applied`. By hand, Next on a preview-only step goes straight to the next step: the play is optional.

- [ ] **Step 6: Check nothing regressed.** Run `bun test src`, `bun run build`, then `bun run build:engine && bunx playwright test -c playwright.local.config.ts --project chromium e2e/tour.spec.ts e2e/action-dialog.spec.ts`. Expected: all pass. The tiered tour's Next play now waits for `dialog:preview-result`.

- [ ] **Step 7: Commit.** Message: "Route tour steps to the schedule and a comparison, and play forecast steps as previews".

---

### Task 3: The mortgage tour in the engine

**Files:**
- Modify: `engine/fixtures/calendar-mortgage.presentation.json` (`actions`)
- Create: `engine/fixtures/tours/calendar-mortgage-future.tour.json`
- Modify: `engine/src/tours.rs` (`DOCUMENTS`)
- Modify: `engine/src/tests/tours.rs` (an ignored schedule printer)

**Interfaces:**
- Consumes: Task 1's document shape; the seeded `calendar-mortgage` account (live at 2026-12-31).
- Produces: tour `calendar-mortgage-future`, titled "Change a mortgage's future", with 8 steps, order 2, and display action `maturity` on `calendar-mortgage-v1`.

- [ ] **Step 1: Print the open schedule.** Add an ignored test:

```rust
#[test]
#[ignore = "prints a seed account's open instalments, for writing tour documents"]
fn print_open_instalments() {
    let service = Service::new(std::sync::Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    let view = block_on(service.get_account("calendar-mortgage")).unwrap();
    let rows = view["record"]["snapshot"]["instalments"].as_array().unwrap();
    for row in rows.iter().filter(|row| row["posted"] == false).take(14) {
        println!("{} {} fixed={} adjusted={}", row["date"], row["amount"], row["fixed"], row["adjusted"]);
    }
    println!("end_date {}", view["record"]["snapshot"]["dates"]);
}
```

  If the account view nests differently, find `instalments` with one `println!("{view:#}")` first. Then remove that line.

  Run `cargo test -j 4 --manifest-path engine/Cargo.toml print_open_instalments -- --ignored --nocapture --test-threads 4`. Record three things:
  - the first open date;
  - whether `2027-03-15` and `2027-06-15` are open, unadjusted rows;
  - the first row with `adjusted=true`, which becomes `ADJUSTED_DATE` below.

  If 2027-03-15 or 2027-06-15 is adjusted or missing, use the next unadjusted row in that month in every step below.

- [ ] **Step 2: Add the maturity action.** Append this to `actions` in `engine/fixtures/calendar-mortgage.presentation.json`:

```json
{ "id": "maturity", "kind": "date", "date": "end_date", "label": "Extend maturity", "placement": "terms" }
```

  Run `cargo test -j 4 --manifest-path engine/Cargo.toml presentation -- --test-threads 4`. Expected: PASS. The presentation validator accepts `date` actions on a declared date.

- [ ] **Step 3: Write the tour document** at `engine/fixtures/tours/calendar-mortgage-future.tour.json`:

```json
{
  "id": "calendar-mortgage-future",
  "title": "Change a mortgage's future",
  "summary": "Fix a payment, take a payment holiday and extend the term of a live mortgage. Instalments already paid stay exactly as they were.",
  "order": 2,
  "seed": "calendar-mortgage",
  "steps": [
    { "id": "intro", "screen": "history", "anchor": "positions",
      "text": "This mortgage opened on 15 January 2026 and has paid every instalment due in 2026. Today is 31 December 2026, and the overview shows the next payment." },
    { "id": "posted", "screen": "schedule", "anchor": "schedule",
      "text": "The 2026 instalments are marked Posted. They are history and can't change. Every row after today can still be fixed or re-solved." },
    { "id": "forecast", "screen": "history", "anchor": "action:forecast",
      "text": "Run a forecast through {to}. It projects a copy of the account from today. The account itself does not change.",
      "control": "forecast", "values": { "to": "2027-12-31" },
      "action": { "kind": "forecast", "to": "2027-12-31" } },
    { "id": "fix", "screen": "history", "anchor": "action:solve",
      "text": "Pay 6,000 on 15 March 2027 instead of the regular amount. Re-solve from {from}: the engine fixes that payment and re-solves every later one. The 2026 payments stay as they were.",
      "control": "solve", "values": { "from": "2027-01-01", "fixed:2027-03-15": "6000" },
      "action": { "kind": "solve", "from": "2027-01-01", "fixed": { "2027-03-15": "6000" }, "adjust_final": true },
      "expect": { "instalments": { "2027-03-15": "6000" } } },
    { "id": "holiday", "screen": "history", "anchor": "action:solve",
      "text": "Take a payment holiday in June 2027: fix that instalment at zero and re-solve. The later payments rise to cover it.",
      "control": "solve", "values": { "from": "2027-01-01", "fixed:2027-06-15": "0" },
      "action": { "kind": "solve", "from": "2027-01-01", "fixed": { "2027-03-15": "6000", "2027-06-15": "0" }, "adjust_final": true },
      "expect": { "instalments": { "2027-03-15": "6000", "2027-06-15": "0" } } },
    { "id": "maturity", "screen": "terms", "anchor": "action:maturity",
      "text": "Extend the mortgage by five years, to {value}. The engine re-solves the open instalments over the longer term, so each payment falls.",
      "control": "maturity", "values": { "value": "2061-01-15", "from": "2026-12-31" },
      "action": { "kind": "date", "name": "end_date", "from": "2026-12-31", "value": "2061-01-15" },
      "expect": { "instalments": { "2027-03-15": "6000", "2027-06-15": "0" } } },
    { "id": "compare", "screen": "compare", "with": "calendar-mortgage", "anchor": "comparison",
      "text": "Compare with the seeded Calendar Mortgage, which kept its original plan: the regular payment, the interest still to pay and the payoff date all differ." },
    { "id": "calendar", "screen": "schedule", "anchor": "schedule",
      "text": "One more detail: ADJUSTED_TEXT The calendar moved it to the next business day in the same month, and the rest of the schedule kept its dates. The tour ends here, but the account is yours to keep exploring." }
  ]
}
```

  Replace `ADJUSTED_TEXT` with one plain sentence built from Step 1's first adjusted row. An example: "The 15 May 2027 instalment falls on a Saturday, so it is due on Monday 17 May." Check the weekday. Also check the comparison text against what the compare screen actually lists in Step 6. If a row it names isn't shown, reword it to the rows that are.

  Add the file to `DOCUMENTS` in `engine/src/tours.rs`, after the tiered tour.

- [ ] **Step 4: Run validation and the runner, and see it fail on figures.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml tours:: -- --test-threads 4`.
  - Expected: validation passes.
  - `every_tour_reaches_its_expected_figures` passes or fails on instalments only.

  If preview of a step is refused, read the engine's message and adjust the step:
  - A maturity `from` that must be after the business date becomes `2027-01-01`.
  - A fixed date that isn't a slot takes Step 1's replacement.

  Record each adjustment in the report.

- [ ] **Step 5: Pin the figures.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml print_tour_figures -- --ignored --nocapture --test-threads 4`. In the fixture, make these changes:
  - `fix`: add the re-solved `2027-04-15` amount (or the next open row after the fixed one) to `expect.instalments`.
  - `holiday`: add the re-solved `2027-07-15` amount.
  - `maturity`: add the `2027-07-15` amount after the extension. It must be below the holiday step's figure. If it isn't, stop and report an engine discrepancy, and don't pin it.

  Copy the exact strings. Run the tours tests again. Expected: PASS.

- [ ] **Step 6: Run everything and commit.** Run the full cargo suite. Expected: PASS. Commit with the message "Add the mortgage tour: fix a payment, take a holiday and extend the term of a live mortgage".

---

### Task 4: The mortgage tour in the browser

**Files:**
- Modify: `src/components/account-action-dialog.tsx` (fixed rows: `initial` prefill, input names)
- Modify: `e2e/tour.spec.ts`

**Interfaces:**
- Consumes: the `fixed:<date>` value keys. The dialog's `fixed` state is `[date, amount][]`. Live plan Task 7 seeds it from `openInstalments(snapshot)`.
- Produces: in a solve dialog, each fixed row's amount input is named `fixed:<date>`. `initial` keys `fixed:<date>` add or replace rows on open.

- [ ] **Step 1: Write the failing browser tests.** Append to `e2e/tour.spec.ts`:

```ts
test('the mortgage tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 1; i < 8; i++) {
    await expect(card).toContainText(`${i} of 8`);
    await card.getByRole('button', { name: 'Next' }).click();
  }
  await expect(card).toContainText('8 of 8');
  await expect(page.locator('[data-tour="schedule"]')).toContainText('Posted');
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
});

test('a visitor takes the payment holiday by hand through the prefilled dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 1; i < 5; i++) await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('5 of 8');
  await page.locator('[data-tour="action:solve"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.locator('[name="fixed:2027-06-15"]')).toHaveValue('0');
  await expect(dialog.locator('[name="fixed:2027-03-15"]')).toHaveValue(/^6000/);
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:preview-result"]')).toBeVisible();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('6 of 8');
});
```

  If Task 3 Step 1 replaced either date, use the replacement here too.

  Run `bun run build:engine && bunx playwright test -c playwright.local.config.ts --project chromium e2e/tour.spec.ts -g mortgage`. Expected: FAIL. The first test stops at step 4, because no `fixed:2027-03-15` input exists. The second fails on the prefill.

- [ ] **Step 2: Prefill fixed rows.** In `account-action-dialog.tsx`, change the `fixed` state initialiser, which has the shape live plan Task 7 left:

```ts
  const [fixed, setFixed] = useState<[string, string][]>(() => {
    if (action.kind !== 'solve' || !hasSchedule(snapshot)) return [];
    const kept: [string, string][] = display.schedule.fixable
      ? openInstalments(snapshot).filter(row => row.fixed).map(row => [row.date, row.amount]) : [];
    const asked = Object.entries(initial ?? {}).filter(([key]) => key.startsWith('fixed:'))
      .map(([key, amount]): [string, string] => [key.slice('fixed:'.length), amount]);
    return [...kept.filter(([date]) => !asked.some(([other]) => other === date)), ...asked];
  });
```

  Give the fixed amount input `name={'fixed:' + date}`. `buildAction` reads only the named inputs it knows, so the extra names are harmless. The request still takes `fixed` from state.

- [ ] **Step 3: Run the tests.** Run the same command as Step 1. Expected: PASS. Then run all of `e2e/tour.spec.ts` and `e2e/action-dialog.spec.ts` in Chromium. Expected: PASS.

- [ ] **Step 4: Look at it once with motion on.** Run `bun run dev` and walk the mortgage tour with Next, motion on. Confirm the following:
  - the forecast preview shows Today and the projected date, then closes on its own;
  - the payment-holiday row shows 0.00;
  - the compare screen names the seeded account;
  - the last step's spotlight sits on the schedule.

  Note anything off in the report.

- [ ] **Step 5: Commit.** Message: "Prefill fixed instalments in the solve dialog and play the mortgage tour".

---

### Task 5: The card tour in the engine

**Files:**
- Create: `engine/fixtures/tours/credit-card-waiver.tour.json`
- Modify: `engine/src/tours.rs` (`DOCUMENTS`)

**Interfaces:**
- Consumes: seeds `credit-card` and `credit-card-twin` (live at 2026-12-31). Display actions: `override` (terms), `day_end`, `payment`.
- Produces: tour `credit-card-waiver`, titled "Waive a late fee", with 7 steps, order 3.

- [ ] **Step 1: Write the tour document** at `engine/fixtures/tours/credit-card-waiver.tour.json`:

```json
{
  "id": "credit-card-waiver",
  "title": "Waive a late fee",
  "summary": "Waive one card's late fee for a month, compare it with its twin, then follow a payment through the waterfall.",
  "order": 3,
  "seed": "credit-card",
  "steps": [
    { "id": "intro", "screen": "history", "anchor": "positions",
      "text": "This card's balance is split into buckets: purchases, cash advances, balance transfers and fees, each with its own interest. Today is 31 December 2026." },
    { "id": "waiver", "screen": "terms", "anchor": "action:override",
      "text": "Waive the late fee from today until 1 February 2027. The waiver is an account override with its own dates. The product itself is unchanged.",
      "control": "override",
      "values": { "override_type": "rule", "rule": "ScheduledTransaction:late_fee", "rule_change": "suppress", "from": "2026-12-31", "to": "2027-02-01" },
      "action": { "kind": "override", "from": "2026-12-31", "to": "2027-02-01",
        "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "late_fee" } },
      "expect": { "new_postings": { "late_fee": 0 } } },
    { "id": "due", "screen": "history", "anchor": "action:day_end",
      "text": "Run day ends to {to}, past the 15 January due date with nothing paid. No late fee posts.",
      "control": "day_end", "values": { "to": "2027-01-18" },
      "action": { "kind": "advance", "to": "2027-01-18" },
      "expect": { "new_postings": { "late_fee": 0 } } },
    { "id": "compare", "screen": "compare", "with": "credit-card-twin", "anchor": "comparison",
      "text": "Compare with the seeded twin on the same product. TWIN_TEXT The waiver shows as an override on this card only." },
    { "id": "payment", "screen": "history", "anchor": "action:payment",
      "text": "Post a payment of {amount}. The engine splits it across the buckets in a fixed order.",
      "control": "payment", "values": { "amount": "500", "value_date": "2027-01-18" },
      "action": { "kind": "post", "transaction_type": "payment", "amount": "500", "value_date": "2027-01-18" },
      "expect": { "new_postings": { "payment": 1 } } },
    { "id": "waterfall", "screen": "history", "anchor": "ledger",
      "text": "The payment's child postings show the waterfall: WATERFALL_TEXT" },
    { "id": "wrap", "screen": "history", "anchor": "nav:terms",
      "text": "Purchase interest is missing from the ledger for paid-in-full cycles: a grace-period rule waives it before it posts. Terms shows that rule and the waiver you added. The tour ends here, but the account is yours to keep exploring." }
  ]
}
```

  Add the file to `DOCUMENTS` after the mortgage tour.

- [ ] **Step 2: Run the runner and read the figures.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml print_tour_figures -- --ignored --nocapture --test-threads 4`. From the output:
  - **waiver step:** check that the override preview and apply succeeded with no new rows. If the engine refuses a `from` of 2026-12-31, stop and report: `a_suppressed_late_fee_shows_as_an_override_and_a_posting` in `engine/src/tests/service.rs` uses exactly this override.
  - **due step:** pin `expect.positions.fees` to the printed figure, and keep `late_fee: 0`.
  - **payment step:** pin every child type the payment added, for example `pay_fees`, `pay_billed_interest`, `pay_cash`, `pay_purchases` and `pay_bt`, with its count in `new_postings`. Pin the resulting `purchases` position.
  - **WATERFALL_TEXT:** write one plain sentence that lists the child types the print shows, in ledger order, using their presentation labels from `credit-card.presentation.json` `transaction_types`.

- [ ] **Step 3: Write TWIN_TEXT from the comparison.** Add a throwaway assertion, or a `println!`, calling `service.compare_accounts(<tour account id>, "credit-card-twin")` after the due step. Read what it reports:
  - **fees, positions:** if the twin carries fees from 2026 late fees, use "The twin paid less in 2026 and was charged late fees; this card's January fee was waived."
  - **overrides:** if the twin carries no fees, use "The twin has no waiver: run its day ends past 15 January and it would be charged a late fee." The tour itself never changes the twin.

  Remove the throwaway code.

- [ ] **Step 4: Run validation and the runner.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml tours:: -- --test-threads 4`. Expected: PASS. Then run the full cargo suite. Expected: PASS.

- [ ] **Step 5: Commit.** Message: "Add the card tour: waive a late fee, compare with the twin and follow a payment".

---

### Task 6: The card tour in the browser

**Files:**
- Modify: `src/components/account-override-form.tsx` (`initial` prop, select names)
- Modify: `src/components/account-action-dialog.tsx` (pass `initial` to the override form)
- Modify: `e2e/tour.spec.ts`

**Interfaces:**
- Consumes: override value keys `override_type`, `rule` (`<Kind>:<name>`), `rule_change`, `from`, `to` and `expression`.
- Produces: `AccountOverrideForm` takes `initial?: Record<string, string>`. Its selects are named `override_type`, `rule` and `rule_change`.

- [ ] **Step 1: Write the failing browser tests.** Append to `e2e/tour.spec.ts`:

```ts
test('the card tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 1; i < 7; i++) {
    await expect(card).toContainText(`${i} of 7`);
    await card.getByRole('button', { name: 'Next' }).click();
  }
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
});

test('a visitor adds the late-fee waiver by hand through the prefilled override form', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('2 of 7');
  await page.locator('[data-tour="action:override"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.locator('[name="override_type"]')).toHaveValue('rule');
  await expect(dialog.locator('[name="rule"]')).toHaveValue('ScheduledTransaction:late_fee');
  await expect(dialog.locator('[name="rule_change"]')).toHaveValue('suppress');
  await expect(dialog.locator('[name="to"]')).toHaveValue('2027-02-01');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await expect(dialog.locator('[data-tour="dialog:preview-result"]')).toBeVisible();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('3 of 7');
});
```

  Run `bun run build:engine && bunx playwright test -c playwright.local.config.ts --project chromium e2e/tour.spec.ts -g card`. Expected: FAIL. The override form opens on its defaults and has no named selects.

- [ ] **Step 2: Prefill the override form.** In `account-override-form.tsx`:
  - add `initial?: Record<string, string>` to the props;
  - seed the state:

```ts
  const [mode, setMode] = useState<'rate' | 'rule' | 'add'>(() => {
    const asked = initial?.override_type;
    if (asked === 'rate' || asked === 'rule' || asked === 'add') return asked;
    return options.rates.length ? 'rate' : options.rules.length ? 'rule' : 'add';
  });
  const [rateName, setRateName] = useState(options.rates[0]?.name ?? '');
  const [ruleName, setRuleName] = useState(() =>
    options.rules.some(item => ruleKey(item) === initial?.rule) ? initial!.rule : options.rules[0] && ruleKey(options.rules[0]));
  const [operation, setOperation] = useState<'suppress' | 'replace_amount'>(
    initial?.rule_change === 'replace_amount' ? 'replace_amount' : 'suppress');
  const [from, setFrom] = useState(initial?.from ?? effectiveDate);
```

  - name the selects: `name="override_type"` on the Override type select, `name="rule"` on the Rule select, `name="rule_change"` on the Rule change select;
  - set `defaultValue={initial?.to}` on the `to` input, and `defaultValue={initial?.expression ?? rule.amountExpression}` on the expression input.

  In `account-action-dialog.tsx`, pass `initial={initial}` to `<AccountOverrideForm …>`.

  The driver sets a select's value with the native setter and dispatches `change`. The selects are controlled, so React's `onChange` updates state. The values already match because of the prefill, so the driver skips them (Task 2 Step 4).

- [ ] **Step 3: Run the tests.** Run the Step 1 command. Expected: PASS. Then run `e2e/tour.spec.ts`, `e2e/action-dialog.spec.ts` and the terms/override specs (`grep -l override e2e/*.spec.ts`) in Chromium. Expected: PASS.

- [ ] **Step 4: Commit.** Message: "Prefill the account override form and play the card tour".

---

### Task 7: All three tours, every browser

**Files:**
- Modify: `e2e/tour.spec.ts`
- Modify: `src/components/tour/*`, `src/styles.css` (only to fix what fails)

- [ ] **Step 1: Write the failing tests.** Append to `e2e/tour.spec.ts`:

```ts
test('the tour list offers all three tours in order', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  const starts = page.getByRole('button', { name: /^Start / });
  await expect(starts).toHaveText([/Back-value a deposit/, /Change a mortgage's future/, /Waive a late fee/]);
});

test('a reload on the mortgage schedule step resumes there', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: "Start Change a mortgage's future" }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('2 of 8');
  await expect(page).toHaveURL(/\/schedule$/);
  await page.reload();
  await expect(card).toContainText('2 of 8');
  await expect(page.locator('[data-tour="schedule"]')).toBeVisible();
});

test('at 375 px the compare step keeps its anchor visible above the docked card', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Waive a late fee' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 1; i < 4; i++) await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('4 of 7');
  await expect(page).toHaveURL(/compare\?with=credit-card-twin$/);
  await expect(page.locator('[data-tour="comparison"]')).toBeInViewport();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
});
```

  Run them in Chromium. Expected: the first passes once Tasks 3 and 5 are in. If the others fail, fix the cause in the tour components, not the test. A `scrollWidth` above 375 means a wide table needs its own `table-scroll` wrapper.

- [ ] **Step 2: Run the tour spec in every engine.** Run `bunx playwright test -c playwright.local.config.ts e2e/tour.spec.ts`, which covers Chromium, Firefox and WebKit. Expected: all pass. Fix any engine-specific failure in the components, and report its cause. Slice 1 found one such race.

- [ ] **Step 3: Run the full checks.** Run each of these:
  - `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`
  - `bun test src`
  - `bun run build`
  - `bun run lint:api`
  - `bunx playwright test -c playwright.local.config.ts --project chromium`

  Expected: all pass.

- [ ] **Step 4: Commit.** Message: "Check all three guided tours in every engine, after a reload and at 375 px".

---

### Task 8: Review, record and ship (controller)

**Files:**
- Modify: `PLAN.md` (*Optional walkthroughs*), `INFORMATION-ARCHITECTURE.md` (Guided tour paragraph), `docs/superpowers/specs/2026-12-15-guided-tour-design.md` (status line)

- [ ] **Step 1: Run the whole-branch reviews.**
  - Run a Claude final review on the most capable model, using `review-package <merge-base> HEAD` and the ledger's Minor list. In parallel, run `codex exec review --base origin/main "Review this branch for correctness bugs in the tour document format, the engine runner, the solve and override prefill, the preview-only forecast play, and regressions in the first tour and the account dialogs. Report file:line, severity and a failure scenario." > .superpowers/sdd/codex-review.md 2>&1`.
  - Verify each Critical and Important finding from either review against the code. Fix the real ones in a single fix subagent, then re-run the tests that cover them.
  - Log Minor and rejected findings in the ledger, giving reasons.

- [ ] **Step 2: Document.**
  - In `PLAN.md`, add a **Shipped** note to the Fixed mortgage and Revolving credit card walkthrough rows. Give the date and a spec link, and say that the mortgage tour runs on Calendar Mortgage, and why.
  - In `INFORMATION-ARCHITECTURE.md`, extend the Guided tour paragraph: "Three tours ship: back-value a deposit, change a mortgage's future, and waive a card's late fee."
  - Change the spec's status line to "slices 1 and 2 shipped; the Product Studio tour follows the Studio revamp."

- [ ] **Step 3: Push and verify on Pages.**
  - Rebase on `origin/main`, re-run Task 7 Step 3's checks, then fast-forward `main` and push.
  - Watch the Pages and the Firefox and WebKit runs with `gh run watch`.
  - On the deployed site, in the browser pane, play the mortgage and card tours with Next, motion on. Check three things:
    - the forecast step previews and closes;
    - the payment holiday shows 0.00;
    - the card's January late fee is absent.
  - Record what was and wasn't checked in PLAN.md, commit, and push.

```bash
git add PLAN.md INFORMATION-ARCHITECTURE.md docs/superpowers/specs/2026-12-15-guided-tour-design.md
git commit -m "Record the mortgage and card guided tours as shipped"
```
