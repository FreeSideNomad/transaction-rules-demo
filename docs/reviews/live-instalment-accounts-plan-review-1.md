> **Reviewer:** independent agent (general-purpose), no shared context
> **Date:** 2026-12-15
> **Reviewed:** docs/superpowers/plans/2026-12-15-live-instalment-accounts.md and docs/superpowers/specs/2026-12-15-live-instalment-accounts-design.md at f784e17; sources given: the demo repo, transaction-rules 0.3.1 source, crates.io/docs.rs; told to ignore: docs/reviews/, other plans and specs
> **Status:** Critical and Major findings addressed in the plan and spec ("How the reviews shaped this"), 2026-12-15

```markdown
# Adversarial review: live instalment accounts plan

**Date:** 2026-12-15
**Reviewed:** docs/superpowers/plans/2026-12-15-live-instalment-accounts.md (primary) and docs/superpowers/specs/2026-12-15-live-instalment-accounts-design.md, worktree editor-followups-095f8a at f784e17 (clean)
**Sources checked against:** engine/src/{accounts,service,seed,journal}.rs; engine/src/presentation/{model,recipe,resolve,validate,tests}.rs; engine/src/repo/{mod,sqlite}.rs; engine/migrations/0001–0004; engine/src/tests/{mod,service,coverage}.rs and catalog/{mod,opening}.rs and opening_baseline.json; engine/fixtures/** (configs, presentations, seeds); api/openapi.json, api/openapi.yaml, scripts/generate-api.ts; src/main.tsx, src/account-api.ts, src/components/{configured-accounts,account-action-dialog}.tsx, src/components/studio/revision-comparison.tsx, src/lib/presentation-doc.ts; e2e/{fixtures,smoke,presentation,catalog,studio,action-dialog}.spec.ts; playwright.config.ts; package.json; node_modules/playwright/lib (grep handling); ~/.cargo/registry/.../transaction-rules-0.3.1/src/{live,forecast}.rs; `cargo test --help` (cargo 1.100.1).
**Method:**
- Pre-mortem (Klein, "Performing a Project Premortem", HBR Sept 2007; https://www.wikipedia.org/wiki/Premortem): I assumed the plan shipped and failed, then worked back to the causes.
- FMEA per mechanism (IEC 60812 style). The mechanisms were: the posted flag, live solve, live forecast, re-solve after a change, seed upgrade, presentation modes, and coverage attribution. For each I listed failure modes, then checked each against code.
- Executability dry run: for every cited file, line, symbol, command and script, I checked that it exists and behaves as the plan says.
- Requirements traceability and quality checks (ISO/IEC/IEEE 29148: consistency, verifiability): spec ↔ plan, and the spec against itself.

## Findings

### Critical

#### C1. "posted" is wrong for start-of-day instalments, which is 8 of the 9 types
- **Claim broken:** "`posted` is true when `date < businessDate`: the day end of that date has run, so the instalment is in the ledger and frozen." (spec §3 View). The plan implements it as `"posted": date < open_day` (Task 4 Step 6). Live solve uses `first_open = action_date`, so a slot on the business date can be fixed and re-solved (Task 4 Steps 4–5).
- **Failure scenario:**
  - The engine runs START-of-day scheduled work when a day opens. `advance_days` runs EndOfDay(d), then `start_day(d+1)` (`run_scheduled(..., Timing::StartOfDay)`). Instalments post in their own timing (forecast.rs: `if it == timing`).
  - Every bundled instalment type except the personal loan has `instalment.timing: "StartOfDay"`. So once a live account reaches business date D, the D instalment is already in the ledger, yet the view reports `posted: false`.
  - The tracker and balloon redemptions are MonthEnd, and 2026-12-31 is a slot (baseline balloon row `2026-12-31 8206.18`). Both seeds end at business date 2026-12-31. Their lists will show the already-posted 2026-12-31 payment as "Next payment", and the Re-solve dialog will offer it for fixing or re-solving. A re-solve would change the schedule amount of a posting that is already in the ledger.
  - The tracker seed has the same problem mid-year: it advances to 2026-07-31, a MonthEnd slot, then changes the margin `from 2026-07-31`. The re-solve from `max(from, businessDate)` includes the 07-31 slot that has already posted.
  - Task 10's re-pin "next instalment on 2027-01-xx" (catalog.spec) contradicts the plan's own definition for these two accounts.
  - This dependency on engine behaviour is not tagged [A1]–[A7].
- **Evidence:** ~/.cargo/registry/.../transaction-rules-0.3.1/src/live.rs:260-268 (`start_day`), 360-375 (`advance_days`); src/forecast.rs:121-127; fixtures: `instalment.timing` is StartOfDay for mortgage, calendar, tracker, IO, balloon, lease, DIF and student loan, and EndOfDay for personal loan; 06/08 `redemption` schedules are `MonthEnd`; opening_baseline.json balloon row `2026-12-31`.
- **Fix:** Derive `posted` from the journal: a slot is posted if an instalment posting with that value date exists. Alternatively use `date < open_day || (date == open_day && timing == StartOfDay)`. Use the same rule for `first_open` in `solve_slots` and for `kept`. Add an assumption tag for how 0.3.2 times open-day instalments. Add a Rust test that advances a balloon or tracker account onto a month-end slot. Re-check the catalog.spec dates for tracker and balloon.

### Major

#### M1. The Task 4 and Task 5 Rust tests read `["record"]` from results that have no `record`
- **Claim broken:** `let id = opened["record"]["id"]...` and `instalments(view)` reading `view["record"]["snapshot"]["instalments"]`, where `view` is the return of `apply_action` (plan Task 4 Step 1 `open_live_mortgage`; also Task 5 tests).
- **Failure scenario:** `Service::open_account` and `apply_action` return `resource(...)` = `{id,label,revision,snapshot}`, with no `record` key. Only `get_account` wraps in `record`. So `opened["record"]["id"].as_str().unwrap()` panics. Every test built on `open_live_mortgage` panics in `instalments()`, and `assert_eq!(unchanged["record"]["snapshot"], view["record"]["snapshot"])` compares against `Null`. These tests cannot pass even after a correct implementation.
- **Evidence:** service.rs:1317-1322 (`commit` → `resource`), 353-360, 1223-1232; existing usage at tests/service.rs:322-330 and catalog/opening.rs:39 (`account["id"]`).
- **Fix:** Use `opened["id"]`, `applied["snapshot"]`, `applied["revision"]` for open and apply results, and `["record"]` only for `get_account`.

#### M2. The `api/openapi.json` edits will be overwritten by the generation step
- **Claim broken:** "Modify: `api/openapi.json` …" then "Regenerate the types… Run the generation script" (Task 6 Steps 2–3; spec §5).
- **Failure scenario:** `bun run generate:api` (scripts/generate-api.ts) reads `api/openapi.yaml` and rewrites `api/openapi.json` from it. The new `posted`, `LiveView.instalments` and `LivePreview` vanish, so conformance fails again or the schema drifts from the YAML source.
- **Evidence:** scripts/generate-api.ts lines 4-6; package.json `"generate:api"`, `"lint:api": "redocly lint api/openapi.yaml"`.
- **Fix:** Edit `api/openapi.yaml`, then run `bun run generate:api`, which regenerates both openapi.json and schema.d.ts.

#### M3. The accounts list schema (`LiveSummary`) is not updated, and the list row's type is not `AccountView`
- **Claim broken:** Task 6 lists `Instalment, LiveView, LivePreview, AccountPreviewView, …` only. Task 7 Step 4 changes main.tsx to `summaryInstalment ? nextInstalment(account.snapshot) : undefined`, with `nextInstalment(snapshot: AccountView)`.
- **Failure scenario:**
  - The list resource snapshot is `AccountSummary` = `LiveSummary | ForecastView`. `LiveSummary` is closed (`additionalProperties: false`) and has no `instalments`. `summary_of` keeps `instalments` for live views, so the list response for the ten live seeds violates the schema.
  - `account.snapshot` (a `LiveSummary`, which lacks `postings`/`operations`) is not assignable to `AccountView`, so `tsc` fails.
  - Without `instalments` in the type, the list cannot show "Next payment".
- **Evidence:** openapi.json `LiveSummary`, `AccountSummary`, `AccountSummaryResource`; repo/mod.rs:185-193 (`summary_of` strips only state/postings/operations/projection); src/account-api.ts:33,40; main.tsx:113-118.
- **Fix:** Add optional `instalments` to `LiveSummary`. Type the helpers over a structural `{ mode; instalments?: Instalment[] }`, or over `AccountSummary | AccountView`.

#### M4. The opening-baseline "live vs forecast cross-check" compares against zeros and reads a field that cannot exist
- **Claim broken:**
  - "The positions at maturity must equal the forecast-mode figures in today's baseline: principal 0 and the same totals. That is the cross-check…" (spec §8).
  - The `projected()` code: `let view = fresh(file, vec![forecast(to)]); json!({ "positions": view["projection"]["positions"] })` (plan Task 8 Step 5).
- **Failure scenario:**
  1. The baseline positions for balloon, DIF, lease and IO are all `"0"` (principal, accrued, interest_capitalized, io_paid, fees_billed, …). They are the forecast account's opening positions, because a forecast preview is never written back (accounts.rs:763-770). A live projection to maturity will have non-zero interest_capitalized, io_paid and fees_billed, so the check fails for every type. Either "engine discrepancy" is reported wrongly, or someone re-pins and the cross-check becomes meaningless.
  2. `fresh()` returns `figures()`, which is `{positions, instalments}` from `get_account`. `commit` strips `projection`, so `view["projection"]` is always Null.
  3. `seeded_accounts_equal_the_baseline` compares the seeded accounts (now live at 2026-12-31, with non-zero positions and 2026 rows `posted:true`) against the same baseline entries that the `opened_*` tests compare against freshly opened accounts (business date = opened_on, nothing posted). One entry cannot satisfy both. The spec's "Only the baseline's `instalments` arrays gain `posted` flags" is false.
- **Evidence:** opening_baseline.json (all-zero positions); catalog/opening.rs:24-47, 63-70; service.rs:1319.
- **Fix:**
  - Read the projection from `preview_action`'s `snapshot.projection` without applying.
  - Make the cross-check compare the live projection at maturity with a forecast-mode `forecast` projection (preview) of the same form, not with the stored baseline.
  - Split the baseline: seeded figures at 2026-12-31, and fresh-open figures.

#### M5. The new presentation tests cannot pass, and several existing tests that break are not listed
- **Claim broken:** `a_solve_step_is_valid_in_a_live_only_recipe` and `summary_instalment_is_valid_on_a_live_only_instalment_type` use `codes(...)` and `assert!(found.is_empty())` (Task 3 Step 1). Step 4 says "Keep the savings case".
- **Failure scenario:**
  - `codes()` is `validate(&doc, names).unwrap_err()`. On a valid document it panics with "called `Result::unwrap_err()` on an `Ok` value", so both tests fail forever.
  - `summary_instalment_needs_a_label_and_the_forecast_mode` ends with `validate(summary_instalment on savings_names()).unwrap()`. Under the new "needs an instalment rule" rule, savings (no instalment) becomes invalid, so this panics. Step 4 does not mention it.
  - `action_kinds_follow_the_offered_modes` expects `/actions/3` (forecast) to be unavailable in live. After `Forecast → [Live, Forecast]` that is no longer true.
  - `engine_names_come_from_descriptor_and_configuration` asserts `m.modes == [Mode::Forecast]`.
- **Evidence:** presentation/tests.rs:111-117 (`codes`), 653-680, 479-500, 66-104.
- **Fix:** Use `validate(...).unwrap()` in the two new tests. Update the three named existing tests explicitly in Step 4.

#### M6. `ActionKind::Forecast` on live changes every default-action live type, but the e2e re-pin is missing
- **Claim broken:** Task 10 re-pins only the instalment and mortgage specs.
- **Failure scenario:** The `reserve` type in presentation.spec has no authored actions. Its header becomes `['Post transaction', 'Run day ends', 'Run forecast']`, so presentation.spec.ts:296 (`toHaveText(['Post transaction', 'Run day ends'])`) fails in all three browsers.
- **Conversely:** every bundled non-instalment presentation authors its actions without `forecast` (for example tiered-savings `['post','post','advance','property','override']`). So "Any account can run a forecast on a copy" (Task 12 PLAN.md text) is not reachable in the UI for any seeded live account. The forecast is only reachable through the API.
- **Evidence:** resolve.rs:375-404; e2e/presentation.spec.ts:296; fixtures/*.presentation.json action kinds.
- **Fix:** Add presentation.spec:296 to Task 10. Either add `forecast` actions to the live documents or drop the PLAN.md claim.

#### M7. A paid-off live loan still has a "next instalment" of USD 0.00
- **Claim broken:**
  - "When none remains (the loan is paid off) it shows the summary position." (spec §4)
  - "Deferred-interest financing (paid off) has no next instalment. Its row shows the summary position instead" (plan Task 10 Step 2)
  - The test `a paid-off live loan has no next instalment` (Task 7).
- **Failure scenario:** DIF's schedule keeps zero-amount slots to maturity: baseline rows from `2026-08-03` to `2027-01-04` are all `"0.00"`. At business date 2026-12-31, `2027-01-04` is unposted. `nextInstalment` (the first unposted row) returns it, so the list shows "Next payment USD 0.00". That also violates catalog.spec's `not.toContainText('USD 0.00')` guard. The unit test passes only because its fixture has no trailing zero rows.
- **Evidence:** opening_baseline.json DIF instalments; plan Task 7 Step 3 helper.
- **Fix:** Define "remaining" as unposted rows with a non-zero amount, or with principal > 0, and add a unit test with trailing zero rows.

#### M8. The backdated replay test cannot produce an adjustment on the fixed mortgage
- **Claim broken:** "Backdated replay with a re-solve is proven by a Rust test on a test copy of the fixed mortgage with `max_back_value_days: 31`" (spec §3, D4). Task 5 test: `"name": "rate"`, with the fallback "use any property its interest expression reads".
- **Failure scenario:**
  - mortgage.json properties are only `advance` and `payment`. Interest reads the `accountType.interest` rate table. `advance` is used only by the start-date `advance` schedule.
  - A property change dated 2026-04-16 therefore changes no posting in the 04-16..05-01 window. `assert!(postings.iter().any(|p| p["adjustment"] == true))` cannot pass.
  - D4's default rests on a test that cannot be written as specified.
- **Evidence:** fixtures/mortgage.json `properties`, `rates`, `scheduled_transactions` expressions.
- **Fix:** Use a copy of the tracker type (its `margin` property drives interest) with `max_back_value_days: 31`, or use a backdated rate override.

#### M9. `grepInvert` in the config makes `--grep @timing` select zero tests
- **Claim broken:** "When `--grep @timing` is passed on the command line, it overrides `grepInvert`." (Task 1 Step 2)
- **Failure scenario:** Playwright applies the config `grepInvert` per project in `createProjectSuite`, separately from the CLI `--grep`. A test titled `… @timing` matches grepInvert and is removed, so Task 1 Step 3 and Task 11 measure nothing ("No tests found").
- **Evidence:** node_modules/playwright/lib/runner/index.js:2766-2776 (project grepInvert filter), 6836-6841 (CLI grep applied separately); common/index.js:639.
- **Fix:** Gate the timing test another way: an env-var `test.skip(!process.env.TIMING)`, a separate project with `testMatch`, or run with `--grep-invert` overridden.

#### M10. Task ordering: Task 9 needs Task 8, and Task 7 needs Task 6
- **Claim broken:** "After Task 4, Tasks 6 (API), 7 (UI) and 9 (returning browsers) can run in parallel." (Task order)
- **Failure scenario:**
  - Task 9's test asserts that `fixed-mortgage` becomes `"live"` after the upgrade. `wanted` comes from the seed form, which is `"mode": "forecast"` until Task 8 Step 2 (Task 3 Step 6 added it). Before Task 8 nothing is replaced and the assertion fails.
  - Task 7 Step 3 uses `components['schemas']['Instalment']` with `posted`, and `LivePreview.projection`. Both exist only after Task 6 regenerates the types.
  - Task 8 and Task 9 both edit seed.rs and tests/service.rs.
- **Fix:** Order the tasks as 6 → 7, and 8 → 9. Or have Task 9's test use a scratch bundle that wants live.

#### M11. presentation.spec's opening tests flip to live, and the plan's guidance for them is wrong
- **Claim broken:** "`presentation.spec.ts:54-60`: The header of the live mortgage reads `Fixed-rate mortgage · USD · Business date 2026-12-31`" (Task 10 Step 2).
- **Failure scenario:**
  - Lines 37-75 open a *new* "Presented mortgage" on 2027-03-15 from the form. Because `opening.modes` now lists live first, the form defaults to live. Its business date would be 2027-03-15, not 2026-12-31.
  - The opening review asserts the schedule (`cell '2027-04-15'`, "Instalments … 300"). `OpeningSchedule` renders only for `snapshot.mode === 'forecast'` (configured-accounts.tsx:172), and Task 7 doesn't change that.
  - `panel('Instalment schedule')` is expected on the overview, but on live it moves to the Schedule section.
  - `selectOption('Live') → '0 of …'` becomes `1 of`.
  - The "unfixable mortgage" test (:228-258) also opens via the form and expects `panel('Instalment schedule')` after a reload. It is not listed.
- **Fix:** Decide whether these tests choose `Forecast` explicitly or are rewritten for live. Add a live opening-preview schedule to Task 7 if the spec wants it.

### Minor

#### m1. Several `cargo test` commands pass two filters
- **Claim broken:** commands such as `cargo test … seeding_twice_leaves_the_bundled_types_and_accounts reset_then_seeding_restores_the_seed_state` (Task 0 Step 5).
- **Failure scenario:** cargo accepts one `TESTNAME`. I confirmed `cargo test alpha beta` → "error: unexpected argument 'beta' found". The same applies to `presentation fixtures` (T3 S6), `conformance router` (T6 S4), `coverage every_instalment_seed_is_live_at_year_end` (T8 S4) and `returning_workspace contract` (T9 S2).
- **Fix:** Run them separately, or pass the extra names after `--`.

#### m2. Account counts are wrong
- **Claim broken:** "25 accounts. 15 are live" and "The account count goes from 25 to 26. Live accounts go from 15 to 25" (spec §6, §10); "Produces: 26 seed accounts, 25 of them live" (Task 8); "15 live accounts" (Task 1).
- **Failure scenario:** `BUNDLES` holds 24 seeds, 13 of them live; the spec's own list of live accounts names 13. After the change there are 25 accounts, 23 of them live.
- **Fix:** Correct the figures.

#### m3. accounts.rs line references are about 128 lines off
- **Claim broken:** `:173-186`, `:392-547`, `:643-707`, `:715-756`, `:235` (Task 4 Files, Task 3).
- **Failure scenario:** The actual ranges are 299-314 (StoredMode), 521-675 (live apply), 771-835 (forecast Solve), 843-884 (view) and 363 (describe). The configured-accounts nav cited as `:120-125` is at ~256-260.
- **Fix:** Update the line numbers.

#### m4. opening.rs has no update variable
- **Claim broken:** "Regenerate the baseline with its update variable (`grep -n "UPDATE_" engine/src/tests/catalog/opening.rs`)" (Task 4 Step 7).
- **Failure scenario:** The grep returns nothing; opening.rs has no update mode.
- **Fix:** Say the baseline is hand-edited, or add an `UPDATE_OPENING` path.

#### m5. The forecast-arm call to the new helper won't compile as worded
- **Claim broken:** "The forecast arm becomes a call with `first_open = account.start_date()`" (Task 4 Step 4).
- **Failure scenario:** `solve_slots(runtime, &mut account, account.start_date(), …)` is E0502 (immutable borrow while an explicit `&mut` is live).
- **Fix:** Bind `let start = account.start_date();` first.

#### m6. The new helper changes forecast-account error messages
- **Claim broken:** "The `first_open` check never fires for forecast accounts" (Task 4 Step 4).
- **Failure scenario:** A forecast solve with `from` before the start, or a fixed date before the start, now gets "Past instalments cannot change…" or "…is already posted" instead of the engine error. That wording is misleading on a forecast account.

#### m7. `fixed_instalments` counting differs between spec and plan
- **Claim broken:** "`fixed_instalments` (first/last N) count from the first unposted slot." (spec §3)
- **Failure scenario:** The plan code counts from `from` (`filter(|date| *date >= from)`). The two differ when `from` > business date.

#### m8. Upgrade atomicity is quietly downgraded
- **Claim broken:** "deleted … and re-seeded, in one transaction per account" (spec §9).
- **Failure scenario:** `Store` offers no transaction spanning `delete_account` + `store_preview` + `commit_preview` (each `self.with` call is its own unit). The plan's "if Store allows it" falls back without saying so.
- **Also:**
  - Re-seeded accounts get a new `created_seq`, so they move to the end of the Accounts list.
  - Opening previews keep `applied_account_id` pointing at the deleted id; harmless, but undocumented.
- **Fix:** State this in the spec.

#### m9. The new e2e spec skips the WebKit reset
- **Claim broken:** e2e/live-instalments.spec.ts (Task 10 Step 1).
- **Failure scenario:** The spec has no `test.beforeEach(({ page }) => resetWorkspace(page))`. WebKit's persistent context shares one OPFS store per origin (fixtures.ts:3-14), so the spec sees the previous test's workspace.
- **Fix:** Add the `beforeEach` reset.

#### m10. Two locators become ambiguous
- **Failure scenario:** `getByRole('link', { name: 'Open Fixed Mortgage' })` without `exact` at smoke.spec.ts:93 and presentation.spec.ts:214 also matches "Open Fixed Mortgage · forecast", which is a strict-mode violation.
- **Fix:** Add `exact: true`.

#### m11. Header button order contradicts between Task 3 and Task 10
- **Claim broken:** Task 3 appends `advance` "right after the `forecast` action". Task 10 expects `['Run day ends', 'Run forecast', 'Re-solve instalments']` "in the authored order from Task 3".
- **Failure scenario:** The authored order gives `['Run forecast', 'Run day ends', 'Re-solve instalments']`.

#### m12. Task 3 Step 4 contradicts itself on the default action order
- **Failure scenario:** It says to add `advance` "after `forecast`" and also "in the default order post, advance, forecast…". resolve.rs:375-383 puts advance before forecast.

#### m13. The spec contradicts itself on the tracker scenario
- **Failure scenario:** §6 calls it "a prospective change", while §8 lists "the tracker re-solve after the backdated margin change".

#### m14. Task 11's one-call advance reaches beyond seeding
- **Claim broken:** spec §10 frames the speed-up as "fix the seeding path".
- **Failure scenario:** Task 11 changes the live `Advance` arm for every user advance. All postings of one advance then share one `actionDate`, and History loses its per-day operations. The posting-equality check "excluding operation ids" does not cover `actionDate`.

#### m15. The summary_instalment rule is tightened for non-instalment types
- **Failure scenario:**
  - Republishing a non-instalment revision whose document has `summary_instalment` (valid today when forecast is offered) now fails validation.
  - studio/presentation-summary.tsx:61 still says "forecast list shows first instalment", which Task 7 doesn't update.

#### m16. Live and forecast first payments are never checked for the fixed and calendar mortgages
- **Claim broken:** "a live solve from the opening date must equal the forecast solve" (spec §8).
- **Failure scenario:** SEEDED_INSTALMENTS has no fixed-mortgage or calendar-mortgage rows. Task 4's test only asserts `amount != "0"`, and its comment cites a SEEDED_INSTALMENTS row that does not exist.

#### m17. Build script names are wrong
- **Failure scenario:** The plan names `bun run build:e2e` (Task 1) and `build:wasm` (Task 2). package.json has `build`, `build:engine` and `generate:api`.

## Claims checked and found correct

- The spec's "What exists today" bullets for `describe` modes, `StoredMode` shapes, the live fallback error "This action requires a forecast account.", and instalments in the forecast view only: accounts.rs:299-314, 363, 672, 843-884.
- `ActionKind::modes`, the recipe's Solve-only-in-forecast and Advance-only-in-live, and the validate checks: model.rs:49-60, recipe.rs:146-170, validate.rs:449-456 and 728-734.
- The 0.3.1 refusal "live accounts do not support instalments": registry live.rs:332-335.
- `descriptor_of` re-derives the descriptor on read; `refresh_presentations` and `top_up` behave as described: service.rs:68-70, 577-648.
- `comparison_outcomes` returns payments only for forecast: service.rs:469-480.
- The default opening mode is the first offered mode, so adding `"mode":"forecast"` to the seed forms keeps seeding unchanged in Task 3: recipe.rs expand (`form.mode.unwrap_or(default_mode)`).
- The `workspace(name,value)` table and the ON DELETE CASCADE from postings, operations and previews to accounts, with `PRAGMA foreign_keys = ON`. The plan's delete SQL and column names are valid: migrations/0001_init.sql; sqlite.rs:28.
- Adding `#[serde(default, skip_serializing_if)]` `fixed_dates`/`adjusted_on` to `StoredMode::Live` keeps old live states loadable and unchanged on re-serialization. I checked the struct shapes; I did not run it.
- Every bundled instalment type has `max_back_value_days` 0 or absent: fixture JSON.
- `mortgage_names()` derives modes from `describe`, not a hard-coded list: presentation/tests.rs:66-77.
- The nine instalment presentation documents all author `opening.modes: ["forecast"]` with authored actions; adding `advance` is needed: fixture JSON.
- The footer at main.tsx:231, README:3, Cargo.toml:11 and `posting-table.tsx:117` `Instalment` type are as cited.

## Open questions

- Seeding time in WebKit and Firefox has a hard ceiling. `resetWorkspace` waits for the savings link with the 15 s expect timeout (fixtures.ts:36-41; playwright.config `expect.timeout: 15_000`). The budget is measured in Chromium only. If about 3,500 extra wasm day ends push first-load seeding past 15 s in WebKit or Firefox, every test fails. I did not measure this.
- How the A3 fallback "rolls a cloned `LiveAccount`" when `LiveAccount: Clone` is unverified. I did not check the 0.3.1 derive.
- Two tabs running the upgrade at once: one tab's `seed_one` would hit `INSERT … ON CONFLICT DO NOTHING` → `RepoError::Conflict` and fail `ensure_seeded`. Whether the OPFS worker allows two concurrent stores is unverified.
- Importing an older export (no `seed_generation`) silently replaces imported untouched forecast seeds on the next load. Is that intended?
- Revision comparisons for instalment types become live, with "Run through". `first_payment` then means "first unposted payment after `through`", a semantic change for the Studio comparison table that neither document mentions.
```
