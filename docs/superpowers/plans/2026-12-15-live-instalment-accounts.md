# Live instalment accounts: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `transaction-rules` 0.4.0, every demo account opens as a live account, including the ten instalment seed accounts; only the two forecast twins (D1) stay forecast. Past instalments are frozen, future ones can be re-solved, fixed and unfixed, and a forecast on a live account projects a copy from today. A browser that holds a workspace saved by the 0.3.1 release keeps working: untouched seeds are replaced, and accounts the engine can no longer open are explained, never a crash.

**Architecture:**
- **Engine move.** The adapter moves from 0.3.1 to 0.4.0 (Task 2). 0.4.0 renames the business-day adjustments, so bundled product JSON, the OpenAPI schema and the Product Studio forms change with it.
- **Adapter.** The Rust adapter (`engine/src/accounts.rs`) gains instalment support on `StoredMode::Live`: a schedule in the view, `solve`, `forecast` on a copy (`projection`), and a re-solve after dated changes.
- **Presentation.** The presentation layer (`engine/src/presentation/`) stops tying `solve` and `forecast` to forecast mode.
- **Seeds, UI and upgrade.** The seeds are converted in place to live, the UI reads the live schedule, and a one-time workspace upgrade (seed generation 2) rewrites 0.3 data, replaces untouched seed accounts and lists the accounts it cannot open.

**Tech stack:** Rust (adapter over `transaction-rules` 0.4.0, which brings `business-calendar` 0.2; axum/SQLite service; WASM worker), React/TypeScript, Playwright (Chromium, WebKit, Firefox), Bun.

Spec: `docs/superpowers/specs/2026-12-15-live-instalment-accounts-design.md`. Read it first. Its "Engine API (reconciled with 0.4.0)" section [A1]…[A8] and "Open decisions" D1…D5 are referenced below.

> **Reconciled with 0.4.0 (Task 0, 2026-12-15).** The plan was written for 0.3.2, which was yanked; 0.4.0 shipped instead. What changed:
> - Target and pin: `transaction-rules = "=0.4.0"` everywhere. No direct `business-calendar` dependency: everything the adapter names is re-exported by `transaction_rules`.
> - Task 2 is real migration work now: `check_rules` signature, plural calendar setters, `BusinessDayAdjustment` → `BusinessDayCalculation` with five renamed variants in Rust, every product and seed JSON, the OpenAPI schema and the Studio/TS code. It also captures a 0.3.1 workspace fixture, before the bump, for Task 9.
> - The instalment calls are generic over `A: ChangeableAccount`, so Task 4's `solve_slots` has one call site per mode. `instalments()` returns every slot, posted and to come, so the view needs no journal rebuild.
> - The engine freezes every slot **on or before** the business date, an end-of-day slot not yet posted included. So `posted` is `date <= business date`, and the first changeable slot is the day after. The journal scan (`posted_slots`) and `earliest_change` are gone. A `solve` from the business date itself is accepted and solves from the next day; the user-facing messages are unchanged.
> - `apply_changes` on a live instalment account already re-solves (without adjusting the last payment). Task 5 re-solves once more with `adjust_final: true`, as the forecast branch does today.
> - Forecast on a live account is `projection(&live)` then `forecast(&mut copy, to)`. The yanked 0.3.2's `forecast_live` is gone in 0.4.0.
> - **A6 is false.** No account saved by 0.3.1 reopens under 0.4.0 as stored, and no stored configuration describes. After a rename of the adjustment names, the 3 seed accounts without calendars reopen, but the 21 with calendars fail with `AccountMismatch`. Task 9 now rewrites 0.3 data, replaces untouched seeds, and lists the rest with Remove and Reset; its old "forced reset" branch is gone.
> - The `// 0.3.2 [An]` code comments are dropped: Task 0 reconciled every call, so the code uses the published names without markers. `[An]` stays in this plan and the spec as a reference to the assumption that a step relies on.
> - Task 12 ships only when the whole bar is green, in three browsers, on the deployed site too.

## Global constraints

- Pin `transaction-rules = "=0.4.0"`. Call no engine API that the 0.4.0 docs (`https://docs.rs/transaction-rules/0.4.0`) don't list. Import engine and calendar types through `transaction_rules::*` (it re-exports `Schedule`, `Frequency`, `EndType`, `BusinessDayCalculation`, `Calendar`, `CalendarIndex`…); add `business-calendar` as a direct dependency only if a needed type is not re-exported.
- Run Rust with `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. `cargo test` takes **one** name filter. To run two filters, run the command twice; never write `cargo test a b`.
- Build the WASM engine with `bun run build:engine` (it uses `--locked`, so commit `engine/Cargo.lock`) and the app with `bun run build`. The API types come from `bun run generate:api`, which rewrites `api/openapi.json` **and** `src/api/schema.d.ts` from `api/openapi.yaml`. Edit only the YAML. Lint it with `bun run lint:api`.
- Line numbers below are as of commit f784e17 unless a step says otherwise. Find code by its symbol name if lines have moved.
- Do not edit any `calendars` block in `engine/fixtures/**`. Do not change `engine/src/tests/catalog/p*.rs`. If a replay figure changes, stop and report it: that is a bug.
- Do not change any `engine/fixtures/**/*.json` configuration (non-presentation, non-seed) file, unless D4 is decided as (b).
- **Exception for Task 2 only:** the mechanical 0.4.0 rename (`BusinessDayAdjustment` → `BusinessDayCalculation`, the five variant names, `with_calendar(x)` → `with_calendars([x])`, `default_calendar(x)` → `default_calendars([x])`) may touch fixture configurations, seeds, `p*.rs` and comments. Nothing else in those files changes, and no figure may move. A replay figure that moves is still a bug to report.
- Live seed accounts end at business date `2026-12-31` with a last action of `{"kind":"advance","to":"2026-12-31"}`.
- A pinned instalment that moves without a scenario reason is an engine discrepancy. Report it; don't re-pin it.
- Money in the UI shows as `USD 1,000.00` through `formatMoney` or `<Money>`.
- Playwright: copy `playwright.config.ts` to an untracked `playwright.local.config.ts` with `const port = 4357;`. Never commit the copy. Ports 4317, 4327, 4337, 4347 and 4617 belong to other sessions.
- Each re-pinned figure gets a one-line reason comment in code and one line in the spec's "Re-pinned figures" section.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Nothing between Task 2 and Task 12 is pushed to `main`.** From Task 2 on, a browser holding 0.3.1 data cannot read it until Task 9 lands, so the engine move ships only with the upgrade. Docs-only commits (Task 0) may be pushed.
- Default decisions, until the user says otherwise:
  - D1 (b): add `fixed-mortgage-forecast`;
  - D2 (a): replace untouched seed accounts, extended by Task 9 to accounts 0.4.0 cannot open;
  - D3 (a): a Schedule section;
  - D4 (a): prove backdated re-solve in a Rust test only;
  - D5 (a): no new forecast action on the bundled non-instalment documents.

## Task order and parallelism

- **Task 1 runs before anything else**, on 0.3.1, so that "before" is measured on today's code.
- **Task 0 gates every other task.** It is done: this plan is the reconciled one.
- The order is 0 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12.
  - Task 2's first step (capturing a 0.3.1 workspace) must run before its pin bump.
  - Task 6 must come before Task 7, which uses the regenerated `Instalment` and `LivePreview` types.
  - Task 9 must come after Task 8, because it needs the seed forms to want live, and both tasks edit `seed.rs` and `tests/service.rs`.
  - Only Task 6 and Task 8 may run in parallel after Task 5, because they touch different files. Merge Task 8 after Task 6.

---

### Task 0: Reconcile with the published API (done: 0.4.0)

**Files:**
- Modify: this plan, every task that names an assumption.
- Modify: the spec's "Engine API assumptions" section (now "Engine API (reconciled with 0.4.0)") and D2.

The full evidence (crate file and line for every row, the A6 experiment's output) is in `.superpowers/sdd/task-0-report.md`.

- [x] **Step 1: Confirm the release.** 0.3.2 was yanked. 0.4.0 is published (2026-12-15) with `business-calendar` 0.2.0/0.2.1. The plan targets 0.4.0.
- [x] **Step 2: Read the release notes and API.** `CHANGELOG.md` 0.4.0 and 0.3.2, `GUIDE.md` "Live accounts with an instalment", and the source of `AccountTypeRuntime` (registry copy of `transaction-rules-0.4.0`).
- [x] **Step 3: Fill in the reconciliation table.**

| | Assumption (spec) | Published 0.4.0 | Tasks edited |
|---|---|---|---|
| A1 | `open_live` accepts an instalment type | **True.** `open_live` stores the slots `open` would derive, all at zero until solved. A start-of-day slot on the start date posts as part of opening. | 4 |
| A2 | `instalments`, `fix_instalment`, `unfix_instalment`, `calculate_payment_from` work on a live account, and refuse slots before the open day | **True, generic and stricter.** `calculate_payment`, `calculate_payment_from`, `apply_calculated_instalment`, `fix_instalment`, `unfix_instalment`, `instalments` and `payment_cutoff` take `A: ChangeableAccount` (sealed; `LiveAccount` or `ForecastAccount`). They refuse slots **on or before** the open day with `Error::InvalidParams`, an unposted end-of-day slot on the open day included. `calculate_payment` on a live account solves from open day + 1; `calculate_payment_from(from)` refuses `from <= open day`. `instalments` returns every slot, posted and to come. | 4, 5, 6, 7 |
| A3 | A live account can be forecast on a copy from its open day | **True, as `projection`.** `projection(&LiveAccount) -> Result<ForecastAccount, Error>` continues the live account from its open day's positions, with no postings and the account's extensions; then `forecast(&mut copy, to)`. The yanked 0.3.2's `forecast_live` was removed in 0.4.0. `LiveAccount: Clone`. | 5 |
| A4 | `apply_changes` on a live instalment account reports `Applied.solved` and never alters a posted instalment | **True.** It re-derives the slots after the open day and re-solves from max(affected date, open day + 1) with `adjust_last_payment = false`, returning `Applied::solved` when a slot is left to solve. A back-dated batch re-runs past instalments at their stored amounts. | 5 |
| A5 | A rolled instalment has no `parent`; its triggered children have `parent` = the instalment's sequence | **True.** The instalment posts with `parent: None`; what it triggers posts with `parent: Some(instalment sequence)`. | 8 |
| A6 | 0.4.0 loads 0.3.1 `AccountState` and `ForecastAccount` JSON | **False.** As stored, none of the 24 seed accounts reopens (`unknown variant NoAdjustment`) and no stored configuration describes, so the type list fails. After renaming the five adjustment names, the 3 seed accounts without calendars reopen (`tiered-savings`, `tiered-savings-forecast`, `fixed-mortgage`); the 21 with calendars fail with `AccountMismatch` ("account calendar bindings differ from the saved account"). Fresh state is fine: the whole suite passes after Task 2. | 2, 9 |
| A7 | `advance` + `take_postings` equals the per-day `pending`/`roll` loop | **True by construction.** `advance` and `pending` both run the engine's internal `advance_days`; `roll` copies the pending postings, positions and snapshot. Task 11 Step 3 still proves it with its posting-equality check before using it. | 11 |
| A8 | A `StartOfDay` instalment due on day D posts when the live account opens day D | **True.** `start_day` runs start-of-day scheduled transactions and the instalment. The engine also freezes every slot on or before the open day, so `posted` needs no journal scan. | 4, 5 |

- [x] **Step 4: Rewrite the dependent code blocks.** Tasks 4, 5, 8, 9 and 11 use the published names. `solve_slots<A: ChangeableAccount>` has one call site per mode; Task 5 uses `projection` (A3 true, so no fallback). The `// 0.3.2 [An]` comments are dropped from code.
- [x] **Step 5: Check A5 and A6.** A5 from the source. A6 with a scratch worktree: a workspace seeded and exported on 0.3.1, imported into a 0.4.0 build (as a returning browser's OPFS store would hold it), then every account inspected, as stored and after the rename. Result above; Task 9 is rewritten for it.
- [ ] **Step 6: Commit** the edited plan and spec: "Reconcile the live instalment plan with transaction-rules 0.4.0". Push to `main`: it is a docs-only commit.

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

### Task 2: Move the engine to transaction-rules 0.4.0, with no behaviour change

0.4.0 changes signatures and renames the business-day adjustments, in code **and** in product JSON. This task does only that move: every figure stays as it is. It is one task with two commits: the 0.3.1 fixture first (Step 1, on 0.3.1), then the move (Steps 2–9). Review it step by step; each step names its files.

**Files:**
- Create: `engine/src/tests/fixtures/workspace-0.3.1.json` (Step 1; used by Task 9)
- Modify: `engine/Cargo.toml` (`transaction-rules = "=0.3.1"`), `engine/Cargo.lock`
- Modify (code): `engine/src/accounts.rs` (three `check_rules_with_calendars` calls: the live `Override` arm, the forecast `Override` arm and the forecast `Date`/`Property` arm)
- Modify (tests, rename only): `engine/src/tests/credit_card.rs`, `engine/src/tests/regression.rs`, `engine/src/tests/conformance.rs`, and `engine/src/tests/catalog/p{01,03,04,06,07,08,09,10,11,12,13,15,16,17,18,19,20}_*.rs`
- Modify (data, rename only): `engine/fixtures/{mortgage,calendar-mortgage,credit-card,tiered-savings-v2}.json`, `engine/fixtures/tiered-savings-forecast.seed.json`, `engine/fixtures/catalog/{01,03,04,06,07,08,09,10,11,12,13,15,16,17,18,19,20}-*.json` (configurations) and `engine/fixtures/catalog/01-everyday-checking.seed.json`
- Modify (API): `api/openapi.yaml` (the `business_day_adjustment` enum and description of the schedule definition schema, ~:1263-1266, and `CalendarBindings.schedules[].adjustment`, ~:1547); regenerate `api/openapi.json` and `src/api/schema.d.ts`
- Modify (UI, rename only): `src/lib/configuration-doc.ts` (the `Adjustment` union), `src/lib/configuration-summary.ts` and its test, `src/components/studio/schedules-editor.tsx` (the option values), `src/components/account-add-rule-fields.tsx` (the adjustment list and default), `src/components/effective-terms.tsx` (the `'NoAdjustment'` checks)
- Modify (version text): `src/main.tsx:235` (footer `Engine 0.3.1`, as of 671bde6), `README.md:3`, and the doc comments `engine/src/tests/credit_card.rs:14` and `engine/src/tests/catalog/mod.rs:1` (0.4.0's PRODUCTS.md differs from 0.3.1's only by the renames and a note on live instalment products, so point them at 0.4.0)
- Unchanged, checked: `engine/fixtures/tours/tiered-savings-backdate.tour.json` and every `*.presentation.json` name no adjustment. No demo code calls `is_due`, `get_all_dates`, `is_due_on` or `Expressions::evaluate`, or builds an `AccountState` literal (`grep -rn "is_due\|get_all_dates\|Expressions::evaluate\|AccountState {" engine/src` is empty; `configuration/expressions.rs` already calls `AccountTypeRuntime::evaluate`). `build_runtime` already calls `default_calendars`.

- [ ] **Step 1: Capture a 0.3.1 workspace for Task 9, before the bump.** Add a temporary ignored test to `engine/src/tests/service.rs` and run it once on the 0.3.1 code:

```rust
#[test]
#[ignore = "one-off: writes the 0.3.1 workspace fixture for the upgrade tests"]
fn capture_a_0_3_1_workspace() {
    let store = Arc::new(crate::repo::sqlite::SqliteStore::in_memory().unwrap());
    let service = Service::new(store.clone());
    block_on(service.ensure_seeded()).unwrap();
    // A seed the visitor changed: one forecast solve takes the balloon mortgage to revision 2.
    let revision = block_on(service.get_account("balloon-mortgage")).unwrap()["record"]["revision"].as_i64().unwrap();
    let solve = json!({ "kind": "solve", "from": "2026-01-30", "fixed": {}, "adjust_final": true });
    let preview = block_on(service.preview_action("balloon-mortgage", revision, solve)).unwrap();
    block_on(service.apply_action("balloon-mortgage", revision, preview["id"].as_str().unwrap())).unwrap();
    // Accounts the visitor opened: one on a type with calendars, one without.
    let form = |mode, opened_on: &str, values: &[(&str, &str)]| OpeningRequest::Form(OpeningForm {
        mode: Some(mode), opened_on: opened_on.into(), currency: None, calendars: None,
        values: values.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
    });
    for (label, revision, request) in [
        ("My balloon", "balloon-mortgage-v1", form(Mode::Forecast, "2026-01-30", &[("loan_amount", "300000"), ("maturity", "2030-06-30")])),
        ("My savings", "tiered-savings-v2", form(Mode::Live, "2026-12-01", &[("initial_deposit", "1000"), ("margin_percent", "0")])),
    ] {
        let preview = block_on(service.preview_opening(revision, request)).unwrap();
        block_on(service.open_account(label, preview["id"].as_str().unwrap(), None)).unwrap();
    }
    let mut dump = block_on(service.export_workspace()).unwrap();
    let types = ["tiered-savings-v2", "fixed-mortgage-v1", "calendar-mortgage-v1", "balloon-mortgage-v1"];
    let keep_ids = ["tiered-savings-forecast", "fixed-mortgage", "calendar-mortgage", "balloon-mortgage"];
    let tables = dump["tables"].as_object_mut().unwrap();
    tables["account_types"].as_array_mut().unwrap().retain(|row| types.contains(&row["revision"].as_str().unwrap()));
    // `calendar_bindings` is JSON text: an array of the calendar revisions the type binds.
    let bound: Vec<String> = tables["account_types"].as_array().unwrap().iter()
        .flat_map(|row| serde_json::from_str::<Vec<String>>(row["calendar_bindings"].as_str().unwrap_or("[]")).unwrap())
        .collect();
    tables["calendar_revisions"].as_array_mut().unwrap().retain(|row| bound.contains(&row["revision"].as_str().unwrap().to_owned()));
    tables["accounts"].as_array_mut().unwrap().retain(|row| {
        keep_ids.contains(&row["id"].as_str().unwrap()) || ["My balloon", "My savings"].contains(&row["label"].as_str().unwrap())
    });
    let ids: Vec<String> = tables["accounts"].as_array().unwrap().iter().map(|row| row["id"].as_str().unwrap().to_owned()).collect();
    for table in ["postings", "operations"] {
        tables[table].as_array_mut().unwrap().retain(|row| ids.contains(&row["account_id"].as_str().unwrap().to_owned()));
    }
    std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/src/tests/fixtures/workspace-0.3.1.json"),
        serde_json::to_string_pretty(&dump).unwrap()).unwrap();
}
```

  - The imports are those at the top of `tests/service.rs` (`Mode` comes from `crate::presentation`). The fixture keeps every calendar revision the four types bind (`calendar_bindings`, checked in Task 0's export) and no others.
  - Run `cargo test -j 4 --manifest-path engine/Cargo.toml capture_a_0_3_1_workspace -- --ignored --test-threads 4`. Check the file: 4 types, 6 accounts (`balloon-mortgage` at revision 2), `workspace` holding only `seeded`, `NoAdjustment` present in configurations and states. Expected size: well under 1 MB.
  - Delete the test (a 0.4.0 run would write a 0.4.0 workspace). Commit only the fixture: "Capture a 0.3.1 workspace for the upgrade tests".

- [ ] **Step 2: Bump the pin.** In `engine/Cargo.toml` change `transaction-rules = "=0.3.1"` to `transaction-rules = "=0.4.0"`. Run `cargo update -p transaction-rules --precise 0.4.0 --manifest-path engine/Cargo.toml`. Expected: `transaction-rules 0.3.1 -> 0.4.0` and `business-calendar 0.1.1 -> 0.2.1`.

- [ ] **Step 3: Migrate the code.** Run `cargo test --no-run -j 4 --manifest-path engine/Cargo.toml` and fix each error:
  - library: `runtime.check_rules_with_calendars(rules, cals)` → `runtime.check_rules(rules, cals)` (three calls in `accounts.rs`; each already passes `account.calendar_names()`). A call `check_rules(rules)` would become `check_rules(rules, &[])`; there is none today;
  - tests: `BusinessDayAdjustment::X` → `BusinessDayCalculation::<renamed X>`, `.with_calendar("GB")` → `.with_calendars(["GB"])` on `ScheduleType` and `OpenParams`, `default_calendar(x)` → `default_calendars([x])`; JSON strings in `regression.rs` and `conformance.rs` get the renamed values;
  - comments that name `with_calendar(..)` (`p06`, `p07`, `p10` line 8) say `with_calendars([..])`.
  - The renames are: `NoAdjustment` → `AnyDay`, `NextWorkingDay` → `NextBusinessDay`, `PreviousWorkingDay` → `PreviousBusinessDay`, `ClosestWorkingDay` → `ClosestBusinessDayOrNext`, `NextWorkingDayThisMonthOrPrevious` → `NextBusinessDayThisMonthOrPrevious`. Replace the long name first.
  - Task 0 did this in a scratch worktree: the library had exactly the three errors above, and the tests compiled after the renames.

- [ ] **Step 4: Rename the data.** Apply the same five renames to the fixture files listed above (configurations hold them as `business_day_adjustment`, the tiered-savings forecast seed in its `add_schedule` override). A sed script, long name first:

```bash
cat > /tmp/rename-adjustments.sed <<'EOF'
s/NextWorkingDayThisMonthOrPrevious/NextBusinessDayThisMonthOrPrevious/g
s/NoAdjustment/AnyDay/g
s/NextWorkingDay/NextBusinessDay/g
s/PreviousWorkingDay/PreviousBusinessDay/g
s/ClosestWorkingDay/ClosestBusinessDayOrNext/g
EOF
grep -rlE "NoAdjustment|WorkingDay" engine/fixtures | xargs sed -i '' -E -f /tmp/rename-adjustments.sed
grep -rnE "NoAdjustment|WorkingDay|BusinessDayAdjustment" engine/ --include=*.rs --include=*.json   # expected: nothing
git diff --stat engine/fixtures   # every changed line is an adjustment value
```

  No `calendars` block names an adjustment, so none changes. Check with `git diff -U0 engine/fixtures | grep '^[-+] ' | grep -v -E 'business_day_adjustment|adjustment'`: expected empty.

- [ ] **Step 5: Rename in the API and the UI.**
  - `api/openapi.yaml`: the schedule definition's `business_day_adjustment` enum becomes `[AnyDay, NextBusinessDay, PreviousBusinessDay, ClosestBusinessDayOrNext, NextBusinessDayThisMonthOrPrevious]`, its description "AnyDay when omitted."; `CalendarBindings.schedules[].adjustment` gets the same enum (the terms response serializes the engine's names, so `conformance` fails until this changes). Run `bun run lint:api` and `bun run generate:api`.
  - TS: rename the values in the five files listed above. Keep the human labels ("Next working day", "No adjustment"…) and the summary sentences as they are; only the values change. `effective-terms.tsx` shows `displayModelName(row.adjustment)`, so its terms table now reads "Next business day"; no e2e spec pins that text (`grep -rni "working day" e2e` is empty).
  - Run `bunx tsc --noEmit` and `bun test src`. Expected: PASS once `configuration-summary.test.ts` uses the new values.

- [ ] **Step 6: Run the whole Rust suite.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`.
  - Expected: everything passes with the same figures, and `describe` still returns forecast-only for instalments (the adapter hasn't changed). Task 0's scratch run: 355 passed, and the 3 `conformance` tests passed once the YAML enum was renamed.
  - If a pinned figure moved, the engine changed a calculation. Stop and report the test, the old and new values, and the CHANGELOG line that explains it, if any.
  - **The guided tour.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml print_tour_figures -- --ignored --nocapture`. Expected: `balance` 11500 and `accrued` 284.95000, with 13 `adjustment` postings, as pinned in `engine/fixtures/tours/tiered-savings-backdate.tour.json` (`expect.positions`, `expect.new_postings`); Task 0 measured exactly these on 0.4.0. If they move, re-pin `expect` from that output, update the step texts in the same file that state figures (`post-backdated`: "13 days in all"; `adjustments`: "Thirteen new daily interest rows … add 0.10 each"), and report it as a figure change.

- [ ] **Step 7: Build and check the frontend.** Run `bun run build:engine`, `bun run build`, `bun test src` and `bun run lint:api`. Then run `bunx playwright test -c playwright.local.config.ts --project chromium e2e/tour.spec.ts e2e/terms.spec.ts e2e/workspace.spec.ts`. Expected: PASS (fresh profiles; old data is Task 9's).

- [ ] **Step 8: Update the version text.** Footer `Engine 0.4.0`; README's pin sentence names `transaction-rules 0.4.0`; the two doc comments name 0.4.0's PRODUCTS.md.

- [ ] **Step 9: Commit.** Message: "Move the engine to transaction-rules 0.4.0". Don't push (see Global constraints).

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
  - The live opening of an instalment type will fail until Task 4 (the adapter's live branch refuses the recipe's solve step with "This action requires a forecast account."). No test exercises it yet.

- [ ] **Step 8: Commit.** Message: "Offer the live mode to Account Types with instalments".

---

### Task 4: Live instalment accounts in the adapter: open, schedule, solve

**Files:**
- Modify: `engine/src/accounts.rs`: `StoredMode::Live` (:299-314), `apply` live branch (:521-675), forecast `Solve` arm (:771-835), `view` (:843-884), and the new helpers `next_day` and `solve_slots`
- Create: `engine/src/tests/live_instalments.rs`
- Modify: `engine/src/tests/mod.rs`, to add `mod live_instalments;`

**Interfaces:**
- Consumes: Task 3's live recipe expansion (solve step in live mode).
- Produces: the live view of an instalment type has `instalments: [{date, amount, fixed, adjusted, posted}]`. Forecast rows gain `posted: false`.
- Produces: a slot is **posted** when its date is on or before the business date (`date <= account.open_day()`). That is the engine's own rule [A2, A8]: slots on or before the open day are history, including an end-of-day slot due today that posts at today's day end. A `StartOfDay` instalment due on the business date is already in the ledger.
- Produces: a live `solve` that refuses a `from` before the business date and a fixed date on or before it, with the messages below, and otherwise solves from the later of `from` and the day after the business date.
- Produces: `fn solve_slots<A: ChangeableAccount>(runtime, account: &mut A, business_date: Option<Date>, fixed_dates, adjusted_on, from, fixed, adjust_final, fixed_instalments) -> EngineResult<Value>`, returning the `SolveProjection` JSON. It is shared by both modes: forecast passes `business_date: None`, so forecast errors stay the engine's own.

- [ ] **Step 1: Write the failing tests** in `engine/src/tests/live_instalments.rs`:

```rust
//! Live accounts of Account Types with an instalment rule (transaction-rules 0.4.0).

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
    // 2026-12-31 that instalment has already posted when the day opened [A8], so it is frozen;
    // a solve from the business date is allowed and starts the next day.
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
        json!({ "kind": "solve", "from": "2026-12-31", "fixed": { "2026-12-31": "0" }, "adjust_final": true })));
    assert!(format!("{:?}", refused.unwrap_err()).contains("The instalment on 2026-12-31 is already posted."));
    let solved = block_on(service.preview_action(&id, revision,
        json!({ "kind": "solve", "from": "2026-12-31", "fixed": {}, "adjust_final": true }))).unwrap();
    let kept = instalments(&solved).iter().find(|r| r["date"] == "2026-12-31").unwrap();
    assert_eq!(kept["amount"], year_end["amount"], "the slot on the business date keeps its amount");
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

- [ ] **Step 4: Extract the shared solve.** Move the body of the forecast `AccountAction::Solve` arm (`accounts.rs:771-835`) into this helper. The instalment calls take any `A: ChangeableAccount` [A2], so one helper serves both modes:

```rust
/// The day after `date`: on a live account, the first day whose instalment may still change.
fn next_day(date: Date) -> EngineResult<Date> {
    Ok(date.tomorrow().map_err(|_| "The date is past the engine's horizon.")?)
}

/// Fixes, unfixes and re-solves the instalments from `from`. `business_date` is set on a live
/// account: slots on or before it are history [A2, A8], so `from` must not be before it, every
/// fixed date must be after it, and the solve starts the day after it. Forecast accounts pass
/// `None` and keep the engine's own errors. These checks run before any engine call, so a live
/// account never shows the engine's `InvalidParams` text.
#[allow(clippy::too_many_arguments)]
fn solve_slots<A: ChangeableAccount>(
    runtime: &AccountTypeRuntime,
    account: &mut A,
    business_date: Option<Date>,
    fixed_dates: &mut BTreeSet<Date>,
    adjusted_on: &mut Option<Date>,
    from: Date,
    mut fixed: BTreeMap<Date, Decimal>,
    adjust_final: bool,
    fixed_instalments: Vec<FixedInstalments>,
) -> EngineResult<Value> {
    let from = match business_date {
        Some(today) => {
            if from < today {
                return Err(format!("Past instalments cannot change. Solve from {today} or later.").into());
            }
            if let Some(date) = fixed.keys().find(|date| **date <= today) {
                return Err(format!("The instalment on {date} is already posted.").into());
            }
            // A fixed date that is now history stays as it is; it is no longer the user's to unfix.
            fixed_dates.retain(|date| *date > today);
            from.max(next_day(today)?)
        }
        None => from,
    };
    if !fixed_instalments.is_empty() {
        let slots: Vec<Date> = runtime
            .instalments(account)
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
    for &date in fixed_dates.iter().filter(|date| !fixed.contains_key(date)) {
        runtime.unfix_instalment(account, date)?;
    }
    for (&date, &amount) in &fixed {
        if amount < Decimal::ZERO || amount.round_dp(2) != amount {
            return Err(format!("Enter a non-negative amount in cents for {date}.").into());
        }
        runtime.fix_instalment(account, date, amount)?;
    }
    *fixed_dates = fixed.into_keys().collect();
    let solved = runtime.calculate_payment_from(account, from, adjust_final)?;
    *adjusted_on = runtime
        .instalments(account)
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

  - Import `ChangeableAccount` from `transaction_rules`.
  - The forecast arm becomes `let solved = solve_slots(runtime, &mut account, None, fixed_dates, adjusted_on, from, fixed, adjust_final, fixed_instalments)?; projection = Some(solved); **snapshot = account;`. With `None` the forecast path is exactly today's code.
  - `fixed_instalments` counts from the solve's first date: `from` on a forecast account, and the later of `from` and the day after the business date on a live one, so it never picks a slot the engine would refuse. The spec says the same.
  - Accepting `from` equal to the business date matters twice: the recipe's opening solve runs with `from` = the opening date, which is the live account's business date, and the dialog defaults `from` to the business date (Task 7). Both then solve from the next day; a slot on the business date is history either way. On the opening date this gives the forecast payment (0.4.0 GUIDE, "Live accounts with an instalment").
  - Run `cargo test -j 4 --manifest-path engine/Cargo.toml solve -- --test-threads 4`. Expected: PASS, unchanged.

- [ ] **Step 5: Add the live solve arm.** In the live branch of `apply`, before the `_ =>` fallback:

```rust
                AccountAction::Solve { from, fixed, adjust_final, fixed_instalments } => {
                    let solved = solve_slots(
                        runtime, &mut account, Some(action_date), fixed_dates, adjusted_on,
                        from, fixed, adjust_final, fixed_instalments,
                    )?;
                    journal.record(runtime, &mut account, action_date, Some(("solve", from, None)))?;
                    projection = Some(solved);
                }
```

  This needs the live pattern to bind `fixed_dates, adjusted_on`, so change it to `(StoredMode::Live { snapshot, journal, fixed_dates, adjusted_on }, action)`. Update the fallback's message to "This action is not available on a live account."

- [ ] **Step 6: Add the schedule to the live view.** In `view`, in the live arm, after the `json!` is built. `instalments` returns every slot, posted and to come [A2], so the view needs nothing from the journal:

```rust
            let mut live = json!({ /* as today */ });
            if runtime.product().instalment.is_some() {
                let today = account.open_day();
                live["instalments"] = runtime
                    .instalments(&account)
                    .into_iter()
                    .map(|(date, amount)| json!({
                        "date": date, "amount": amount.to_string(),
                        "fixed": fixed_dates.contains(&date),
                        "adjusted": adjusted_on == Some(date),
                        // History: posted, or (end-of-day timing) posting at today's day end [A8].
                        "posted": date <= today,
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

  `publication(configuration, presentation)` is the helper in `engine/src/tests/service.rs:166`. Make it `pub(super)`, or copy it. Publishing a renamed configuration starts a new lineage; check `publish_type` accepts it. A4 is true in 0.4.0: `apply_changes` on a live instalment account reports `solved` whenever a slot after the business date is left to solve, so the margin change re-solves.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml live_instalments -- --test-threads 4`. Expected: the forecast tests fail with "This action is not available on a live account.", and the change tests fail because there is no `projection`.

- [ ] **Step 3: Add the live forecast arm.** [A3] `projection` returns a `ForecastAccount` that continues the live account from its business date's positions, with no postings and the account's extensions; the live account is not touched.

```rust
                AccountAction::Forecast { to } => {
                    if to <= action_date {
                        return Err("Forecast through a date after the business date.".into());
                    }
                    let mut copy = runtime.projection(&account)?;
                    runtime.forecast(&mut copy, to)?;
                    projection = Some(json!({
                        "through": to,
                        "positions": positions(runtime, &copy),
                        "postings": posting_rows(runtime, copy.transactions())?,
                    }));
                }
```

  Don't call `journal.record` on the copy. The arm must not assign `account` or `journal`, so the `**snapshot = runtime.save_state(&account)?` below writes back the unchanged account. The copy's postings start with the business date's day end, so every projected `valueDate` is on or after the business date.

- [ ] **Step 4: Re-solve after dated changes.** [A4] On a live instalment account, `apply_changes` already re-derives the slots after the business date and re-solves them from the later of the change's date and the next day, without adjusting the last payment, and reports it in `Applied::solved`. As the forecast arms do today, the adapter then re-solves once more with `adjust_final: true`, keeping the account's fixed future dates at their amounts. In the live `Property`, `Date` and `Override` arms, keep the `apply_changes` result and add the re-solve after the `journal.record` of the change, so the operation is listed first:

```rust
                    let applied = runtime.apply_changes(&mut account, &changes, &history)?;
                    // … check_rules (Override arm) and journal.record as today …
                    if applied.solved.is_some() {
                        // Fixed slots after the business date keep their amounts; history is not re-fixed.
                        let kept: BTreeMap<Date, Decimal> = runtime
                            .instalments(&account)
                            .into_iter()
                            .filter(|(date, _)| fixed_dates.contains(date) && *date > action_date)
                            .collect();
                        projection = Some(solve_slots(
                            runtime, &mut account, Some(action_date), fixed_dates, adjusted_on,
                            from.max(action_date), kept, true, Vec::new(),
                        )?);
                    }
```

  `journal.record` takes the change's postings first; `apply_changes` on a live account refuses untaken postings, and the solve posts nothing. A change whose `from` is after the loan's last slot reports `solved: None` (nothing left to solve), and then there is no projection.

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
  - `Instalment`: add `"posted": {"type": "boolean", "description": "On or before the business date: the instalment is history (posted, or, with end-of-day timing, posting at today's day end) and cannot be fixed or re-solved. Always false on a forecast account."}` and add `posted` to `required`.
  - `LiveView`: add `"instalments": {"type": "array", "description": "Present when the Account Type has an instalment rule: the whole schedule, posted rows first.", "items": {"$ref": "#/components/schemas/Instalment"}}`. It is not required.
  - `LiveSummary` (the account list's live snapshot, closed with `additionalProperties: false`): add the same optional `instalments`. `repo/mod.rs` `summary_of` keeps `instalments` in list rows, so without this the list response for a live instalment account breaks the schema.
  - `LivePreview` (new): a copy of `LiveView` with `"description": "A LiveView with the optional result of the previewed action. Repeats the LiveView fields because a closed schema cannot be extended with allOf."` and `"projection": {"oneOf": [ForecastProjection, SolveProjection]}`.
  - `AccountPreviewView`: map `live` to `LivePreview`, and set `"description": "A forecast or solve preview carries a projection; so does a dated change that re-solved instalments."`
  - `AdvanceAction.description`: "advance rolls a live account. forecast projects either mode; on a live account it projects a copy from the business date and leaves the account unchanged."
  - The solve action schema (find `"solve"` in `ActionKind` users): add the description "On a live account, `from` must be on or after the business date and every fixed date after it; the instalments re-solve from the day after the business date."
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
  - Expected: the live check passes. Coverage passes for all ten converted accounts, because instalment children are attributed by `parent` [A5, true in 0.4.0: the instalment posts with no parent and its triggered children carry its sequence].
  - If a rule doesn't fire, change the scenario as the seed coverage spec allows (amounts and dates), and record the change.

- [ ] **Step 5: Re-pin the figures.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml catalog -- --test-threads 4`.
  - `SEEDED`: the ten rows now report 2026-12-31 positions. Re-pin each from the failure output with `// live since 0.4.0, business date 2026-12-31 (was <old>, a forecast opening value)`.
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

### Task 9: Returning browsers: upgrade a 0.3.1 workspace

A browser seeded by the previous release holds a workspace that 0.4.0 cannot read as stored (Task 0, A6 false):
- every stored configuration and account state names the old adjustments (`NoAdjustment`…), so no account opens and the type list fails;
- after renaming them, accounts without calendars open (in the seed data: `tiered-savings`, `tiered-savings-forecast`, `fixed-mortgage`), but every account with calendars fails with `AccountMismatch`, because 0.4.0's calendar hash no longer covers per-schedule calendar names. That is 21 of the 24 seed accounts, on the 19 bundled types with a `calendars` block: calendar, tracker, interest-only and balloon mortgages, personal loan, equipment lease, both deferred-interest accounts, student loan, credit card and twin, checking, CD, goal saver, overdraft, revolving credit facility, invoice factoring, escrow, treasury bond, brokerage and sweep. The engine's answer is to open them again.

So a one-time upgrade (seed generation 2) runs when such a workspace loads. It never fails the load:
1. it renames the five adjustment names in every stored configuration and account state;
2. it replaces every **untouched** seed account (a bundled seed id, at account revision 1, on the bundled revision) whose state no longer opens or whose mode differs from the bundled seed's (D2: the forecast instalment seeds become live), and opens bundled seeds that are missing;
3. it keeps every other account that opens (the visitor's changes and accounts, on types without calendars);
4. it lists the rest, the visitor's changed or opened accounts that 0.4.0 cannot open, as **outdated**. The Accounts page explains them and offers Remove and Reset to demo data; opening one shows the same explanation instead of an error.

**Files:**
- Create: `engine/src/upgrade.rs` (`SEED_GENERATION`, `rename_adjustments`) and add `mod upgrade;` to `engine/src/lib.rs`
- Modify: `engine/src/repo/mod.rs`: `Workspace::{setting, set_setting}`, `AccountTypes::rewrite_configurations`, `Accounts::rewrite_account_states`
- Modify: `engine/src/repo/sqlite.rs`, `engine/src/repo/contract.rs`
- Modify: `engine/src/seed.rs` (`Bundle::seed_mode`)
- Modify: `engine/src/service.rs`: `ensure_seeded`, new `upgrade_workspace`, `seed_one` (extracted from `seed`), `import_workspace`, `refuse_outdated` in `get_account`, `terms`, `preview_action` and `compare_accounts`, new `outdated_accounts`
- Modify: `engine/src/router.rs` (`GET /workspace/outdated-accounts`)
- Modify: `api/openapi.yaml` (the new path and its `OutdatedAccounts` schema; a `409` `account_outdated` response on `GET /accounts/{id}`, `GET /accounts/{id}/terms`, `POST /accounts/{id}/previews` and `GET /accounts/{id}/comparison`); regenerate with `bun run generate:api`
- Modify: `src/account-api.ts`, `src/account-browser-api.ts` (`listOutdatedAccounts`)
- Create: `src/components/outdated-accounts.tsx` (`OutdatedAccountsNotice`, `OutdatedAccount`)
- Modify: `src/main.tsx` (`Accounts` renders the notice), `src/components/configured-accounts.tsx` (`ConfiguredAccountDetail` renders `OutdatedAccount` on `account_outdated`)
- Test: `engine/src/tests/service.rs`, `engine/src/tests/conformance.rs`, `engine/src/tests/router.rs`; create `e2e/upgrade.spec.ts`. All use Task 2's `engine/src/tests/fixtures/workspace-0.3.1.json`.

**Interfaces:**
- Produces: `pub(crate) const SEED_GENERATION: i64 = 2;` stored as the workspace setting `seed_generation` (absent means 1). A fresh seed writes it before `mark_seeded`.
- Produces: the workspace setting `outdated_accounts`, a JSON array of account ids, written by the upgrade.
- Produces: `GET /api/v1/workspace/outdated-accounts` → `200 { "items": [{ "id", "label", "revision" }] }`, the listed accounts that still exist, in Accounts-list order.
- Produces: `409 { "code": "account_outdated", "detail": OUTDATED }` from the four account routes above for a listed account, where `OUTDATED` is: "This account was saved by an earlier version of the demo, and transaction-rules 0.4.0 cannot open it. Remove it, or reset the workspace to the demo data."
- Unchanged: the store schema (the settings live in the existing `workspace` table), so exports keep schema 4 and a 0.3.1 export still imports.

- [ ] **Step 1: Write the failing Rust tests.** In `engine/src/tests/service.rs`:

```rust
const OLD_WORKSPACE: &str = include_str!("fixtures/workspace-0.3.1.json");

/// A store holding the 0.3.1 workspace as a returning browser's OPFS store holds it.
fn old_workspace() -> (Arc<SqliteStore>, Service) {
    let dump: Value = serde_json::from_str(OLD_WORKSPACE).unwrap();
    let store = Arc::new(SqliteStore::in_memory().unwrap());
    block_on(store.import_workspace(crate::repo::WorkspaceDump {
        schema: dump["schema"].as_i64().unwrap(),
        tables: dump["tables"].as_object().unwrap().clone(),
    }))
    .unwrap();
    (store.clone(), Service::new(store))
}

fn ids_labelled(service: &Service, label: &str) -> Vec<String> {
    block_on(service.list_accounts()).unwrap().iter()
        .filter(|a| a["label"] == label).map(|a| a["id"].as_str().unwrap().to_owned()).collect()
}

#[test]
fn a_returning_0_3_1_workspace_upgrades_on_load() {
    let (store, service) = old_workspace();
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(store.setting("seed_generation")).unwrap().as_deref(), Some("2"));
    assert!(block_on(service.list_types(None)).is_ok(), "every stored configuration describes again");
    // Untouched seeds: replaced when they no longer open or want another mode, kept otherwise.
    for (id, mode) in [("fixed-mortgage", "live"), ("calendar-mortgage", "live"), ("tiered-savings-forecast", "forecast"),
                       ("fixed-mortgage-forecast", "forecast"), ("tiered-savings", "live")] {
        let account = block_on(service.get_account(id)).unwrap();
        assert_eq!((account["record"]["snapshot"]["mode"].as_str(), account["record"]["revision"].as_i64()), (Some(mode), Some(1)), "{id}");
    }
    // The visitor's account on a type without calendars still opens, unchanged.
    let savings = ids_labelled(&service, "My savings");
    assert_eq!(block_on(service.get_account(&savings[0])).unwrap()["record"]["snapshot"]["businessDate"], "2026-12-01");
    // The changed seed and the visitor's account on a type with calendars are listed, and refused with an explanation.
    let mine = ids_labelled(&service, "My balloon");
    let listed = block_on(service.outdated_accounts()).unwrap();
    let names: Vec<_> = listed.iter().map(|a| a["label"].as_str().unwrap()).collect();
    assert_eq!(names, ["Balloon Mortgage", "My balloon"]);
    assert_eq!(listed[0]["revision"], 2);
    let refused = block_on(service.get_account(&mine[0])).unwrap_err();
    assert_eq!((refused.status, refused.code.as_str()), (StatusCode::CONFLICT, "account_outdated"));
    assert!(refused.detail.contains("transaction-rules 0.4.0 cannot open it"));
    // Removing one shortens the list; a second load changes nothing.
    block_on(service.delete_account(&mine[0], 1)).unwrap();
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(service.outdated_accounts()).unwrap().len(), 1);
    // Every bundled seed opens.
    for bundle in crate::seed::BUNDLES {
        for seed in bundle.seeds().unwrap() {
            if seed.id != "balloon-mortgage" { block_on(service.get_account(&seed.id)).unwrap(); }
        }
    }
}

#[test]
fn importing_a_0_3_1_export_upgrades_it() {
    let service = Service::new(Arc::new(seeded_store()));
    block_on(service.import_workspace(serde_json::from_str(OLD_WORKSPACE).unwrap())).unwrap();
    assert_eq!(block_on(service.outdated_accounts()).unwrap().len(), 2);
    assert_eq!(block_on(service.get_account("calendar-mortgage")).unwrap()["record"]["snapshot"]["mode"], "live");
}
```

  - Use the real field names of `ApiError` (`status`, `code`, `detail` as of 671bde6) and the helpers already in `service.rs` (`seeded_store` is `crate::tests::seeded_store`).
  - In `engine/src/upgrade.rs`, a unit test: `rename_adjustments` renames all five names under `business_day_adjustment` and `adjustment`, leaves `"adjustment": true` (a posting flag), `"end_type": "NoEnd"` and any other key alone, returns `false` on a second run, and leaves a 0.4.0 configuration unchanged.
  - In `contract.rs`: `setting` is `None` on a fresh store and returns what `set_setting` wrote (twice, the second overwriting); `rewrite_configurations` and `rewrite_account_states` change only the rows whose closure returns `Some`, and return that count.
  - In `conformance.rs`: `GET /workspace/outdated-accounts` and the `409` of `GET /accounts/{id}` conform, on the upgraded fixture.
  - `seeding_twice_leaves_the_bundled_types_and_accounts` and `reset_then_seeding_restores_the_seed_state` keep passing: a seeded store is at generation 2, so the upgrade does nothing.

- [ ] **Step 2: Run them and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml upgrade -- --test-threads 4`, then the same with `contract`. Expected: FAIL to compile (the methods are missing).

- [ ] **Step 3: The rename.** `engine/src/upgrade.rs`:

```rust
//! One-time upgrade of a workspace saved by an earlier release.

use serde_json::Value;

/// Bumped when a returning workspace must be upgraded on load.
/// 2: transaction-rules 0.4.0. Renamed business-day adjustments; instalment seeds open live.
pub(crate) const SEED_GENERATION: i64 = 2;

/// transaction-rules 0.4.0 renamed these (CHANGELOG 0.4.0), in product and saved-account JSON.
const RENAMED: [(&str, &str); 5] = [
    ("NoAdjustment", "AnyDay"),
    ("NextWorkingDay", "NextBusinessDay"),
    ("PreviousWorkingDay", "PreviousBusinessDay"),
    ("ClosestWorkingDay", "ClosestBusinessDayOrNext"),
    ("NextWorkingDayThisMonthOrPrevious", "NextBusinessDayThisMonthOrPrevious"),
];

/// Renames 0.3 adjustments wherever one is the value of `business_day_adjustment` (a schedule
/// type, also inside account rules) or `adjustment` (a schedule). Returns whether anything changed.
pub(crate) fn rename_adjustments(value: &mut Value) -> bool {
    match value {
        Value::Object(map) => map.iter_mut().fold(false, |changed, (key, item)| {
            let renamed = (key == "business_day_adjustment" || key == "adjustment")
                .then(|| item.as_str().and_then(|old| RENAMED.iter().find(|(from, _)| *from == old)))
                .flatten();
            match renamed {
                Some((_, to)) => { *item = Value::from(*to); true }
                None => rename_adjustments(item) | changed,
            }
        }),
        Value::Array(items) => items.iter_mut().fold(false, |changed, item| rename_adjustments(item) | changed),
        _ => false,
    }
}
```

  (`fold` keeps visiting after the first change; `rename_adjustments(item) | changed` evaluates the call first.)

- [ ] **Step 4: The store methods.** In `repo/mod.rs` and `sqlite.rs`, following `backfill_calendar_bindings`:

```rust
    // Workspace
    async fn setting(&self, name: &str) -> RepoResult<Option<String>>;
    async fn set_setting(&self, name: &str, value: &str) -> RepoResult<()>;   // INSERT … ON CONFLICT (name) DO UPDATE
    // AccountTypes: rewrites `configuration` where the closure returns Some, in one transaction.
    async fn rewrite_configurations(&self, rewrite: &(dyn for<'a> Fn(&'a Value) -> Option<Value> + Sync)) -> RepoResult<u64>;
    // Accounts: rewrites `state` where the closure returns Some, in one transaction.
    async fn rewrite_account_states(&self, rewrite: &(dyn for<'a> Fn(&'a str) -> Option<String> + Sync)) -> RepoResult<u64>;
```

  Check the `workspace` table's columns in `engine/migrations/0001_init.sql` (`name`, `value` as used by `mark_seeded`). Removing an account uses the existing `Accounts::delete_account(id, revision)`, which already deletes its postings, operations and previews in one transaction.

- [ ] **Step 5: The upgrade.** In `service.rs`, `ensure_seeded`'s seeded branch calls `self.upgrade_workspace().await?` **first**, before `backfill_lineage`, `refresh_presentations` and `top_up`: until the rename, no stored configuration describes. The fresh-seed branch calls `set_setting("seed_generation", SEED_GENERATION)` before `mark_seeded`.

```rust
    /// Brings a workspace from an earlier release up to SEED_GENERATION. Each step can run again,
    /// and the generation is written last, so an interrupted upgrade starts over on the next load.
    async fn upgrade_workspace(&self) -> ApiResult<()> {
        let generation = self.store.setting("seed_generation").await?.and_then(|v| v.parse().ok()).unwrap_or(1);
        if generation >= upgrade::SEED_GENERATION {
            return Ok(());
        }
        self.store.rewrite_configurations(&|configuration| {
            let mut configuration = configuration.clone();
            upgrade::rename_adjustments(&mut configuration).then_some(configuration)
        }).await?;
        self.store.rewrite_account_states(&|state| {
            let mut state: Value = serde_json::from_str(state).ok()?;
            upgrade::rename_adjustments(&mut state).then(|| state.to_string())
        }).await?;
        let mut outdated = Vec::new();
        for account in self.store.accounts().await? {
            let kind = self.account_type(&account.product_revision).await?;
            let view = on_type("inspect_account", &kind, json!({ "state": account.state })).ok();
            let untouched = seed::find_seed(&account.id)
                .filter(|(_, seed)| account.revision == 1 && seed.product_revision == account.product_revision);
            match (view, untouched) {
                (Some(view), Some((bundle, seed))) if view["mode"] == bundle.seed_mode(&seed)? => {}
                (_, Some((_, seed))) => {
                    self.store.delete_account(&account.id, 1).await?;
                    self.seed_one(&kind, seed).await?;
                }
                (Some(_), None) => {}
                (None, None) => outdated.push(account.id.clone()),
            }
        }
        // Bundled seeds this workspace lacks on a revision it has: new in this release
        // (fixed-mortgage-forecast), or deleted by an interrupted upgrade. Wholly absent bundles are top_up's.
        for bundle in seed::BUNDLES {
            let Some(kind) = self.store.account_type(&revision_of(&bundle.seeds()?)?).await? else { continue };
            for seed in bundle.seeds()? {
                if self.store.account(&seed.id).await?.is_none() {
                    self.seed_one(&kind, seed).await?;
                }
            }
        }
        let outdated = serde_json::to_string(&outdated).map_err(|_| ApiError::internal())?;
        self.store.set_setting("outdated_accounts", &outdated).await?;
        self.store.set_setting("seed_generation", &upgrade::SEED_GENERATION.to_string()).await?;
        Ok(())
    }
```

  - Extract `seed_one(&self, kind: &AccountTypeRecord, seed: seed::Seed) -> ApiResult<()>` from the loop body of `seed` (`open_seeded(kind, seed.form, seed.actions, seed.label, Some(seed.id))`), and have `seed` call it.
  - `Bundle::seed_mode` in `seed.rs`:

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

  - `outdated_accounts()` reads the setting and returns `{id, label, revision}` for the ids that still exist, in `accounts()` order. `refuse_outdated(&self, id)` returns `Err(ApiError::new(StatusCode::CONFLICT, "account_outdated", OUTDATED))` for a listed id; call it first in `get_account`, `terms`, `preview_action` and `compare_accounts` (both ids). An account that fails to open but is not listed keeps today's `internal_error`.
  - `import_workspace`: before its `describe` check, apply `rename_adjustments` to each `account_types[].configuration` and `accounts[].state` text in the document, so a 0.3.1 export imports. After the store import, call `self.upgrade_workspace().await?`. A current export carries `seed_generation = 2`, so for it the upgrade does nothing.
  - The upgrade never fails on an account it cannot open; only storage errors stop it. A failed `ensure_seeded` would stop the worker ("The account service stopped. Reload the page."), which is the crash this task prevents.
  - Record in the spec (§9): a re-seeded account gets a new `created_seq`, so it moves to the end of the Accounts list (for a 0.3.1 workspace that is 21 accounts); a bundled seed the visitor had deleted comes back once; an old opening preview's `applied_account_id` may name a re-created id, which is harmless; two tabs cannot upgrade at once, because the worker holds the OPFS store exclusively. Stored product revisions are rewritten in place by the rename: their meaning is unchanged, only the engine's spelling.

  Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. Expected: PASS.

- [ ] **Step 6: The API.** `router.rs`: `("/workspace/outdated-accounts", get(outdated_accounts))` and `("GET", "/workspace/outdated-accounts")` in the route list. `api/openapi.yaml`: the path, with `OutdatedAccounts: { items: [{ id: string, label: string, revision: integer }] }` (closed, all required) and the description "Accounts saved by an earlier version of the demo that this engine cannot open. Remove them or reset the workspace."; the `409` response (the existing problem schema, code `account_outdated`) on the four routes. Run `bun run lint:api`, `bun run generate:api`, then the `conformance` and `router` tests.

- [ ] **Step 7: The UI.** `listOutdatedAccounts(): Promise<{ id: string; label: string; revision: number }[]>` in `account-api.ts`, implemented in `account-browser-api.ts` like `listAccounts`. Then `src/components/outdated-accounts.tsx`:
  - `OutdatedAccountsNotice({ api, onRemoved })`, rendered by `Accounts` in `main.tsx` above the accounts panel, only when the list is not empty:
    - a `section.panel` with the heading **Accounts from an earlier version**;
    - the text: "The demo now runs transaction-rules 0.4.0, which cannot open these accounts. They were saved by the earlier version. The demo accounts you had not changed were restored. Remove these accounts, or reset the workspace to the demo data.";
    - one row per account: its label as a link to `configuredAccountPath(id)`, and a **Remove** button;
    - a link **Reset to demo data** to `#/workspace` (its Reset section does the rest);
    - Remove opens an `ActionDialog` titled **Remove account** with the summary `Removes ${label} and its history from this browser.` and a destructive primary **Remove**. It calls `api.deleteAccount(id, revision)`, then `onRemoved()`, which reloads the list and the notice.
  - `OutdatedAccount({ api, id })`, rendered by `ConfiguredAccountDetail` when `getAccount` fails with `AccountHttpError` code `account_outdated` (instead of the `AccountAlert`):
    - a `section.panel` with the heading **This account can't be opened**;
    - the text: "It was saved by an earlier version of the demo, and transaction-rules 0.4.0 cannot open it. Remove it, or reset the workspace to the demo data.";
    - **Remove**, through the same dialog (the revision comes from `listOutdatedAccounts`), which then navigates to `#/accounts`; and the **Reset to demo data** link.
  - Run `bunx tsc --noEmit` and `bun test src`.

- [ ] **Step 8: The browser test.** `e2e/upgrade.spec.ts`. The app can't plant raw OPFS data from outside, but Import goes through the same upgrade (Step 5), so the test imports the 0.3.1 fixture:

```ts
// e2e/upgrade.spec.ts
import { actionDialog, expect, panel, resetWorkspace, test } from './fixtures';

const OLD_WORKSPACE = 'engine/src/tests/fixtures/workspace-0.3.1.json';

test.beforeEach(async ({ page }) => { await resetWorkspace(page); });

test('a workspace from the previous release opens, and explains what it cannot open', async ({ page }) => {
  await page.goto('./#/workspace');
  await page.getByLabel('Workspace file').setInputFiles(OLD_WORKSPACE);
  await page.getByRole('button', { name: 'Import…' }).click();
  await actionDialog(page, 'Import workspace').getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Workspace imported.')).toBeVisible();

  await page.goto('./#/accounts');
  const notice = panel(page, 'Accounts from an earlier version');
  await expect(notice).toContainText('transaction-rules 0.4.0, which cannot open these accounts');
  await expect(notice.getByRole('link', { name: /balloon/i })).toHaveText(['Balloon Mortgage', 'My balloon']);
  // An untouched seed came back as this release seeds it.
  await expect(page.getByRole('row').filter({ hasText: 'Calendar Mortgage' })).toContainText('Live');

  await notice.getByRole('link', { name: 'My balloon' }).click();
  const detail = panel(page, "This account can't be opened");
  await expect(detail).toContainText('transaction-rules 0.4.0 cannot open it');
  await detail.getByRole('button', { name: 'Remove' }).click();
  await actionDialog(page, 'Remove account').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page).toHaveURL(/#\/accounts$/);
  await expect(notice.getByRole('link', { name: /balloon/i })).toHaveText(['Balloon Mortgage']);
});
```

  Adjust selectors to the real markup (the Accounts table's mode column, `panel`'s heading level), not the assertions. Run it in Chromium, WebKit and Firefox. WebKit's persistent context keeps the imported workspace, and the next test's `resetWorkspace` clears it.

- [ ] **Step 9: Commit.** Message: "Upgrade workspaces saved by the previous release, and explain the accounts 0.4.0 cannot open".

---

### Task 10: Browser tests in Chromium, WebKit and Firefox

**Files:**
- Modify: `e2e/smoke.spec.ts` (:6, :13-40, :93, :95-130), `e2e/presentation.spec.ts` (:37-75, :210-260, :296), `e2e/catalog.spec.ts` (:7-40), `e2e/action-dialog.spec.ts` (:95-99), and every other spec that `grep -ln "Fixed Mortgage\|fixed-mortgage\|Student Loan\|Personal Loan\|Tracker\|Balloon\|Lease\|Deferred\|Run day ends" e2e/*.ts` lists
- Create: `e2e/live-instalments.spec.ts`
- Run, not edit: `e2e/upgrade.spec.ts` (Task 9) and `e2e/tour.spec.ts`, in all three browsers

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

- [ ] **Step 1: Measure.** Repeat Task 1, Steps 3 and 4 on this branch, on the same machine. Record "After (0.4.0, 23 live accounts of 25): Chromium median N ms, native release N ms, +N ms." The difference includes the engine move (Task 2) as well as the ten new live histories. If it is over budget, measure a build at Task 2's commit too, to tell the two apart.

- [ ] **Step 2: Check the budget.** If Chromium grows by 3,000 ms or less, go to Step 4.

- [ ] **Step 3: If any browser grows by more than 3,000 ms, or any browser's first load exceeds 12 s (the e2e reset waits 15 s), speed up the seeding path [A7].** Change only seeding: add a `fast` flag that `preview_all`, the seeding entry point, passes to `apply` for `Advance`, and leave user advances on the per-day loop. When `fast` is set, replace the per-day loop with one engine call per advance:

```rust
                AccountAction::Advance { to } => {
                    if to <= action_date {
                        return Err("Target business date must be after the current business date.".into());
                    }
                    runtime.advance(&mut account, to)?; // [A7]: same engine day loop as pending/roll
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
- Modify: `PLAN.md` (:3 pin; :5 PRODUCTS.md and changelog links; :19 Actions; :29 property changes; :61 guide link; the "Catalog and polish" row (:103, as of 671bde6), where forecast accounts lead with their first instalment; plus a new **Shipped** note in the status table)
- Modify: `INFORMATION-ARCHITECTURE.md` (:16-17 tree, :47 Overview, :49 Forecast, :60-65 instalment flow, :71, :78, :111 guide link)
- Modify: `README.md:53` (Fixed Mortgage demo text)
- Modify: the spec: set Status to "Shipped" with the date

- [ ] **Step 1: Update `PLAN.md`.**
  - Pin sentence: `=0.4.0`. Link the 0.4.0 CHANGELOG, GUIDE and PRODUCTS.md (`https://github.com/FreeSideNomad/transaction-rules/blob/v0.4.0/…`), and say 0.4.0 renamed the business-day adjustments.
  - Line 19, Actions: "Live accounts support posting, back-valuing with a preview, advancing or closing a day, and, on products with instalments, re-solving, fixing or unfixing future instalments. Instalments on or before the business date are frozen. A live account whose presentation offers **Run forecast** (every instalment product, and any type with default actions) projects a copy from its business date." The bundled savings, card and deposit documents author their actions without `forecast`; adding it to them is out of scope (D5).
  - Line 29: "On accounts with instalments, Live or Forecast, preview the re-solved payment schedule."
  - The "Catalog and polish" row (:103): "Live instalment accounts lead with their next instalment and forecast accounts with their first."
  - Status: add a row "Live instalment accounts on transaction-rules 0.4.0 | **Shipped** <date>: …" with what was checked in which browsers, the seeding times before and after, the returning-profile check (Step 5), and what was not checked.

- [ ] **Step 2: Update `INFORMATION-ARCHITECTURE.md`.**
  - Under the account, add `├── Schedule  Posted and future instalments · Fix or unfix future payments · Solve remaining payments (Live accounts with instalments)`.
  - Overview (:47): put **Re-solve instalments** and **Run forecast** on Live accounts whose product has instalments. Lead with the next instalment on Live and the first on Forecast.
  - Forecast (:49): "On Live accounts, compute a projection on an isolated copy from the business date, comparing today's positions with the projection. The account is unchanged. On any account with instalments, offer instalment solving for unposted instalments."
  - Instalment flow (:60-65): start from **Schedule** on a Live account or **Forecast → Instalments** on a Forecast account, and add: "Posted instalments are shown but cannot be selected."
  - Accounts: "After an engine upgrade, accounts the new engine cannot open are listed above the accounts with Remove and Reset to demo data."
  - Change the 0.3.1 guide link to 0.4.0.

- [ ] **Step 3: Update `README.md:53`** to describe the live Fixed Mortgage and the forecast twin.

- [ ] **Step 4: Run the full gate.** All of these must pass on the branch, rebased on `origin/main`:

```bash
cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4
bun test src
bun run lint:api
bun run build:engine
bun run build
bunx playwright test -c playwright.local.config.ts --project chromium --project webkit --project firefox
```

  - The Playwright run is the **whole** suite, in all three browsers, including `tour.spec.ts` (the guided tour already on `main`) and `upgrade.spec.ts`. A skip needs a recorded reason, as Task 10 says.
  - Every seeded account opens: `every_instalment_seed_is_live_at_year_end` (Task 8) and the upgrade test's "every bundled seed opens" (Task 9) pass. Every seed is live except the two forecast twins, `tiered-savings-forecast` and `fixed-mortgage-forecast` (D1).

- [ ] **Step 5: Prepare a returning profile, before pushing.** The deployed site still runs 0.3.1. Open it in a persistent browser profile that outlives the session (a Playwright `chromium.launchPersistentContext` on a scratch directory, or the browser pane). Let it seed. Then change a seed account with calendars (for example run a solve on Balloon Mortgage) and open one account of your own on a type with calendars. Close the profile.

- [ ] **Step 6: Commit and ship.**
  - Commit: "Document live instalment accounts".
  - Push to `main` as a fast-forward (`git push origin HEAD:main`; never force).
  - Run `gh run list --limit 5` until the Pages deploy and the browsers workflow for this commit are both green. A red run is not shipped: fix it and push again.

- [ ] **Step 7: Check the deployed site.**
  - **Returning profile** (Step 5): the app loads without "The account service stopped"; the Accounts page shows **Accounts from an earlier version** listing exactly the changed seed and your own account; opening either shows the explanation; Remove works; the other demo accounts open.
  - **A mortgage is live:** Fixed Mortgage lists as Live with its next payment, its Schedule section shows the posted 2026 rows as Posted, and Re-solve offers only 2027 dates. Fixed Mortgage · forecast is listed.
  - **The guided tour plays** to its last step, with balance and accrued interest as pinned.
  - A fresh profile seeds within the 12 s ceiling.
  - Record what was and wasn't checked in `PLAN.md`'s Shipped note, in a follow-up docs commit pushed the same way.

---

## How the reviews shaped this (review-1, 2026-12-15)

The review is saved verbatim in `docs/reviews/live-instalment-accounts-plan-review-1.md`. Every Critical and Major finding was spot-checked against the code before this revision.

| Finding | Severity | Verdict | Change made |
|---|---|---|---|
| C1: `posted` wrong for StartOfDay instalments | Critical | confirmed (8 of 9 types are `StartOfDay`; the balloon has a 2026-12-31 slot) | `posted_slots` derives `posted` from the journal; `earliest_change` bounds solve, fix and re-solve; new [A8]; balloon year-end test; catalog.spec re-pin note (Tasks 0, 4, 5, 10; spec §3). Superseded by the 0.4.0 reconciliation: the engine freezes every slot on or before the business date, so `posted` is `date <= business date` and the journal scan is gone |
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
