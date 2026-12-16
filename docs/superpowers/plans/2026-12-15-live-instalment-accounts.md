# Live instalment accounts: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `transaction-rules` 0.3.2, every demo account opens as a live account, including the ten instalment seed accounts. Past instalments are frozen, future ones can be re-solved, fixed and unfixed, and a forecast on a live account projects a copy from today.

**Architecture:**
- **Adapter.** The Rust adapter (`engine/src/accounts.rs`) gains instalment support on `StoredMode::Live`: a schedule in the view, `solve`, `forecast` on a copy, and a re-solve after dated changes.
- **Presentation.** The presentation layer (`engine/src/presentation/`) stops tying `solve` and `forecast` to forecast mode.
- **Seeds and UI.** The seeds are converted in place to live, the UI reads the live schedule, and a seed-generation upgrade replaces untouched forecast seed accounts in returning browsers.

**Tech stack:** Rust (adapter over `transaction-rules` 0.3.2, axum/SQLite service, WASM worker), React/TypeScript, Playwright (Chromium, WebKit, Firefox), Bun.

Spec: `docs/superpowers/specs/2026-12-15-live-instalment-accounts-design.md`. Read it first. Its "Engine API assumptions" [A1]…[A7] and "Open decisions" D1…D4 are referenced below.

## Global constraints

- Pin `transaction-rules = "=0.3.2"`. Call no engine API that 0.3.2's docs.rs page does not list.
- Every line of adapter code that depends on an assumed 0.3.2 API carries a `// 0.3.2 [An]` comment until Task 0 has reconciled it. After Task 0, remove the comment or keep it as a doc reference, whichever Task 0 records.
- Run Rust with `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. `cargo test` takes **one** name filter. To run two filters, run the command twice; never write `cargo test a b`.
- Build the WASM engine with `bun run build:engine` and the app with `bun run build`. The API types come from `bun run generate:api`, which rewrites `api/openapi.json` **and** `src/api/schema.d.ts` from `api/openapi.yaml`. Edit only the YAML.
- Line numbers below are as of commit f784e17. Find code by its symbol name if lines have moved.
- Do not edit any `calendars` block in `engine/fixtures/**`. Do not change `engine/src/tests/catalog/p*.rs`. If a replay figure changes, stop and report it: that is a bug.
- Do not change any `engine/fixtures/**/*.json` configuration (non-presentation, non-seed) file, unless D4 is decided as (b).
- Live seed accounts end at business date `2026-12-31` with a last action of `{"kind":"advance","to":"2026-12-31"}`.
- A pinned instalment that moves without a scenario reason is an engine discrepancy. Report it; don't re-pin it.
- Money in the UI shows as `USD 1,000.00` through `formatMoney` or `<Money>`.
- Playwright: copy `playwright.config.ts` to an untracked `playwright.local.config.ts` with `const port = 4357;`. Never commit the copy. Ports 4317, 4327, 4337, 4347 and 4617 belong to other sessions.
- Each re-pinned figure gets a one-line reason comment in code and one line in the spec's "Re-pinned figures" section.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Default decisions, until the user says otherwise:
  - D1 (b): add `fixed-mortgage-forecast`;
  - D2 (a): replace untouched seed accounts;
  - D3 (a): a Schedule section;
  - D4 (a): prove backdated re-solve in a Rust test only;
  - D5 (a): no new forecast action on the bundled non-instalment documents.

## Task order and parallelism

- **Task 1 runs before anything else**, and before 0.3.2 exists, so that "before" is measured on today's code.
- **Task 0 gates every other task.** Don't start Task 2 until Task 0 has edited this plan.
- The order is 0 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12.
  - Task 6 must come before Task 7, which uses the regenerated `Instalment` and `LivePreview` types.
  - Task 9 must come after Task 8, because it needs the seed forms to want live, and both tasks edit `seed.rs` and `tests/service.rs`.
  - Only Task 6 and Task 8 may run in parallel after Task 5, because they touch different files. Merge Task 8 after Task 6.

---

### Task 0: Reconcile with the published 0.3.2 API

**Files:**
- Modify: this plan (`docs/superpowers/plans/2026-12-15-live-instalment-accounts.md`), every task that names an assumption.
- Modify: the spec's "Engine API assumptions" section, to record the outcome.

- [ ] **Step 1: Confirm 0.3.2 is published.**

```bash
curl -s https://crates.io/api/v1/crates/transaction-rules -H 'User-Agent: crate-check' | python3 -c "import sys,json;print([v['num'] for v in json.load(sys.stdin)['versions']][:3])"
```

Expected: `0.3.2` is listed first. If it isn't, stop and report "0.3.2 not published"; no other task can start.

- [ ] **Step 2: Read the release notes and API.**
  - Read `https://github.com/FreeSideNomad/transaction-rules/blob/v0.3.2/CHANGELOG.md` and the 0.3.2 section of `GUIDE.md`.
  - Read `https://docs.rs/transaction-rules/0.3.2/transaction_rules/struct.AccountTypeRuntime.html`: every method whose signature mentions `LiveAccount`, plus `instalments`, `fix_instalment`, `unfix_instalment`, `calculate_payment_from`, `forecast*` and `apply_changes`.

- [ ] **Step 3: Fill in the reconciliation table.** Add it to this plan, under this task. Record each assumption's real API, or "false", with the replacement:

| | Assumption (spec) | Published 0.3.2 | Tasks to edit |
|---|---|---|---|
| A1 | `open_live` accepts an instalment type | | 4 |
| A2 | `instalments`, `fix_instalment`, `unfix_instalment`, `calculate_payment_from` work on a live account, and refuse slots before the open day | | 4 |
| A3 | A live account can be forecast on a copy from its open day | | 5 |
| A4 | `apply_changes` on a live instalment account reports `Applied.solved` and never alters a posted instalment | | 5 |
| A5 | A rolled instalment has no `parent`; its triggered children have `parent` = the instalment's sequence | | 8 |
| A6 | 0.3.2 loads 0.3.1 `AccountState` and `ForecastAccount` JSON | | 2, 9 |
| A7 | `advance` + `take_postings` equals the per-day `pending`/`roll` loop | | 11 |
| A8 | A `StartOfDay` instalment due on day D posts when the live account opens day D, so it is in the ledger once the business date is D (0.3.1 `live.rs` `start_day`/`advance_days` do this) | | 4 |

- [ ] **Step 4: Rewrite the dependent code blocks.** In Tasks 4, 5, 8, 9 and 11, replace every `// 0.3.2 [An]` call with the published method name and signature. In particular:
  - If A2's operations take a trait (for example `impl InstalmentAccount`), use that trait name in Task 4's `solve_slots` helper.
  - If they are separate `*_live` methods, use those and keep two call sites.
  - Check that `LiveAccount` implements `Clone` in 0.3.2. The A3 fallback below needs it; otherwise it restores a second copy with `load_state(save_state(&account))`.
  - If A3 is false, Task 5 builds the copy itself. It restores the live state with `load_state`, which is already a copy, then rolls a cloned `LiveAccount` to `to` with `pending`/`roll` and reads its postings with `take_postings`. That projection uses live semantics, which is a valid "forecast on isolated state".

  Spot-check A5 with Step 5's test.

- [ ] **Step 5: Check A5 and A6 with a scratch test.** Bump the pin locally (Task 2, Step 1), then run:

```bash
cargo test -j 4 --manifest-path engine/Cargo.toml seeding_twice_leaves_the_bundled_types_and_accounts -- --test-threads 4
cargo test -j 4 --manifest-path engine/Cargo.toml reset_then_seeding_restores_the_seed_state -- --test-threads 4
```

  - If both pass, A6 holds for fresh state.
  - For old state, save the stored state of `fixed-mortgage` and `tiered-savings` from a 0.3.1 build (`Service::stored_state`, printed from a scratch test on `main`). Load each under 0.3.2 with `accounts::inspect`.
  - Record the result. If A6 is false, Task 9 switches to the forced-reset branch written in it.

- [ ] **Step 6: Commit** the edited plan and spec: "Reconcile the live instalment plan with transaction-rules 0.3.2". Push to `main`: it is a docs-only commit.

---

### Task 1: Measure seeding time before the change

**Files:**
- Create: `e2e/seed-timing.spec.ts` (kept; it skips itself unless `SEED_TIMING=1`)
- Modify: the spec's "Startup cost" section, to record the figures

**Interfaces:**
- Produces: `SEED_TIMING=1 bunx playwright test -c playwright.local.config.ts --project <browser> e2e/seed-timing.spec.ts`, which prints `seed-ms <n>`.

- [ ] **Step 1: Write the timing spec.**

```ts
// e2e/seed-timing.spec.ts
import { test, expect } from '@playwright/test';

// First load on a fresh profile seeds the whole demo workspace into OPFS. Not part of the gate: run with SEED_TIMING=1.
test('first load seeds the demo workspace', async ({ browser }) => {
  test.skip(!process.env.SEED_TIMING, 'measurement only: set SEED_TIMING=1');
  const context = await browser.newContext();
  const page = await context.newPage();
  const started = Date.now();
  await page.goto('./#/accounts');
  await expect(page.getByRole('row').filter({ hasText: 'Student Loan' })).toBeVisible({ timeout: 120_000 });
  const elapsed = Date.now() - started;
  console.log(`seed-ms ${elapsed}`);
  await context.close();
});
```

  `e2e/fixtures.ts` shares one seeded profile across tests. This spec deliberately uses `browser.newContext()` from `@playwright/test`, so the OPFS store starts empty.

- [ ] **Step 2: Check that it is skipped in the gate.** Run `bunx playwright test -c playwright.local.config.ts --project chromium e2e/seed-timing.spec.ts`. Expected: 1 skipped.

- [ ] **Step 3: Measure all three browsers.** Run `bun run build:engine`; the config's `webServer` builds the app. Then, for each of `chromium`, `webkit` and `firefox`, run this three times and take the median:

```bash
SEED_TIMING=1 bunx playwright test -c playwright.local.config.ts --project chromium e2e/seed-timing.spec.ts
```

  WebKit and Firefox matter as much as Chromium. `e2e/fixtures.ts` `resetWorkspace` waits for the seeded savings link within the 15 s `expect` timeout (`playwright.config.ts`), so first-load seeding above about 12 s in any browser breaks the whole suite.

- [ ] **Step 4: Measure native.**
  - Add a temporary `let t = std::time::Instant::now();` around `ensure_seeded` in `engine/src/tests/mod.rs` `seeded_store`, and an `eprintln!("seed {:?}", t.elapsed())`.
  - Run `cargo test --release -j 4 --manifest-path engine/Cargo.toml every_bundle_seeds_its_expected_outcome -- --nocapture` and record the time.
  - Revert the print.

- [ ] **Step 5: Record and commit.** In the spec's "Startup cost" section, add the line "Before (0.3.1, 13 live accounts): Chromium / WebKit / Firefox medians N / N / N ms (3 runs each, <machine>), native release N ms." Commit the spec and the timing spec: "Measure first-load seeding before live instalment accounts".

---

### Task 2: Bump the engine to 0.3.2 with no behaviour change

**Files:**
- Modify: `engine/Cargo.toml:11`, `engine/Cargo.lock`
- Modify: `src/main.tsx:231` (footer `Engine 0.3.1`), `README.md:3`, and the doc comments `engine/src/tests/credit_card.rs:14` and `engine/src/tests/catalog/mod.rs:1` (point them at 0.3.2 PRODUCTS.md only if it is unchanged; otherwise leave them)

- [ ] **Step 1: Bump the pin.** Change `transaction-rules = "=0.3.1"` to `transaction-rules = "=0.3.2"`, then run `cargo update -p transaction-rules --manifest-path engine/Cargo.toml`.

- [ ] **Step 2: Run the whole Rust suite.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`.
  - Expected: everything passes, with the same forecast seeds. `describe` still returns forecast-only for instalments, because the adapter hasn't changed yet.
  - If a pinned figure moved, the engine changed a calculation. Stop and report the test, the old and new values, and the CHANGELOG line that explains it, if any.

- [ ] **Step 3: Build WASM and run the frontend checks.** Run `bun run build:engine`, then `bunx tsc --noEmit` and `bun test src`.

- [ ] **Step 4: Update the version text.** Change the footer to `Engine 0.3.2` and update the README's pin sentence.

- [ ] **Step 5: Commit.** Message: "Pin transaction-rules 0.3.2".

---

### Task 3: Offer the live mode to instalment types

**Files:**
- Modify: `engine/src/accounts.rs:363` (`describe`)
- Modify: `engine/src/presentation/model.rs:49-59` (`ActionKind::modes`)
- Modify: `engine/src/presentation/recipe.rs:146-170` (solve step in both modes)
- Modify: `engine/src/presentation/resolve.rs:252-264` (`set_field_modes`)
- Modify: `engine/src/presentation/validate.rs:449-456` and `:728-734`
- Modify: `engine/src/presentation/tests.rs`: `engine_names_come_from_descriptor_and_configuration` (~:66-104), `action_kinds_follow_the_offered_modes` (~:479-500), `summary_instalment_needs_a_label_and_the_forecast_mode` (~:653-680) and `fallback_dates_are_optional_fields` (~:840)
- Modify: `src/components/studio/presentation-summary.tsx:61` (the "forecast list shows first instalment" text)
- Modify: `src/lib/presentation-doc.ts:75`, `src/lib/presentation-doc.test.ts` (or wherever `draftNames` is tested; grep `instalments: true`)
- Modify: the nine instalment presentation documents: `engine/fixtures/mortgage.presentation.json`, `engine/fixtures/calendar-mortgage.presentation.json`, and `engine/fixtures/catalog/{06,07,08,09,10,11,12}-*.presentation.json`

**Interfaces:**
- Produces: `describe(..)["modes"] == ["live","forecast"]` for every type.
- Produces: `ActionKind::Forecast.modes(_) == [Live, Forecast]` and `ActionKind::Solve.modes(true) == [Live, Forecast]`.
- Produces: a live opening form on an instalment type that expands to steps `[solve…, advance…]` in recipe order.

- [ ] **Step 1: Write the failing presentation tests.** Add them to `engine/src/presentation/tests.rs`:

```rust
#[test]
fn instalment_types_offer_both_modes_and_solve_in_each() {
    let names = mortgage_names();
    assert_eq!(names.modes, [Mode::Live, Mode::Forecast]);
    let d = resolve(None, &names);
    assert_eq!(d.opening.modes, [Mode::Live, Mode::Forecast]);
    let modes_of = |kind| d.actions.iter().find(|a| a.kind == kind).unwrap().modes.clone();
    assert_eq!(modes_of(ActionKind::Solve), [Mode::Live, Mode::Forecast]);
    assert_eq!(modes_of(ActionKind::Forecast), [Mode::Live, Mode::Forecast]);
}

// `codes()` unwraps the error, so a valid document is checked with `validate(..).unwrap()`.
#[test]
fn a_solve_step_is_valid_in_a_live_only_recipe() {
    validate(
        &document(json!({ "opening": { "modes": ["live"], "steps": [
            { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true }
        ] } })),
        &mortgage_names(),
    )
    .unwrap();
}

#[test]
fn summary_instalment_is_valid_on_a_live_only_instalment_type() {
    validate(
        &document(json!({
            "opening": { "modes": ["live"] },
            "overview": { "summary_instalment": { "label": "Monthly payment" } }
        })),
        &mortgage_names(),
    )
    .unwrap();
}
```

  `mortgage_names()` already derives its modes from `describe`, so it follows Step 3.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml presentation:: -- --test-threads 4`.

  Expected: the three new tests fail. The first fails on modes `[Forecast]`; the other two fail on `unwrap()` of an `Err` holding `action_unavailable` or `mode_unavailable`.

- [ ] **Step 3: Change the engine side.**

`accounts.rs` `describe`:

```rust
        "modes": ["live", "forecast"],
```

`model.rs`:

```rust
            ActionKind::Forecast => &[Mode::Live, Mode::Forecast],
            ActionKind::Solve if instalments => &[Mode::Live, Mode::Forecast],
```

`recipe.rs`: drop the `if mode == Mode::Forecast` guard on `Step::Solve`, so the arm reads `Step::Solve { from, adjust_final, fixed } => {`.

`resolve.rs` `set_field_modes`: collect solve-step fields into `always` instead of `forecast`:

```rust
            Step::Solve { from, fixed, .. } => {
                from.collect_fields(&mut always);
                for entry in fixed {
                    entry.count.iter().for_each(|c| c.collect_fields(&mut always));
                    entry.amount.collect_fields(&mut always);
                }
            }
```

  The `forecast` set is now unused. Remove it and its match arm (`Mode::Forecast => false` is wrong; make the closure `Mode::Live => live.contains(id), Mode::Forecast => false`, and keep `always` checked first). Run clippy to confirm there are no dead bindings.

`validate.rs`:

```rust
                Step::Solve { .. } => names.instalments,
```

  Widen the `summary_instalment` check. It stays valid wherever it is valid today (forecast offered), so no published revision stops validating, and it becomes valid on a live-only type with an instalment rule:

```rust
            if !self.names.instalments && !offered.contains(&Mode::Forecast) {
                let message = format!(
                    "The summary instalment needs an instalment rule or the forecast mode, and {} has neither.",
                    self.names.name
                );
                self.push("/overview/summary_instalment", "mode_unavailable", message);
            }
```

  In `studio/presentation-summary.tsx:61`, change the help text to "The account list and overview show the next unposted instalment (live) or the first instalment (forecast) under this label." 

- [ ] **Step 4: Fix the existing tests that pinned forecast-only.** Change only what the mode change explains:
  - `engine_names_come_from_descriptor_and_configuration`: `m.modes` is `[Mode::Live, Mode::Forecast]`.
  - `action_kinds_follow_the_offered_modes`: `/actions/3` (forecast) is now available in live. Move it from the live-unavailable list, and keep every other expectation.
  - `summary_instalment_needs_a_label_and_the_forecast_mode`: keep its name and both cases. The savings case with `modes: ["live"]` still fails with `mode_unavailable` (no instalment, no forecast), now with the new message. The final `validate(...).unwrap()` on savings with forecast offered still passes.
  - `fallback_dates_are_optional_fields`: the `"mortgage has no live mode"` message becomes "a mortgage has no opening transaction field" (the `opening:` prefix check stays). Insert `("advance", ActionKind::Advance, "Run day ends", Placement::Header)` into the expected default actions **before** `forecast`. The default order is post, advance, forecast, solve, override, property, date (`resolve.rs` `actions`), minus filtered kinds.
  - Run `cargo test -j 4 --manifest-path engine/Cargo.toml presentation:: -- --test-threads 4`. Expected: PASS.

- [ ] **Step 5: Update the frontend mirror.** In `src/lib/presentation-doc.ts:75`:

```ts
    modes: ['live', 'forecast'],
```

  Update the `draftNames` test (`grep -rn "modes: \['forecast'\]" src`) to expect `['live', 'forecast']` with `instalments: true`. Run `bun test src`. Expected: PASS.

- [ ] **Step 6: Update the nine presentation documents.** In each file listed above:
  - change `"opening": { "modes": ["forecast"], …` to `"modes": ["live", "forecast"]`;
  - insert `{ "id": "advance", "kind": "advance", "label": "Run day ends" }` as the **first** entry of `actions`, so the header reads Run day ends, Run forecast, Re-solve instalments.

  - in `11-deferred-interest-financing.presentation.json` and `12-student-loan.presentation.json`, change `overview.summary_instalment.label` from "First payment" to "Next payment", because a live account leads with its next unposted instalment.

  The authored action lists replace the default set, which is why `advance` must be added. Then run every test that validates bundled presentations (`grep -rln "presentation.json" engine/src/tests`, one `cargo test` per module). Expected: PASS.

  The seeds still open in forecast mode, because their forms omit `mode`. With live listed first, the default mode is now live. **Add `"mode": "forecast"` to each of the ten instalment seed forms in this commit**, so seeding is unchanged until Task 8.

- [ ] **Step 7: Run the whole Rust suite and the frontend.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`, then `bun test src` and `bunx tsc --noEmit`.
  - Expected: PASS, except for tests that open an instalment type through a form without a mode and expect forecast. Make each of those explicit with `Some(Mode::Forecast)`; don't change what they check.
  - The live opening of an instalment type will fail until Task 4 (with "live accounts do not support instalments" on 0.3.1, or the adapter's missing solve on 0.3.2). No test exercises it yet.

- [ ] **Step 8: Commit.** Message: "Offer the live mode to Account Types with instalments".

---

### Task 4: Live instalment accounts in the adapter: open, schedule, solve

**Files:**
- Modify: `engine/src/accounts.rs`: `StoredMode::Live` (:299-314), `apply` live branch (:521-675), forecast `Solve` arm (:771-835), `view` (:843-884), and the new helpers `posted_slots` and `solve_slots`
- Create: `engine/src/tests/live_instalments.rs`
- Modify: `engine/src/tests/mod.rs`, to add `mod live_instalments;`

**Interfaces:**
- Consumes: Task 3's live recipe expansion (solve step in live mode).
- Produces: the live view of an instalment type has `instalments: [{date, amount, fixed, adjusted, posted}]`. Forecast rows gain `posted: false`.
- Produces: `fn posted_slots(runtime: &AccountTypeRuntime, journal: &Journal, open_day: Date, slots: &[(Date, Decimal)]) -> BTreeSet<Date>`. A slot is posted when the journal holds a system-generated, non-adjustment posting of the instalment's transaction type with that value date, or when the slot is before the open day. A `StartOfDay` instalment due on the business date is therefore posted [A8], and so is a zero slot in the past that left no posting.
- Produces: `fn earliest_change(open_day: Date, posted: &BTreeSet<Date>) -> Date`, the later of the open day and the day after the last posted slot.
- Produces: a live `solve` that refuses a `from` or a fixed date before `earliest_change`, with the messages below.
- Produces: `fn solve_slots<A>(runtime, account: &mut A, earliest: Option<Date>, fixed_dates, adjusted_on, from, fixed, adjust_final, fixed_instalments) -> EngineResult<Value>`, returning the `SolveProjection` JSON. It is shared by both modes: forecast passes `earliest: None`, so forecast errors stay the engine's own.

- [ ] **Step 1: Write the failing tests** in `engine/src/tests/live_instalments.rs`:

```rust
//! Live accounts of Account Types with an instalment rule (transaction-rules 0.3.2).

use crate::presentation::model::Mode;
use crate::presentation::recipe::OpeningForm;
use crate::service::{OpeningRequest, Service};
use futures::executor::block_on;
use serde_json::{Value, json};
use std::sync::Arc;

fn service() -> Service {
    Service::new(Arc::new(crate::tests::seeded_store()))
}

fn live_form(opened_on: &str, values: &[(&str, &str)]) -> OpeningRequest {
    OpeningRequest::Form(OpeningForm {
        mode: Some(Mode::Live),
        opened_on: opened_on.into(),
        currency: None,
        calendars: None,
        values: values.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
    })
}

/// Opens a live fixed mortgage on 2026-01-15 and runs it to `to`.
fn open_live_mortgage(service: &Service, to: &str) -> Value {
    let preview = block_on(service.preview_opening(
        "fixed-mortgage-v1",
        live_form("2026-01-15", &[("loan_amount", "500000"), ("term_years", "30")]),
    ))
    .unwrap();
    let opened = block_on(service.open_account("Live mortgage", preview["id"].as_str().unwrap(), None)).unwrap();
    advance(service, opened["id"].as_str().unwrap(), to)
}

/// Runs day ends to `to` and returns the applied resource: `{id, label, revision, snapshot}`.
/// `open_account` and `apply_action` return that shape; only `get_account` wraps it in `record`.
fn advance(service: &Service, id: &str, to: &str) -> Value {
    let revision = block_on(service.get_account(id)).unwrap()["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision, json!({ "kind": "advance", "to": to }))).unwrap();
    block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap()
}

/// The schedule of an applied resource or a preview (both carry `snapshot` at the top).
fn instalments(resource: &Value) -> &Vec<Value> {
    resource["snapshot"]["instalments"].as_array().expect("a live instalment view lists its schedule")
}

#[test]
fn a_live_mortgage_opens_solved_and_lists_its_whole_schedule() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    assert_eq!(view["snapshot"]["mode"], "live");
    let rows = instalments(&view);
    assert_eq!(rows.len(), 360);
    // The live solve equals the forecast solve of the same form: compare with the seeded forecast account.
    let forecast = block_on(service.get_account("fixed-mortgage")).unwrap(); // `fixed-mortgage-forecast` after Task 8
    let forecast_rows = forecast["record"]["snapshot"]["instalments"].as_array().unwrap();
    assert_eq!(rows[0]["date"], "2026-02-15");
    assert_eq!(rows[0]["amount"], forecast_rows[0]["amount"], "live and forecast solve the same first payment");
    let posted: Vec<_> = rows.iter().filter(|r| r["posted"] == true).map(|r| r["date"].as_str().unwrap()).collect();
    // Business date 2026-05-01: the 15th-of-month slots before it are posted, 2026-05-15 is not.
    assert_eq!(posted, ["2026-02-15", "2026-03-15", "2026-04-15"]);
    let redemptions = view["snapshot"]["postings"].as_array().unwrap().iter()
        .filter(|p| p["type"] == "redemption").count();
    assert_eq!(redemptions, 3, "each posted instalment is in the ledger");
}

#[test]
fn a_start_of_day_instalment_on_the_business_date_is_posted() {
    // The balloon mortgage pays StartOfDay on month ends; 2026-12-31 is a slot. At business date
    // 2026-12-31 that instalment has already posted when the day opened [A8], so it is frozen.
    let service = service();
    let preview = block_on(service.preview_opening("balloon-mortgage-v1",
        live_form("2026-01-30", &[("loan_amount", "500000"), ("maturity", "2030-06-30")]))).unwrap();
    let opened = block_on(service.open_account("Live balloon", preview["id"].as_str().unwrap(), None)).unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    let view = advance(&service, &id, "2026-12-31");
    let year_end = instalments(&view).iter().find(|r| r["date"] == "2026-12-31").unwrap();
    assert_eq!(year_end["posted"], true);
    let revision = view["revision"].as_i64().unwrap();
    let refused = block_on(service.preview_action(&id, revision,
        json!({ "kind": "solve", "from": "2026-12-31", "fixed": {}, "adjust_final": true })));
    assert!(format!("{:?}", refused.unwrap_err()).contains("Solve from 2027-01-01 or later."));
}

#[test]
fn a_live_solve_refuses_posted_instalments() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let past = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-04-01", "fixed": {}, "adjust_final": true })));
    let message = format!("{:?}", past.unwrap_err());
    assert!(message.contains("Past instalments cannot change. Solve from 2026-05-01 or later."), "{message}");
    let fixed_past = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2026-04-15": "0" }, "adjust_final": true })));
    let message = format!("{:?}", fixed_past.unwrap_err());
    assert!(message.contains("The instalment on 2026-04-15 is already posted."), "{message}");
}

#[test]
fn a_live_solve_fixes_a_future_instalment_and_re_solves_the_rest() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let before = instalments(&view).clone();
    let preview = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2026-05-15": "0" }, "adjust_final": true }))).unwrap();
    assert!(preview["snapshot"]["projection"]["payment"].is_string());
    let applied = block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap();
    let after = instalments(&applied);
    assert_eq!(after[..3], before[..3], "posted instalments are unchanged");
    let holiday = after.iter().find(|r| r["date"] == "2026-05-15").unwrap();
    assert_eq!((holiday["amount"].as_str(), holiday["fixed"].as_bool()), (Some("0"), Some(true)));
    assert_ne!(after[4]["amount"], before[4]["amount"], "later instalments re-solve around the holiday");
}

#[test]
fn forecast_instalments_carry_posted_false() {
    let service = service();
    let view = block_on(service.get_account("fixed-mortgage")).unwrap();
    // Until Task 8 the seed is a forecast account; Task 8 switches this to fixed-mortgage-forecast (D1).
    let rows = view["record"]["snapshot"]["instalments"].as_array().unwrap();
    assert!(rows.iter().all(|r| r["posted"] == false));
}
```

  Use `pub(crate)` paths as they exist. If `OpeningRequest`, `OpeningForm` or `Mode` live elsewhere, copy the imports from `engine/src/tests/service.rs:1-14`.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml live_instalments -- --test-threads 4`. Expected: FAIL. Opening errors with "This action requires a forecast account." (the live solve step), and `posted` is missing.

- [ ] **Step 3: Add the stored fields.** In `StoredMode::Live`:

```rust
    Live {
        snapshot: Box<AccountState>,
        #[serde(flatten)]
        journal: Journal,
        #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
        fixed_dates: BTreeSet<Date>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        adjusted_on: Option<Date>,
    },
```

  Update every `StoredMode::Live { snapshot, journal }` pattern to `{ snapshot, journal, .. }`, or bind the new fields where they are used. Live opening sets both to their defaults. With `skip_serializing_if`, live accounts without instalments serialize exactly as before, so their stored state and the opening baselines don't change.

- [ ] **Step 4: Extract the shared solve.** Move the body of the forecast `AccountAction::Solve` arm (`accounts.rs:643-707`) into this helper:

```rust
/// The slots already in the ledger: a system instalment posting on that date, or a slot before the open day.
fn posted_slots(runtime: &AccountTypeRuntime, journal: &Journal, open_day: Date, slots: &[(Date, Decimal)]) -> BTreeSet<Date> {
    let Some(rule) = &runtime.product().instalment else { return BTreeSet::new() };
    let product = runtime.product();
    let in_ledger: BTreeSet<Date> = journal
        .entries
        .iter()
        .filter(|posting| posting.system_generated && !posting.adjustment)
        .filter(|posting| product.transaction_type_name(posting.transaction_type) == Some(rule.transaction_type.as_str()))
        .map(|posting| posting.value_date)
        .collect();
    slots.iter().map(|(date, _)| *date).filter(|date| *date < open_day || in_ledger.contains(date)).collect()
}

/// The first date a live schedule may change from: the open day, or the day after the last posted slot.
fn earliest_change(open_day: Date, posted: &BTreeSet<Date>) -> Date {
    match posted.last() {
        Some(last) if *last >= open_day => last.tomorrow().expect("a date before the engine's horizon"),
        _ => open_day,
    }
}

/// Fixes, unfixes and re-solves the instalments from `from`. `earliest` is the first date that may
/// change on a live account; forecast accounts pass `None` and keep the engine's own errors.
#[allow(clippy::too_many_arguments)]
fn solve_slots<A>( // 0.3.2 [A2]: `A` is the engine's instalment-account type or trait
    runtime: &AccountTypeRuntime,
    account: &mut A,
    earliest: Option<Date>,
    fixed_dates: &mut BTreeSet<Date>,
    adjusted_on: &mut Option<Date>,
    from: Date,
    mut fixed: BTreeMap<Date, Decimal>,
    adjust_final: bool,
    fixed_instalments: Vec<FixedInstalments>,
) -> EngineResult<Value> {
    if let Some(earliest) = earliest {
        if from < earliest {
            return Err(format!("Past instalments cannot change. Solve from {earliest} or later.").into());
        }
        if let Some(date) = fixed.keys().find(|date| **date < earliest) {
            return Err(format!("The instalment on {date} is already posted.").into());
        }
    }
    if !fixed_instalments.is_empty() {
        let slots: Vec<Date> = runtime
            .instalments(account) // 0.3.2 [A2]
            .into_iter()
            .map(|(date, _)| date)
            .filter(|date| *date >= from)
            .collect();
        for entry in fixed_instalments {
            if entry.count > slots.len() {
                return Err(format!("There are only {} instalments on or after {from}.", slots.len()).into());
            }
            let picked = match entry.at {
                InstalmentEnd::First => &slots[..entry.count],
                InstalmentEnd::Last => &slots[slots.len() - entry.count..],
            };
            for &date in picked {
                if fixed.insert(date, entry.amount).is_some() {
                    return Err(format!("The instalment on {date} is fixed twice.").into());
                }
            }
        }
    }
    // A fixed date that is now posted stays as posted; it is no longer the user's to unfix.
    if let Some(earliest) = earliest {
        fixed_dates.retain(|date| *date >= earliest);
    }
    for &date in fixed_dates.iter().filter(|date| !fixed.contains_key(date)) {
        runtime.unfix_instalment(account, date)?; // 0.3.2 [A2]
    }
    for (&date, &amount) in &fixed {
        if amount < Decimal::ZERO || amount.round_dp(2) != amount {
            return Err(format!("Enter a non-negative amount in cents for {date}.").into());
        }
        runtime.fix_instalment(account, date, amount)?; // 0.3.2 [A2]
    }
    *fixed_dates = fixed.into_keys().collect();
    let solved = runtime.calculate_payment_from(account, from, adjust_final)?; // 0.3.2 [A2]
    *adjusted_on = runtime
        .instalments(account) // 0.3.2 [A2]
        .into_iter()
        .rev()
        .find(|(date, _)| *date >= from && !fixed_dates.contains(date))
        .filter(|(_, amount)| *amount != solved.payment)
        .map(|(date, _)| date);
    Ok(json!({
        "payment": solved.payment.to_string(),
        "finalPayment": solved.last_payment.to_string(),
        "endingPosition": solved.balance.to_string(),
    }))
}
```

  - The forecast arm becomes `let solved = solve_slots(runtime, &mut account, None, fixed_dates, adjusted_on, from, fixed, adjust_final, fixed_instalments)?; projection = Some(solved); **snapshot = account;`.
  - `fixed_instalments` counts from `from`, as today; the spec says the same.
  - Run `cargo test -j 4 --manifest-path engine/Cargo.toml solve -- --test-threads 4`. Expected: PASS, unchanged.
  - `Date::tomorrow` is a stand-in: use whatever successor function `transaction_rules::Date` (jiff) offers.

- [ ] **Step 5: Add the live solve arm.** In the live branch of `apply`, before the `_ =>` fallback:

```rust
                AccountAction::Solve { from, fixed, adjust_final, fixed_instalments } => {
                    let slots = runtime.instalments(&account); // 0.3.2 [A2]
                    let earliest = earliest_change(action_date, &posted_slots(runtime, journal, action_date, &slots));
                    let solved = solve_slots(
                        runtime, &mut account, Some(earliest), fixed_dates, adjusted_on,
                        from, fixed, adjust_final, fixed_instalments,
                    )?;
                    journal.record(runtime, &mut account, action_date, Some(("solve", from, None)))?;
                    projection = Some(solved);
                }
```

  This needs the live pattern to bind `fixed_dates, adjusted_on`, so change it to `(StoredMode::Live { snapshot, journal, fixed_dates, adjusted_on }, action)`. Update the fallback's message to "This action is not available on a live account."

- [ ] **Step 6: Add the schedule to the live view.** In `view`, in the live arm, after the `json!` is built:

```rust
            let mut live = json!({ /* as today */ });
            if runtime.product().instalment.is_some() {
                let open_day = account.open_day();
                // 0.3.2 [A2]: if only future slots are returned, prepend the journal's posted instalments (Task 0 decides).
                let slots = runtime.instalments(&account);
                let posted = posted_slots(runtime, &journal, open_day, &slots);
                live["instalments"] = slots
                    .into_iter()
                    .map(|(date, amount)| json!({
                        "date": date, "amount": amount.to_string(),
                        "fixed": fixed_dates.contains(&date),
                        "adjusted": adjusted_on == Some(date),
                        "posted": posted.contains(&date),
                    }))
                    .collect::<Vec<_>>()
                    .into();
            }
            live
```

  In the forecast arm's instalment `json!`, add `"posted": false`. Update `schedule_due` and `inspect_terms` patterns for the new fields (`..`).

- [ ] **Step 7: Run the new and existing tests.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`.
  - Expected: the Task 4 tests pass.
  - The opening baseline (`opening_baseline.json`) and any test comparing whole forecast views now see `posted: false` on every instalment. `opening.rs` has no update mode, so add `"posted": false` to every instalment row of the baseline with a one-off script (`python3 -c` over the JSON, keeping key order and formatting). Check that `git diff --stat` shows only that file and that every changed line adds `posted`.
  - `jsonschema` conformance fails on `posted` until Task 6. Mark those failures, and run Task 6 next or in parallel.

- [ ] **Step 8: Commit.** Message: "Open live instalment accounts with a frozen past and a solvable future".

---

### Task 5: Forecast a live account on a copy; re-solve after dated changes

**Files:**
- Modify: `engine/src/accounts.rs`, live branch of `apply`: a new `Forecast` arm, and the `Property` / `Date` / `Override` arms
- Modify: `engine/src/tests/live_instalments.rs`
- Modify: `engine/src/service.rs:469-499` (`comparison_outcomes` payments for live)

**Interfaces:**
- Produces: on a live account, `{"kind":"forecast","to":D}` returns a preview whose `snapshot` equals the stored live view and whose `snapshot.projection` is `{through, positions, postings}`. Applying it leaves positions, postings and schedule unchanged.
- Produces: a dated change on a live instalment account returns `projection` = a `SolveProjection` when the engine re-solved.

- [ ] **Step 1: Write the failing tests.** Append to `live_instalments.rs`:

```rust
#[test]
fn forecasting_a_live_account_projects_a_copy_and_changes_nothing() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision, json!({ "kind": "forecast", "to": "2027-05-01" }))).unwrap();
    let projection = &preview["snapshot"]["projection"];
    assert_eq!(projection["through"], "2027-05-01");
    let projected = projection["postings"].as_array().unwrap();
    assert!(projected.iter().all(|p| p["valueDate"].as_str().unwrap() >= "2026-05-01"), "starts from today");
    assert_eq!(projected.iter().filter(|p| p["type"] == "redemption").count(), 12);
    assert_eq!(preview["snapshot"]["positions"], view["snapshot"]["positions"], "the baseline is today");
    assert_ne!(projection["positions"], view["snapshot"]["positions"]);
    let unchanged = block_on(service.get_account(id)).unwrap();
    assert_eq!(unchanged["record"]["snapshot"], view["snapshot"]);
    assert_eq!(unchanged["record"]["revision"], view["revision"]);
}

#[test]
fn a_tiered_savings_live_account_can_forecast_too() {
    let service = service();
    let view = block_on(service.get_account("tiered-savings")).unwrap();
    let revision = view["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action("tiered-savings", revision, json!({ "kind": "forecast", "to": "2027-03-31" }))).unwrap();
    assert!(!preview["snapshot"]["projection"]["postings"].as_array().unwrap().is_empty());
}

#[test]
fn a_dated_change_on_a_live_mortgage_re_solves_its_future_instalments() {
    let service = service();
    // The tracker type re-solves when its margin changes (PRODUCTS.md #6).
    let preview = block_on(service.preview_opening("tracker-mortgage-v1", live_form("2026-01-30",
        &[("loan_amount", "400000"), ("term_years", "30"), ("margin_percent", "0")]))).unwrap();
    let opened = block_on(service.open_account("Live tracker", preview["id"].as_str().unwrap(), None)).unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    // 2026-07-31 is a MonthEnd StartOfDay slot, so at business date 2026-07-31 it is already posted.
    let view = advance(&service, &id, "2026-07-31");
    let before = instalments(&view).clone();
    let revision = view["revision"].as_i64().unwrap();
    let change = block_on(service.preview_action(&id, revision,
        json!({ "kind": "property", "name": "margin", "from": "2026-07-31", "value": "0.01" }))).unwrap();
    assert!(change["snapshot"]["projection"]["payment"].is_string(), "the change re-solved");
    let after = instalments(&change);
    let posted = before.iter().filter(|r| r["posted"] == true).count();
    assert_eq!(after[..posted], before[..posted], "posted instalments are frozen");
    assert!(after[posted..].iter().zip(&before[posted..]).any(|(a, b)| a["amount"] != b["amount"]));
}

#[test]
fn a_backdated_change_replays_and_re_solves_the_future() {
    // D4 (a): no bundled instalment type allows back-valuation, so publish a copy of the tracker
    // mortgage that does. Its `margin` property drives daily interest, so a backdated margin
    // change moves accruals inside the window. (The fixed mortgage's properties, `advance` and
    // `payment`, drive no posting in a mid-term window.)
    let service = service();
    let mut configuration: Value =
        serde_json::from_str(include_str!("../../fixtures/catalog/06-tracker-mortgage.json")).unwrap();
    configuration["max_back_value_days"] = json!(31);
    configuration["name"] = json!("Back-valued tracker");
    let presentation: Value =
        serde_json::from_str(include_str!("../../fixtures/catalog/06-tracker-mortgage.presentation.json")).unwrap();
    let published = block_on(service.publish_type(publication(configuration, Some(presentation)))).unwrap();
    let revision = published["product_revision"].as_str().unwrap();
    let preview = block_on(service.preview_opening(revision, live_form("2026-01-30",
        &[("loan_amount", "400000"), ("term_years", "30"), ("margin_percent", "0")]))).unwrap();
    let opened = block_on(service.open_account("Back-valued", preview["id"].as_str().unwrap(), None)).unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    let view = advance(&service, &id, "2026-08-14");
    let revision = view["revision"].as_i64().unwrap();
    let change = block_on(service.preview_action(&id, revision,
        json!({ "kind": "property", "name": "margin", "from": "2026-08-03", "value": "0.01" }))).unwrap();
    let postings = change["snapshot"]["postings"].as_array().unwrap();
    assert!(postings.iter().any(|p| p["adjustment"] == true), "the backdated change replays");
    assert!(change["snapshot"]["projection"]["payment"].is_string(), "and re-solves");
}
```

  `publication(configuration, presentation)` is the helper in `engine/src/tests/service.rs:166`. Make it `pub(super)`, or copy it. Publishing a renamed configuration starts a new lineage; check `publish_type` accepts it. If the tracker's `apply_changes` reports no `solved` for a margin change, A4 is false for property changes: record it in Task 0's table, and change the expectation to an explicit `solve` action after the change.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml live_instalments -- --test-threads 4`. Expected: the forecast tests fail with "This action is not available on a live account.", and the change tests fail because there is no `projection`.

- [ ] **Step 3: Add the live forecast arm.**

```rust
                AccountAction::Forecast { to } => {
                    if to <= action_date {
                        return Err("Forecast through a date after the business date.".into());
                    }
                    // 0.3.2 [A3]: a projected copy from the open day; the stored account is not touched.
                    let copy = runtime.forecast_live(&account, to)?;
                    projection = Some(json!({
                        "through": to,
                        "positions": positions(runtime, &copy),
                        "postings": posting_rows(runtime, copy.transactions())?,
                    }));
                }
```

  If Task 0 found A3 false, use the fallback it wrote: clone the account, roll it with `pending`/`roll` to `to`, and take its postings with `take_postings`. Don't call `journal.record` on the copy. The arm must not assign `account` or `journal`, so the `**snapshot = runtime.save_state(&account)?` below writes back the unchanged account.

- [ ] **Step 4: Re-solve after dated changes.** In the live `Property`, `Date` and `Override` arms, keep the `apply_changes` result:

```rust
                    let applied = runtime.apply_changes(&mut account, &changes, &history)?;
                    // … check_rules / journal.record as today …
                    if applied.solved.is_some() { // 0.3.2 [A4]
                        projection = Some(solve_slots(
                            runtime, &mut account, action_date, fixed_dates, adjusted_on,
                            from.max(action_date), fixed_dates.iter().map(|d| (*d, Decimal::ZERO)).collect(), true, Vec::new(),
                        )?);
                    }
```

  Don't pass zeros for the fixed amounts, and don't use the business date as the bound: a `StartOfDay` slot on the business date is already posted [A8]. Compute both from the posted slots:

```rust
                        let slots = runtime.instalments(&account); // 0.3.2 [A2]
                        let earliest = earliest_change(action_date, &posted_slots(runtime, journal, action_date, &slots));
                        let kept: BTreeMap<Date, Decimal> = slots
                            .into_iter().filter(|(date, _)| fixed_dates.contains(date) && *date >= earliest).collect();
                        projection = Some(solve_slots(runtime, &mut account, Some(earliest), fixed_dates, adjusted_on,
                            from.max(earliest), kept, true, Vec::new())?);
```

  This replaces the call in the block above. Do the `journal.record` of the change before the solve, so the operation is listed first.

- [ ] **Step 5: Compare live payments.** In `comparison_outcomes`:

```rust
    let payments = |view: &Value| -> Vec<Decimal> {
        view["instalments"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|row| row["posted"] != true)
            .filter_map(|row| amount_of(&row["amount"]))
            .collect()
    };
```

  Run `cargo test … comparison`. Expected: PASS. Two live accounts without instalments have no `instalments`, so there are still no payment rows.

- [ ] **Step 6: Run the whole Rust suite.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. Expected: PASS, apart from the Task 6 conformance failures.

- [ ] **Step 7: Commit.** Message: "Forecast live accounts on a copy and re-solve live instalments after dated changes".

---

### Task 6: The API contract

**Files:**
- Modify: `api/openapi.yaml` (the source): `Instalment`, `LiveView`, `LiveSummary`, new `LivePreview`, `AccountPreviewView`, `AdvanceAction`, the solve action schema, `PresentationSummaryInstalment`
- Regenerate: `api/openapi.json` and `src/api/schema.d.ts` with `bun run generate:api`. Never hand-edit them: the script overwrites both from the YAML.
- Test: `engine/src/tests/conformance.rs` (existing schema checks)

- [ ] **Step 1: Run the conformance tests and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml conformance -- --test-threads 4`. Expected: FAIL on `posted` (an additional property) and on live `instalments` / `projection`.

- [ ] **Step 2: Edit `api/openapi.yaml`.** The schema text below is shown as JSON for brevity; write it in YAML.
  - `Instalment`: add `"posted": {"type": "boolean", "description": "Due before the business date and already in the ledger; it cannot be fixed or re-solved. Always false on a forecast account."}` and add `posted` to `required`.
  - `LiveView`: add `"instalments": {"type": "array", "description": "Present when the Account Type has an instalment rule: the whole schedule, posted rows first.", "items": {"$ref": "#/components/schemas/Instalment"}}`. It is not required.
  - `LiveSummary` (the account list's live snapshot, closed with `additionalProperties: false`): add the same optional `instalments`. `repo/mod.rs` `summary_of` keeps `instalments` in list rows, so without this the list response for a live instalment account breaks the schema.
  - `LivePreview` (new): a copy of `LiveView` with `"description": "A LiveView with the optional result of the previewed action. Repeats the LiveView fields because a closed schema cannot be extended with allOf."` and `"projection": {"oneOf": [ForecastProjection, SolveProjection]}`.
  - `AccountPreviewView`: map `live` to `LivePreview`, and set `"description": "A forecast or solve preview carries a projection; so does a dated change that re-solved instalments."`
  - `AdvanceAction.description`: "advance rolls a live account. forecast projects either mode; on a live account it projects a copy from the business date and leaves the account unchanged."
  - The solve action schema (find `"solve"` in `ActionKind` users): add the description "On a live account, `from` and every fixed date must be on or after the business date."
  - `PresentationSummaryInstalment.description`: "Shown by the account list and overview in place of the summary position. A live account shows its next unposted instalment; a forecast account shows its first, because a forecast run is a projection and its positions stay at the opening values. Needs a non-blank label and an Account Type with an instalment rule."
  - Leave `opening_posting`'s "Live accounts only." as it is.

- [ ] **Step 3: Regenerate the types and check them.** Run `bun run lint:api`, `bun run generate:api`, then `bunx tsc --noEmit`.
  - Fix the type errors in `src/` that the new `posted` and `LiveView.instalments` cause. They are in `posting-table.tsx:117` (`Instalment` type: take it from `components['schemas']['Instalment']` instead of the forecast view), the action dialog and `configured-accounts.tsx`.
  - Make only type-level fixes here; behaviour comes in Task 7.

- [ ] **Step 4: Run conformance and the frontend.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml conformance -- --test-threads 4`, then the same with `router`, then `bun test src`. Expected: PASS. The conformance checks must include the account **list** response (`GET /accounts`) with a live instalment account in it. If none does, add one that opens a live fixed mortgage and validates the list against `AccountSummaryResource`.

- [ ] **Step 5: Commit.** Message: "Describe live instalment schedules and live forecasts in the API".

---

### Task 7: The UI for live instalment accounts

**Files:**
- Create: `src/lib/instalments.ts`, `src/lib/instalments.test.ts`
- Modify: `src/main.tsx:114-124` (list row)
- Modify: `src/components/configured-accounts.tsx`: `summaryInstalment` (:39-43), sections nav (:120-125), a new Schedule section, the override-applied panel (:247-250, :176-181)
- Modify: `src/components/account-action-dialog.tsx`: the fixable slot lists (:49-54, :193-206), the summaries (:82-83), the preview (:168-220)
- Modify: `src/lib/action-summary.ts` (and its test), for the new summary texts
- Modify: `src/components/posting-table.tsx`: the `Instalment` type and the Status cell with "Posted"

**Interfaces:**
- Produces: `type Scheduled = { mode: 'live' | 'forecast'; instalments?: Instalment[] }`. Every helper takes `Scheduled`, so an `AccountView`, a list `AccountSummary` and a preview snapshot all fit.
- Produces: `nextInstalment(snapshot: Scheduled): Instalment | undefined`, the first unposted row with a non-zero amount (forecast: the first non-zero row). A paid-off loan's trailing 0.00 slots never lead.
- Produces: `openInstalments(snapshot: Scheduled): Instalment[]`, the unposted rows, zero rows included (they can still be fixed).
- Produces: `hasSchedule(snapshot: Scheduled): boolean`.
- Produces: route `#/accounts/detail/{id}/schedule`.

- [ ] **Step 1: Write the failing unit tests** in `src/lib/instalments.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { hasSchedule, nextInstalment, openInstalments, type Scheduled } from './instalments';

const row = (date: string, amount: string, posted: boolean) => ({ date, amount, fixed: false, adjusted: false, posted });
const live = (rows: ReturnType<typeof row>[] | undefined): Scheduled => ({ mode: 'live', ...(rows ? { instalments: rows } : {}) });
const forecast = (rows: ReturnType<typeof row>[]): Scheduled => ({ mode: 'forecast', instalments: rows });

describe('instalments', () => {
  test('a live account leads with its next unposted instalment', () => {
    const view = live([row('2026-12-15', '10', true), row('2027-01-15', '11', false)]);
    expect(nextInstalment(view)?.date).toBe('2027-01-15');
    expect(openInstalments(view).map(r => r.date)).toEqual(['2027-01-15']);
  });
  test('a paid-off live loan has no next instalment', () => {
    expect(nextInstalment(live([row('2026-06-15', '10', true)]))).toBeUndefined();
  });
  test('trailing zero slots of a paid-off loan never lead, but can still be fixed', () => {
    // Deferred-interest financing keeps 0.00 slots to maturity once the promotion is paid off.
    const view = live([row('2026-06-02', '200', true), row('2026-12-02', '0.00', true), row('2027-01-04', '0.00', false)]);
    expect(nextInstalment(view)).toBeUndefined();
    expect(openInstalments(view).map(r => r.date)).toEqual(['2027-01-04']);
  });
  test('a forecast account leads with its first instalment', () => {
    expect(nextInstalment(forecast([row('2026-02-15', '9', false)]))?.amount).toBe('9');
  });
  test('only accounts with a schedule have one', () => {
    expect(hasSchedule(live(undefined))).toBe(false);
    expect(hasSchedule(live([row('2027-01-15', '11', false)]))).toBe(true);
  });
});
```

- [ ] **Step 2: Run them and see them fail.** Run `bun test src/lib/instalments.test.ts`. Expected: FAIL, because the module isn't found.

- [ ] **Step 3: Implement the helpers.**

```ts
// src/lib/instalments.ts
import type { components } from '../api/schema';
import { normalizeDecimal } from './account-money';

export type Instalment = components['schemas']['Instalment'];
/** Anything with a mode and maybe a schedule: an account view, a list summary or a preview snapshot. */
export type Scheduled = { mode: 'live' | 'forecast'; instalments?: Instalment[] };

/** The schedule of an account with an instalment rule, posted rows included; empty otherwise. */
export const instalmentsOf = (snapshot: Scheduled): Instalment[] => snapshot.instalments ?? [];

export const hasSchedule = (snapshot: Scheduled) => instalmentsOf(snapshot).length > 0;

/** Rows that can still be fixed or re-solved: unposted ones. A forecast account has none posted. */
export const openInstalments = (snapshot: Scheduled) => instalmentsOf(snapshot).filter(row => !row.posted);

/** The instalment an overview leads with: the next unposted, non-zero one. A paid-off loan has none. */
export const nextInstalment = (snapshot: Scheduled) =>
  openInstalments(snapshot).find(row => normalizeDecimal(row.amount) !== '0');
```

  Run `bun test src/lib/instalments.test.ts`. Expected: PASS.

- [ ] **Step 4: Use the helpers in the list and the overview.**
  - `main.tsx`: replace `account.snapshot.mode === 'forecast' && summaryInstalment ? account.snapshot.instalments[0] : undefined` with `summaryInstalment ? nextInstalment(account.snapshot) : undefined`. `account.snapshot` is an `AccountSummary`, which after Task 6 carries the optional `instalments`. Update its comment: "A live account leads with its next payment; a forecast run is not persisted, so a forecast account leads with its first." Check `normalizeDecimal('0.00') === '0'` in `account-money.ts`; if it returns something else, compare against that.
  - `configured-accounts.tsx` `summaryInstalment`: use `nextInstalment(snapshot)` the same way.
  - `posting-table.tsx`: re-export `Instalment` from `../lib/instalments`, and render the status as `slot.posted ? 'Posted' : slot.fixed ? 'Fixed' : slot.adjusted ? 'Adjusted' : 'Calculated'`. Give posted rows `className="muted"`; check `styles.css` for an existing muted row class and reuse it.

- [ ] **Step 5: Show the schedule in the opening review, and add the Schedule section (D3 a).** In `configured-accounts.tsx`:
  - the opening review renders `<OpeningSchedule>` only for `snapshot.mode === 'forecast'` (~:172). Render it whenever `hasSchedule(snapshot)`, so a live opening of a mortgage shows its solved schedule before the user confirms;
  - extract the forecast "Instalment schedule" panel (the `snapshot.instalments.length > 0 && <section …>` block) into a local `ScheduleTable({ rows, display, currency })` component;
  - in the nav, after History, add:

```tsx
      {snapshot.mode === 'live' && hasSchedule(snapshot) && <a href={configuredAccountPath(id) + '/schedule'} aria-current={section === 'schedule' ? 'page' : undefined}>Schedule</a>}
```

  - render it:

```tsx
    {section === 'schedule' && snapshot.mode === 'live' && hasSchedule(snapshot) && <ScheduleTable rows={instalmentsOf(snapshot)} display={display} currency={snapshot.currency} />}
```

  - extend the section parser (find where `'terms'` and `'compare'` are read from the hash) with `'schedule'`;
  - make the override comparison work in both modes:

```ts
  const overrideComparison = appliedOverride && hasSchedule(appliedOverride.previous) && hasSchedule(snapshot)
    ? { before: instalmentsOf(appliedOverride.previous), after: instalmentsOf(snapshot) } : undefined;
```

- [ ] **Step 6: Update the action dialog.** Its line numbers (:49-54, :193-206, :168-220) are as of f784e17.
  - Initial fixed rows: `if (action.kind !== 'solve' || !hasSchedule(snapshot)) return [];`, then `openInstalments(snapshot).filter(row => row.fixed)` when `display.schedule.fixable`.
  - The date `<select>` options and "Fix an instalment" use `openInstalments(snapshot)` instead of `snapshot.mode === 'forecast' && snapshot.instalments`. The button is disabled when `fixed.length >= openInstalments(snapshot).length`.
  - The solve `from` input: pass `businessDate` as the default and the `min` through `ActionFields` defaults. It already receives `business_date`; check that `ActionFields` uses it for `solve.from` when the mode is live, and add that if not.
  - Summaries in `action-summary.ts`:
    - `forecastSummary(to, businessDate?)` returns `Projects from business date ${businessDate} through ${to}. The account is not changed.` when `businessDate` is given, and today's text otherwise.
    - `solveSummary(from, count, live?)` appends ` Posted instalments stay as they are.` when `live`.
    - Pin both in `action-summary.test.ts` with exact strings.
  - Preview:

```ts
  const projection = preview?.snapshot.projection;
  const forecast = projection && 'postings' in projection ? projection : undefined;
  const solved = projection && 'payment' in projection ? projection : undefined;
```

    Replace the `forecast && 'payment' in forecast` reads with `solved`.

    For a forecast on a live account, render two `PositionSummary` blocks under the headings "Today" (`result.positions`) and `On ${forecast.through}` (`forecast.positions`). For a forecast on a forecast account, keep the single projected summary.

    Render `<OverrideSchedule before={instalmentsOf(snapshot)} after={instalmentsOf(result)} …>` when `(action.kind === 'solve' || action.kind === 'override' || action.kind === 'property' || action.kind === 'date') && hasSchedule(snapshot) && result && hasSchedule(result)`.

- [ ] **Step 6b: Check the Studio revision comparison.** `src/components/studio/revision-comparison.tsx` picks live when `display.opening.modes` includes it, so instalment types now compare as live accounts run through a date. With Task 5's `comparison_outcomes`, `first_payment` is the first **unposted** instalment after the run-through date. Label that row "Next payment" when both sides are live. Pin it with a `bun test` case in `src/lib/comparison.test.ts`, or the component's existing test.

- [ ] **Step 7: Typecheck and unit-test.** Run `bunx tsc --noEmit` and `bun test src`. Expected: PASS.

- [ ] **Step 8: Check by hand in Chromium.** Run `bun run dev`, open a new Fixed-rate mortgage in live mode from `#/accounts/new/fixed-mortgage-v1`, run day ends to 2026-05-01, and check:
  - the Schedule section shows Posted for the first three rows;
  - Re-solve offers only 2026-05-15 onward;
  - Run forecast shows Today and On 2027-05-01, and closing it leaves the Schedule unchanged.

- [ ] **Step 9: Commit.** Message: "Show the live instalment schedule, and solve and forecast live accounts in the dialog".

---

### Task 8: Convert the instalment seeds to live and keep every rule covered

**Files:**
- Modify: `engine/fixtures/mortgage.seed.json`, `engine/fixtures/calendar-mortgage.seed.json`, and `engine/fixtures/catalog/{06-tracker-mortgage,07-interest-only-mortgage,08-balloon-mortgage,09-personal-loan,10-equipment-lease,11-deferred-interest-financing,11-deferred-interest-financing-carried,12-student-loan}.seed.json`
- Create: `engine/fixtures/mortgage-forecast.seed.json` (D1 b)
- Modify: `engine/src/seed.rs` (the mortgage bundle gains the forecast seed)
- Modify: `engine/src/tests/catalog/mod.rs` (`SEEDED`, `SEEDED_INSTALMENTS` and its test name), `engine/src/tests/catalog/opening.rs`, `engine/src/tests/catalog/opening_baseline.json`
- Modify: `engine/src/tests/coverage.rs` (`SIBLING_COVERED` for the forecast twin)
- Modify: `engine/src/tests/service.rs`, `router.rs`, `conformance.rs` and `regression.rs`: tests that act on `fixed-mortgage` or `calendar-mortgage` as forecast accounts
- Modify: `src/demo-catalog.ts` (if it lists seed fixtures per product; add the forecast twin as `savingsForecast` is added)
- Regenerate: `docs/seed-coverage.md`
- Modify: the spec's "Re-pinned figures" section

**Interfaces:**
- Consumes: Tasks 3 to 5.
- Produces: 25 seed accounts, 23 of them live (today: 24 and 13). `fixed-mortgage-forecast` is labelled "Fixed Mortgage · forecast" on `fixed-mortgage-v1`.

- [ ] **Step 1: Turn on the failing check.** Add a test to `engine/src/tests/catalog/mod.rs`:

```rust
#[test]
fn every_instalment_seed_is_live_at_year_end() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for id in ["fixed-mortgage", "calendar-mortgage", "tracker-mortgage", "interest-only-mortgage", "balloon-mortgage",
        "personal-loan", "equipment-lease", "deferred-interest-financing", "deferred-interest-financing-carried", "student-loan"] {
        let snapshot = &block_on(service.get_account(id)).unwrap()["record"]["snapshot"];
        assert_eq!((snapshot["mode"].as_str(), snapshot["businessDate"].as_str()), (Some("live"), Some("2026-12-31")), "{id}");
    }
}
```

  Run it. Expected: FAIL on `fixed-mortgage` (forecast).

- [ ] **Step 2: Rewrite the ten seeds.** Each `form` gets `"mode": "live"`, replacing Task 3's temporary `"forecast"`. The `actions` become the following, with `form` values unchanged except where noted:
  - `fixed-mortgage`, `calendar-mortgage`, `interest-only-mortgage`, `balloon-mortgage`, `equipment-lease`, `deferred-interest-financing` and `deferred-interest-financing-carried`:

```json
  "actions": [ { "kind": "advance", "to": "2026-12-31" } ]
```

  - `tracker-mortgage`:

```json
  "actions": [
    { "kind": "advance", "to": "2026-07-31" },
    { "kind": "property", "name": "margin", "from": "2026-07-31", "value": "0.01" },
    { "kind": "advance", "to": "2026-12-31" }
  ]
```

  - `personal-loan`: drop the explicit opening solve, because the recipe step solves:

```json
  "actions": [
    { "kind": "advance", "to": "2026-04-01" },
    { "kind": "override", "id": "hol-2m", "from": "2026-04-15", "to": "2026-06-15",
      "change": { "type": "suppress", "kind": "Schedule", "name": "repay" } },
    { "kind": "advance", "to": "2026-12-31" }
  ]
```

  - `student-loan`:

```json
  "actions": [
    { "kind": "advance", "to": "2026-03-01" },
    { "kind": "date", "name": "repayment_start", "from": "2026-03-01", "value": "2026-07-01" },
    { "kind": "solve", "from": "2026-03-01", "fixed": {}, "adjust_final": true },
    { "kind": "advance", "to": "2026-12-31" }
  ]
```

  The explicit solve stays here in case the date change doesn't report `solved` (a `repayment_start` move may not be a solve trigger). If Task 5's re-solve already ran, it is a harmless re-solve.

  Check the student loan's 0.3.1 seed: it solved before the date move (`from` 2026-01-02). In live mode the recipe's opening solve does that.

- [ ] **Step 3: Add the forecast twin (D1 b).** Create `engine/fixtures/mortgage-forecast.seed.json`:

```json
{
  "id": "fixed-mortgage-forecast",
  "label": "Fixed Mortgage · forecast",
  "product_revision": "fixed-mortgage-v1",
  "form": { "mode": "forecast", "opened_on": "2026-01-15", "currency": "USD", "values": { "loan_amount": "500000", "term_years": "30" } },
  "actions": []
}
```

  In `seed.rs`, change the mortgage bundle to `bundle!("mortgage.json", ["mortgage.seed.json", "mortgage-forecast.seed.json"], "mortgage.presentation.json")`. In `coverage.rs` `SIBLING_COVERED`, add `("fixed-mortgage-forecast", &[<every rule of mortgage.json>])`, or exempt the whole forecast twin through a new `const FORECAST_TWINS: &[(&str, &str)] = &[("fixed-mortgage-forecast", "fixed-mortgage")];`. The second option reports each rule as "n/a: fired by the live sibling" when the sibling's count is above zero. Prefer the second: it doesn't list rule names by hand.

- [ ] **Step 4: Seed and run coverage.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml every_instalment_seed_is_live_at_year_end -- --test-threads 4`, then the same with `coverage`.
  - Expected: the live check passes. Coverage passes for all ten converted accounts, because instalment children are attributed by `parent` [A5].
  - If a rule doesn't fire, change the scenario as the seed coverage spec allows (amounts and dates), and record the change.

- [ ] **Step 5: Re-pin the figures.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml catalog -- --test-threads 4`.
  - `SEEDED`: the ten rows now report 2026-12-31 positions. Re-pin each from the failure output with `// live since 0.3.2, business date 2026-12-31 (was <old>, a forecast opening value)`.
  - `SEEDED_INSTALMENTS`: rename the test `every_instalment_bundle_seeds_its_catalog_instalments`. Every row must still pass unchanged. A failing row on fixed-mortgage, calendar, interest-only, balloon, equipment-lease or either deferred-interest account is an engine discrepancy: report it.
    - The tracker row on 2026-02-27 is before the margin change, so it is unchanged.
    - The personal loan's 2026-02-17 row is before the holiday, so it is unchanged.
    - The student loan's 2026-08-03 row comes after the re-solve that the 0.3.1 seed also made, so it is unchanged.
  - `opening_baseline.json` today holds, per instalment seed, forecast **opening** positions (all zero, because a forecast run is never written back) and the solved schedule. One entry cannot serve both a freshly opened account and a seeded account at 2026-12-31. Split it:
    - `opening_baseline.json` keeps the fresh-open figures. `opened_*` tests open the seed's form live, with **no** actions, and compare `figures()`: positions on the opening date, and the schedule with nothing posted.
    - `seeded_baseline.json` (new) holds each seeded account's figures at 2026-12-31. `seeded_accounts_equal_the_baseline` reads it. Write it from the seeded workspace with a one-off script, and review every value against `SEEDED`.
  - The live-vs-forecast cross-check is a new test in `opening.rs`. It does not use the stored baseline. For the interest-only and balloon mortgages, the lease and deferred-interest financing, open the seed's form twice, once live and once forecast. Preview `{"kind":"forecast","to":<maturity>}` on each **without applying**, through `Service::preview_action`, and read `preview["snapshot"]["projection"]["positions"]` (`commit` strips `projection`, so an applied view never has it). Assert the two projections' positions are equal at maturity:

```rust
fn projected_positions(service: &Service, id: &str, to: &str) -> Value {
    let account = block_on(service.get_account(id)).unwrap();
    let revision = account["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision, json!({ "kind": "forecast", "to": to }))).unwrap();
    preview["snapshot"]["projection"]["positions"].clone()
}
```

    A difference is an engine discrepancy between live and forecast: report it, don't re-pin.
  - Add `("fixed-mortgage", "2026-02-15", <amount>)` and `("calendar-mortgage", "2026-02-17", <amount>)` to `SEEDED_INSTALMENTS`, with amounts read from `fixed-mortgage-forecast` and a forecast opening of the calendar form. The live seeds' posted first instalment then provably equals the forecast solve.
  - `UPDATE_COVERAGE=1 cargo test -j 4 --manifest-path engine/Cargo.toml coverage::report_is_current` regenerates `docs/seed-coverage.md`. Check that the mode column says `live` for the ten accounts and `forecast` for the two twins.

- [ ] **Step 6: Fix the service, router, conformance and regression tests that used the forecast mortgage.** Run `grep -n '"fixed-mortgage"\|"calendar-mortgage"' engine/src/tests/*.rs`.
  - A test about forecast behaviour (fixing, `a_forecast_preview_keeps_its_projection_until_applied`, scenario saves) switches to `fixed-mortgage-forecast`.
  - A test about the calendar mortgage's calendar rolls keeps `calendar-mortgage`, and reads `snapshot.instalments` from the live view.
  - Don't weaken an assertion; move it to the account that still has the behaviour.
  - `live_instalments.rs` `forecast_instalments_carry_posted_false` switches from `fixed-mortgage` to `fixed-mortgage-forecast`.
  - `catalog.spec.ts` (Task 10) pins "Next payment" for those two products.

- [ ] **Step 7: Run the whole Rust suite** (`cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`), then build WASM. Expected: PASS.

- [ ] **Step 8: Record the re-pins** in the spec's "Re-pinned figures", one line per account, under a heading "Live instalment seeds (Task 8)".

- [ ] **Step 9: Commit.** Message: "Open every instalment demo account as live through 2026".

---

### Task 9: Returning browsers get the live seeds

**Files:**
- Modify: `engine/src/repo/mod.rs` (`Workspace` trait: `seed_generation`, `set_seed_generation`; `Accounts`/`Previews`: `delete_account`)
- Modify: `engine/src/repo/sqlite.rs`
- Modify: `engine/src/repo/contract.rs` (contract tests for the new methods)
- Modify: `engine/src/service.rs` (`ensure_seeded`, new `upgrade_seed_accounts`, `SEED_GENERATION`)
- Modify: `engine/src/seed.rs` (`Bundle::seed_mode(&Seed) -> &str` reads `form.mode`, defaulting to `opening.modes[0]` of the bundled presentation)
- Test: `engine/src/tests/service.rs`

**Interfaces:**
- Produces: `pub(crate) const SEED_GENERATION: i64 = 2;`
- Produces: `Store::seed_generation(&self) -> RepoResult<i64>` (1 when absent), `Store::set_seed_generation(&self, i64)`, and `Store::delete_account(&self, id: &str) -> RepoResult<()>`. The last deletes the account with its postings, operations and previews in one transaction.

- [ ] **Step 1: Write the failing service test.**

```rust
#[test]
fn a_returning_workspace_replaces_untouched_forecast_seeds_with_live_ones() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    // Simulate a workspace seeded by the previous release: a forecast fixed mortgage at revision 1,
    // a changed (revision 2) forecast student loan, and generation 1.
    let old = open_forecast_like_the_previous_release(&service, "fixed-mortgage", 1);
    let changed = open_forecast_like_the_previous_release(&service, "student-loan", 2);
    block_on(store.set_seed_generation(1)).unwrap();
    block_on(service.ensure_seeded()).unwrap();
    let mortgage = block_on(service.get_account("fixed-mortgage")).unwrap();
    assert_eq!(mortgage["record"]["snapshot"]["mode"], "live");
    assert_eq!(mortgage["record"]["revision"], 1);
    let loan = block_on(service.get_account("student-loan")).unwrap();
    assert_eq!(loan["record"]["snapshot"]["mode"], "forecast", "a changed account is the user's");
    assert_eq!(block_on(store.seed_generation()).unwrap(), 2);
    let _ = (old, changed);
}
```

  `open_forecast_like_the_previous_release(service, id, revision)` is a test helper:
  - it calls `store.delete_account(id)`;
  - it re-opens the seed's form with `mode: forecast` through `preview_opening`;
  - it commits with `Commit::Opening { label, account_id: Some(id) }`;
  - when `revision` is 2, it applies one forecast `solve` action so the account is at revision 2.

  Write it in `service.rs` next to `stored()`.

  Also add a repo contract test to `contract.rs`. `seed_generation` is 1 on a fresh store and 2 after `set_seed_generation(2)`. `delete_account` removes the account and its postings: `postings(id)` is empty afterwards and `account(id)` is `None`.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml returning_workspace contract -- --test-threads 4`. Expected: FAIL to compile, because the methods are missing.

- [ ] **Step 3: Implement the store methods** in `sqlite.rs`, using the `workspace` table (`name`, `value`):

```rust
    async fn seed_generation(&self) -> RepoResult<i64> {
        self.with(|db| {
            db.query_row("SELECT value FROM workspace WHERE name = 'seed_generation'", [], |r| r.get::<_, String>(0))
                .optional()
                .map_err(storage)
                .map(|v| v.and_then(|v| v.parse().ok()).unwrap_or(1))
        })
    }
    async fn set_seed_generation(&self, generation: i64) -> RepoResult<()> {
        self.with(|db| db.execute(
            "INSERT INTO workspace (name, value) VALUES ('seed_generation', ?1) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
            params![generation.to_string()],
        ).map(|_| ()).map_err(storage))
    }
    async fn delete_account(&self, id: &str) -> RepoResult<()> {
        self.with(|db| {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(storage)?;
            for sql in ["DELETE FROM previews WHERE account_id = ?1", "DELETE FROM operations WHERE account_id = ?1",
                        "DELETE FROM postings WHERE account_id = ?1", "DELETE FROM accounts WHERE id = ?1"] {
                tx.execute(sql, params![id]).map_err(storage)?;
            }
            tx.commit().map_err(storage)
        })
    }
```

  Check the real column names in `engine/migrations/0001_init.sql` (for example `account_id`) and adjust.

- [ ] **Step 4: Implement the upgrade** in `service.rs`. This task runs after Task 8, so the bundled instalment seeds already want live.

```rust
/// Bumped when bundled seeds change in a way a returning workspace should receive.
/// 2: instalment seeds open live (transaction-rules 0.3.2).
pub(crate) const SEED_GENERATION: i64 = 2;
```

  In `ensure_seeded`, in the `is_seeded` branch, after `top_up`:

```rust
            if self.store.seed_generation().await? < SEED_GENERATION {
                self.upgrade_seed_accounts().await?;
                self.store.set_seed_generation(SEED_GENERATION).await?;
            }
            return Ok(());
```

  In the fresh-seed branch, call `set_seed_generation(SEED_GENERATION)` before `mark_seeded`.

```rust
    /// Re-seeds each bundled seed account that a previous release opened in another mode and the
    /// user has not changed (still at revision 1). Changed and user-opened accounts are left alone.
    async fn upgrade_seed_accounts(&self) -> ApiResult<()> {
        for bundle in seed::BUNDLES {
            let configuration: Value = serde_json::from_str(bundle.configuration).map_err(|_| ApiError::internal())?;
            let revision = revision_of(&bundle.seeds()?)?;
            let Some(kind) = self.store.account_type(&revision).await? else { continue };
            for seed in bundle.seeds()? {
                let wanted = bundle.seed_mode(&seed)?;
                let Some(stored) = self.store.account(&seed.id).await? else {
                    self.seed_one(&kind, seed).await?; // a seed new to this release, e.g. fixed-mortgage-forecast
                    continue;
                };
                let mode = serde_json::from_str::<Value>(&stored.state).ok().map(|s| s["mode"].clone());
                if stored.revision == 1 && mode.as_ref().and_then(Value::as_str) != Some(wanted) {
                    self.store.delete_account(&seed.id).await?;
                    self.seed_one(&kind, seed).await?;
                }
            }
            let _ = configuration;
        }
        Ok(())
    }
```

  Extract `seed_one(&self, kind: &AccountTypeRecord, seed: seed::Seed)` from the loop body of `seed` (`service.rs:672-690`), and have `seed` call it for each seed. This also delivers new seeds, such as `fixed-mortgage-forecast`, to a workspace whose bundle revision already exists. `top_up` skips such a workspace.

  `Bundle::seed_mode` in `seed.rs`:

```rust
    /// The mode a seed opens in: its form's, else the first mode the bundled presentation offers.
    pub fn seed_mode(&self, seed: &Seed) -> ApiResult<&'static str> {
        let mode = match seed.form.mode {
            Some(mode) => mode,
            None => {
                let presentation = self.presentation()?;
                let first = presentation["opening"]["modes"][0].as_str().unwrap_or("live");
                return Ok(if first == "forecast" { "forecast" } else { "live" });
            }
        };
        Ok(if mode == crate::presentation::model::Mode::Forecast { "forecast" } else { "live" })
    }
```

  `Store` has no transaction that spans `delete_account`, `store_preview` and `commit_preview`, so the delete and the re-seed are separate writes. That is safe because the generation is written last: an upgrade interrupted after a delete re-runs on the next load, and the `None` branch re-seeds the missing account. Record these consequences in the spec (§9):
  - a re-seeded account gets a new `created_seq`, so it moves to the end of the Accounts list;
  - an old opening preview's `applied_account_id` may name a re-created id, which is harmless;
  - importing an export from before this release (no `seed_generation`) upgrades its untouched forecast seeds on the next load;
  - two tabs cannot upgrade at once, because the worker holds the OPFS store exclusively (`e2e` checks a second tab stays locked).

- [ ] **Step 5: If Task 0 found A6 false (old state unreadable).** Replace `upgrade_seed_accounts` with a forced reset:

```rust
            if self.store.seed_generation().await? < SEED_GENERATION {
                self.reset().await?;
                for bundle in seed::BUNDLES { self.seed(bundle).await?; }
                self.store.set_seed_generation(SEED_GENERATION).await?;
                return Ok(self.store.mark_seeded().await?);
            }
```

  The Workspace page then shows a one-time notice: "The demo was updated for engine 0.3.2 and your workspace was reset." Persist the notice under the localStorage key `demo:reset-notice:0.3.2`. In this case the service test asserts that user-opened accounts are gone, and the spec's D2 note says so.

- [ ] **Step 6: Run the tests.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. Expected: PASS. `seeding_twice_leaves_the_bundled_types_and_accounts` must still pass: a second `ensure_seeded` at generation 2 changes nothing.

- [ ] **Step 7: Commit.** Message: "Give returning workspaces the live instalment seeds".

---

### Task 10: Browser tests in Chromium, WebKit and Firefox

**Files:**
- Modify: `e2e/smoke.spec.ts` (:6, :13-40, :93, :95-130), `e2e/presentation.spec.ts` (:37-75, :210-260, :296), `e2e/catalog.spec.ts` (:7-40), `e2e/action-dialog.spec.ts` (:95-99), and every other spec that `grep -ln "Fixed Mortgage\|fixed-mortgage\|Student Loan\|Personal Loan\|Tracker\|Balloon\|Lease\|Deferred\|Run day ends" e2e/*.ts` lists
- Create: `e2e/live-instalments.spec.ts`

- [ ] **Step 1: Write the new spec.**

```ts
// e2e/live-instalments.spec.ts
import { actionDialog, expect, panel, resetWorkspace, test } from './fixtures';

// WebKit's persistent context shares one OPFS store per origin, so every spec starts from fresh demo data.
test.beforeEach(async ({ page }) => { await resetWorkspace(page); });

test('a live mortgage leads with its next payment and shows posted instalments', async ({ page }) => {
  await page.goto('./#/accounts');
  const row = page.getByRole('row').filter({ hasText: 'Fixed Mortgage' }).filter({ hasText: 'Live' });
  await expect(row).toContainText('Monthly payment');
  await row.getByRole('link').first().click();
  await expect(page.getByText(/Business date 2026-12-31/)).toBeVisible();
  await page.getByRole('link', { name: 'Schedule' }).click();
  const schedule = panel(page, 'Instalment schedule');
  await expect(schedule.getByRole('row').nth(1)).toContainText('Posted');
});

test('re-solving a live mortgage offers only future instalments', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  await page.getByRole('button', { name: 'Re-solve instalments' }).click();
  const dialog = actionDialog(page, 'Re-solve instalments');
  await expect(dialog).toContainText('Posted instalments stay as they are.');
  await dialog.getByRole('button', { name: 'Fix an instalment' }).click();
  const options = await dialog.getByLabel('Instalment 1').locator('option').allTextContents();
  expect(options.every(date => date > '2026-12-31')).toBe(true);
});

test('a forecast on a live account compares today with the projection and changes nothing', async ({ page }) => {
  await page.goto('./#/accounts/detail/fixed-mortgage');
  const before = await page.locator('.metrics').first().textContent();
  await page.getByRole('button', { name: 'Run forecast' }).click();
  const dialog = actionDialog(page, 'Run forecast');
  await expect(dialog).toContainText('Projects from business date 2026-12-31');
  await dialog.getByLabel('Forecast through').fill('2027-06-30');
  await dialog.getByRole('button', { name: 'Forecast', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'On 2027-06-30' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.metrics').first()).toHaveText(before ?? '');
});
```

  Use the real seed account route. Accounts use `configuredAccountPath(id)`, so `#/accounts/detail/fixed-mortgage` works when the seed id is the account id; check `smoke.spec.ts` for how it reaches a seeded account.

- [ ] **Step 2: Re-pin the existing specs.**
  - `smoke.spec.ts:6`: add `'Fixed Mortgage · forecast'` to the listed names.
  - Every `getByRole('link', { name: 'Open Fixed Mortgage' })` (`smoke.spec.ts:93`, `presentation.spec.ts:214`, and any other `grep -n "Open Fixed Mortgage'" e2e`) gets `exact: true`. Otherwise it also matches "Open Fixed Mortgage · forecast", which is a strict-mode violation.
  - `smoke.spec.ts:13-40` (forecast mortgages list their first payment): split it in two.
    - *Live* mortgages list their **next** payment. The amount is the first unposted instalment (2027-01-15 for the fixed mortgage); read it from the app and pin it.
    - The forecast twin lists its first payment, the old figure.
  - `smoke.spec.ts:95-130` (Run forecast read-only, save a scenario with fixed instalments): point at `Fixed Mortgage · forecast`.
  - `presentation.spec.ts:37-75` opens a **new** "Presented mortgage" from the form on 2027-03-15. The form now defaults to live, so this test must pick a mode. Keep it testing the forecast opening: select `Forecast` in the mode select before filling, so its header (`· Forecast`), buttons (`['Run forecast', 'Re-solve instalments']`), the opening review schedule and the overview `panel('Instalment schedule')` stay as they are. Its Accounts-list check (`selectOption('Live')` then `'0 of …'`) is unchanged, because the new account is forecast.
  - Add a sibling test that opens the same form in **live** mode. It checks that the opening review shows the solved schedule (Task 7 Step 5), that the header reads `Fixed-rate mortgage · USD · Business date 2027-03-15`, that the buttons are `['Run day ends', 'Run forecast', 'Re-solve instalments']` (Task 3's authored order), and that the schedule is under the Schedule section.
  - The "unfixable mortgage" test (`:228-258`) opens via the form too: select `Forecast` there as well.
  - The instalment-fixing test on the seeded mortgage (`:210-225`) stays on the live `Fixed Mortgage`. The expected first option of `Instalment 1` is the first unposted slot, `2027-01-15`.
  - `presentation.spec.ts:296`: a type with default actions now also offers `forecast` on live accounts, so the `reserve` header is `['Post transaction', 'Run day ends', 'Run forecast']`.
  - `catalog.spec.ts:7-17`: the instalment figures are now each live account's next unposted, non-zero instalment. For most that is 2027-01-xx. For the tracker and balloon mortgages, whose 2026-12-31 month-end slot posted when the year-end day opened, it is 2027-01-29. Re-pin from the app, with a comment per row naming the date.
    - Deferred-interest financing (paid off) keeps 0.00 slots to maturity, so it has no next instalment. Its row shows the summary position: remove its `instalment` field and pin the position figure. The test's `not.toContainText('USD 0.00')` guard must still pass.
    - The carried twin's next instalment, if it is listed, is pinned the same way.
  - `action-dialog.spec.ts:97-98`: the `-forecast` suffix rule now covers `fixed-mortgage-forecast` too, so check that it still matches by id.

- [ ] **Step 3: Run Chromium.** Build, then run `bunx playwright test -c playwright.local.config.ts --project chromium`. Expected: PASS. Fix the selectors, not the app, unless the app is wrong.

- [ ] **Step 4: Run WebKit and Firefox.** Run `bunx playwright test -c playwright.local.config.ts --project webkit --project firefox`. Expected: PASS. Record any engine-specific skip with a reason. Add no new skips without one.

- [ ] **Step 5: Commit.** Message: "Check live instalment accounts in the browser".

---

### Task 11: Measure seeding after the change, and fix it if it is over budget

**Files:**
- Modify: the spec's "Startup cost" section
- Modify (only if over budget): `engine/src/accounts.rs`, live `Advance` arm; `engine/src/journal.rs`

- [ ] **Step 1: Measure.** Repeat Task 1, Steps 3 and 4 on this branch, on the same machine. Record "After (0.3.2, 25 live accounts): Chromium median N ms, native release N ms, +N ms."

- [ ] **Step 2: Check the budget.** If Chromium grows by 3,000 ms or less, go to Step 4.

- [ ] **Step 3: If any browser grows by more than 3,000 ms, or any browser's first load exceeds 12 s (the e2e reset waits 15 s), speed up the seeding path [A7].** Change only seeding: add a `fast` flag that `preview_all`, the seeding entry point, passes to `apply` for `Advance`, and leave user advances on the per-day loop. When `fast` is set, replace the per-day loop with one engine call per advance:

```rust
                AccountAction::Advance { to } => {
                    if to <= action_date {
                        return Err("Target business date must be after the current business date.".into());
                    }
                    runtime.advance(&mut account, to)?; // 0.3.2 [A7]
                    journal.record(runtime, &mut account, action_date, Some(("day_end", action_date, Some(to.to_string()))))?;
                }
```

  This changes the seed accounts' History: there is one "day ends to {to}" operation per seed advance instead of one per day, and every posting of that advance shares one `actionDate`. Accept that only for seeds. Before committing:
  - run the posting-equality check: every seed's postings must be identical before and after, excluding the operation ids and `actionDate` (write a scratch test that seeds both ways and compares the `postings` arrays with those fields removed);
  - re-measure;
  - check that `e2e/workspace.spec.ts` and the History operation views still pass.

  If the postings differ, A7 is false: revert, and report the measured overrun to the user instead.

- [ ] **Step 4: Commit.** Message: "Measure first-load seeding with live instalment accounts" (or "Advance seeds in one engine call", with the measurement).

---

### Task 12: Documentation, then ship

**Files:**
- Modify: `PLAN.md` (:3 pin; :19 Actions; :29 property changes; :59 guide link; :101 "Forecast accounts list and lead their overview…"; plus a new **Shipped** note in the status table)
- Modify: `INFORMATION-ARCHITECTURE.md` (:16-17 tree, :47 Overview, :49 Forecast, :60-65 instalment flow, :71, :78, :110 guide link)
- Modify: `README.md:53` (Fixed Mortgage demo text)
- Modify: the spec: set Status to "Shipped" with the date

- [ ] **Step 1: Update `PLAN.md`.**
  - Pin sentence: `=0.3.2`. Link the 0.3.2 CHANGELOG and GUIDE.
  - Line 19, Actions: "Live accounts support posting, back-valuing with a preview, advancing or closing a day, and, on products with instalments, re-solving, fixing or unfixing future instalments. Posted instalments are frozen. A live account whose presentation offers **Run forecast** (every instalment product, and any type with default actions) projects a copy from its business date." The bundled savings, card and deposit documents author their actions without `forecast`; adding it to them is out of scope.
  - Line 29: "On accounts with instalments, Live or Forecast, preview the re-solved payment schedule."
  - Line 101: "Live instalment accounts lead with their next instalment and forecast accounts with their first."
  - Status: add a row "Live instalment accounts | **Shipped** <date>: …" with what was checked in which browsers, the seeding times before and after, and what was not checked.

- [ ] **Step 2: Update `INFORMATION-ARCHITECTURE.md`.**
  - Under the account, add `├── Schedule  Posted and future instalments · Fix or unfix future payments · Solve remaining payments (Live accounts with instalments)`.
  - Overview (:47): put **Re-solve instalments** and **Run forecast** on Live accounts whose product has instalments. Lead with the next instalment on Live and the first on Forecast.
  - Forecast (:49): "On Live accounts, compute a projection on an isolated copy from the business date, comparing today's positions with the projection. The account is unchanged. On any account with instalments, offer instalment solving for unposted instalments."
  - Instalment flow (:60-65): start from **Schedule** on a Live account or **Forecast → Instalments** on a Forecast account, and add: "Posted instalments are shown but cannot be selected."
  - Change the 0.3.1 guide links to 0.3.2.

- [ ] **Step 3: Update `README.md:53`** to describe the live Fixed Mortgage and the forecast twin.

- [ ] **Step 4: Run the full verification.**

```bash
cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4
bun test src
bunx tsc --noEmit
bunx playwright test -c playwright.local.config.ts --project chromium --project webkit --project firefox
```

  Expected: all PASS.

- [ ] **Step 5: Commit and ship.**
  - Commit: "Document live instalment accounts".
  - Rebase on `origin/main` and push to `main` (fast-forward).
  - Check `gh run list --limit 5`: the Pages and browsers workflows must be green.
  - Open the deployed site in a profile seeded by the previous release:
    - the mortgages and loans list as Live with their next payment;
    - Fixed Mortgage · forecast is listed;
    - a Re-solve on the live fixed mortgage offers only 2027 dates.
  - Record what was and wasn't checked in `PLAN.md`'s Shipped note.

---

## How the reviews shaped this (review-1, 2026-12-15)

The review is saved verbatim in `docs/reviews/live-instalment-accounts-plan-review-1.md`. Every Critical and Major finding was spot-checked against the code before this revision.

| Finding | Severity | Verdict | Change made |
|---|---|---|---|
| C1: `posted` wrong for StartOfDay instalments | Critical | confirmed (8 of 9 types are `StartOfDay`; the balloon has a 2026-12-31 slot) | `posted_slots` derives `posted` from the journal; `earliest_change` bounds solve, fix and re-solve; new [A8]; balloon year-end test; catalog.spec re-pin note (Tasks 0, 4, 5, 10; spec §3) |
| M1: tests read `["record"]` from apply results | Major | confirmed (`commit` returns `resource`) | test helpers use `snapshot`/`id`/`revision` at the top level (Tasks 4, 5) |
| M2: openapi.json is generated | Major | confirmed (`scripts/generate-api.ts`) | edit `api/openapi.yaml`, run `generate:api` (Task 6, spec §5, global constraints) |
| M3: `LiveSummary` lacks `instalments` | Major | confirmed | `LiveSummary` gains `instalments`; helpers typed over `Scheduled`; list conformance check (Tasks 6, 7) |
| M4: baseline cross-check compares against zeros | Major | confirmed (all baseline positions are `"0"`) | baseline split into fresh-open and `seeded_baseline.json`; cross-check compares live and forecast preview projections (Task 8, spec §8) |
| M5: new tests panic in `codes()`, and broken tests were not listed | Major | confirmed (`codes` calls `unwrap_err`) | valid documents are checked with `validate().unwrap()`; three existing tests named with exact edits; `summary_instalment` rule kept valid with forecast (Task 3) |
| M6: forecast on live changes default-action headers | Major | confirmed (presentation.spec:296) | re-pin added; PLAN.md text narrowed; new D5 (Tasks 10, 12, spec) |
| M7: paid-off loan shows USD 0.00 next | Major | confirmed (DIF baseline has 0.00 slots) | `nextInstalment` skips zero rows; unit test with trailing zeros (Task 7, spec §4) |
| M8: backdated test impossible on the fixed mortgage | Major | confirmed (its properties are `advance` and `payment`) | the test uses a tracker copy and its `margin` (Task 5, spec §3) |
| M9: `grepInvert` hides the `@timing` test | Major | confirmed (project `grepInvert` filter in Playwright's runner) | gated by `SEED_TIMING=1` with `test.skip` (Tasks 1, 11) |
| M10: task ordering | Major | confirmed | strict order; Task 6 before 7, Task 8 before 9 (Task order) |
| M11: presentation.spec opening flips to live | Major | confirmed | those tests pick Forecast explicitly; a new live-opening test; the opening review shows the schedule in live (Tasks 7, 10) |
| m1–m17 | Minor | mostly confirmed; lightly checked | fixed: single cargo filters (m1), counts 24/13 → 25/23 (m2), line numbers (m3), hand-edited baseline (m4), borrow (m5), forecast errors kept via `earliest: None` (m6), counting from `from` in the spec (m7), upgrade atomicity documented (m8), `beforeEach` reset (m9), `exact: true` (m10), `advance` first in the authored order (m11, m12), tracker prospective (m13), fast advance for seeding only (m14), summary rule kept, plus the Studio text (m15), fixed and calendar first-payment pins (m16), script names (m17) |
| Open questions | | | three-browser timing and the 12 s ceiling (Tasks 1, 11, spec §10); `LiveAccount: Clone` (Task 0); concurrent tabs and old imports (Task 9, spec §9). The Studio revision comparison now runs instalment types live: Task 7, Product Studio, checks that `first_payment` reads the first unposted payment |
