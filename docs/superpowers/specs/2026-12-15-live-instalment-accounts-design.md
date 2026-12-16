# Live instalment accounts: design

Date: 2026-12-15. Status: drafted by a side session from the coordinating session's brief. The open decisions at the end are the user's.

## Goal

Every demo account opens as a live account, on `transaction-rules` 0.3.2. That includes the nine Account Types with an instalment rule. A live instalment account:

- posts its instalments as day ends pass, like any other scheduled transaction;
- keeps its past instalments frozen, because they are posted history;
- lets the user re-solve, fix and unfix its future instalments;
- re-solves its future instalments after a dated property, date or override change, and replays postings when that change is backdated;
- forecasts from today's positions on an isolated copy: the forecast compares today with the projected date and never changes the account.

The overview of a live instalment account leads with its **next** instalment.

This supersedes the 2026-12-15 decision in the [seed rule coverage design](2026-12-15-seed-rule-coverage-design.md) to keep the nine instalment types forecast-only. That decision rested on a 0.3.1 refusal ("live accounts do not support instalments", `transaction-rules` `src/live.rs`), which the user has since called an engine bug. The fix ships as 0.3.2.

## What exists today (0.3.1)

**Engine adapter** (`engine/src/accounts.rs`):
- `describe` returns `"modes": ["forecast"]` for a type with an instalment and `["live", "forecast"]` otherwise.
- `StoredMode::Live` holds an `AccountState` snapshot and a `Journal`. `StoredMode::Forecast` holds a `ForecastAccount` plus `fixed_dates` and `adjusted_on`.
- `apply` lets a live account `post`, `advance`, `property`, `date` and `override`. A `forecast` or `solve` on a live account fails with "This action requires a forecast account."
- `view` returns `instalments` only for forecast accounts.

**Presentation** (`engine/src/presentation/`):
- `ActionKind::modes` makes `forecast` forecast-only, and `solve` forecast-only when the type has instalments.
- `recipe.rs` runs a `solve` opening step only in forecast mode and an `advance` step only in live mode.
- `validate.rs` reports `action_unavailable` for a `solve` step when the recipe doesn't offer forecast, and `mode_unavailable` for `overview.summary_instalment` without forecast.
- The nine instalment presentation documents set `opening.modes: ["forecast"]`.

**Frontend:**
- `src/lib/presentation-doc.ts` `draftNames` mirrors `describe`: `modes: instalment ? ['forecast'] : ['live', 'forecast']`.
- `account-action-dialog.tsx` offers instalment fixing only when `snapshot.mode === 'forecast'`.
- `configured-accounts.tsx` and `main.tsx` show the first instalment only for forecast accounts. The account page labels its first section "History" for live and "Forecast" for forecast.

**Seeds** (`engine/src/seed.rs` `BUNDLES`):
- 24 accounts. 13 are live: tiered savings, credit card and twin, checking, CD, goal saver, overdraft, revolving credit facility, invoice factoring, escrow, treasury bond, brokerage and sweep.
- 11 are forecast. Ten are instalment accounts: the fixed, calendar, tracker, interest-only and balloon mortgages, the personal loan, the equipment lease, deferred-interest financing and its carried twin, and the student loan. The eleventh is Tiered savings · forecast.
- So "the nine instalment products" are **ten** seed accounts: deferred-interest financing has a carried sibling.

**Persistence:**
- The descriptor is re-derived from the configuration on every read (`service.rs` `descriptor_of`), so it never goes stale in storage.
- `ensure_seeded` refreshes each bundled revision's presentation document when its configuration matches the bundle (`refresh_presentations`). It also tops up bundles that are wholly absent.
- An account that already exists is never replaced.

## Approaches considered

1. **Convert the instalment seeds in place to live, same ids (chosen).** The ten accounts keep their ids, labels and revisions. Each opens in live mode in early 2026, solves through its recipe and advances to 2026-12-31. The Accounts list keeps its shape, the coverage test reads stored postings, and the demo shows what the user asked for.
2. **Add a live twin per instalment type and keep the forecast seeds.** This applies the earlier rule of "a live sample per type, plus a forecast one where the type supports forecasting". It would add ten accounts and about ten more years of day ends at first load, and duplicate every loan in the list. It contradicts "open all accounts as live", so it is rejected as the default. It is still open decision D1.
3. **Leave the forecast seeds and let users open live accounts themselves.** This doesn't meet the brief.

## Design

### 1. Engine dependency

`engine/Cargo.toml` pins `transaction-rules = "=0.3.2"`. Nothing in the adapter may call an engine API that the published 0.3.2 does not document.

0.3.2 is not on crates.io as of this spec (the latest is 0.3.1), and its public API is not yet known. Every adapter change below that needs the new engine API is tagged **[A1]**…**[A7]**; the assumptions are listed in the last section. The plan's first task reconciles them with the published CHANGELOG and docs.rs and edits the later tasks to match.

### 2. Modes and the recipe

- `describe` returns `["live", "forecast"]` for every type. `capabilities.instalments` still reports whether the type has an instalment rule.
- `draftNames` in `presentation-doc.ts` does the same: `modes: ['live', 'forecast']`.
- `ActionKind::modes`:
  - `forecast` → live and forecast;
  - `solve` with instalments → live and forecast;
  - `solve` without instalments → none (unchanged).
- `recipe.rs` runs a `solve` step in both modes, in recipe order. In live mode it runs after the opening transaction and before any `advance` step. `set_field_modes` counts solve-step fields as active in both modes.
- `validate.rs`:
  - a `solve` step needs only `names.instalments`;
  - `overview.summary_instalment` needs only an instalment rule, so it is valid in either mode. Its message and the `PresentationSummaryInstalment` description change to match.
- The nine instalment presentation documents change `opening.modes` from `["forecast"]` to `["live", "forecast"]`. Live is listed first, so the opening form defaults to live.
- Their authored `actions` (`forecast`, `solve`, `override`, plus `margin`, `io_end` or `repayment_start` where present) now also show on live accounts. Each document adds one `advance` action ("Run day ends"), because authored actions replace the default set.
- None of the nine configurations has an external transaction type, since every type is generated by a rule. So no `post` action is added: customer payments are the engine's instalments.

### 3. Live account behaviour (adapter)

`StoredMode::Live` gains `#[serde(default)] fixed_dates: BTreeSet<Date>` and `#[serde(default)] adjusted_on: Option<Date>`, as forecast already has. Stored live accounts without them still load.

**Opening [A1].** `open` in live mode accepts a type with an instalment. The recipe's opening transaction posts as today. The recipe's solve step then runs as a live `solve` from the opening date.

**View.** A live view of a type with an instalment adds `instalments`, one row per slot [A2]: `{date, amount, fixed, adjusted, posted}`.
- A slot is **posted** when the journal holds a system-generated instalment posting with that value date, or when the slot is before the business date.
- Comparing with the business date alone is not enough. Every bundled instalment type except the personal loan posts at `StartOfDay`, so the instalment due on the business date is already in the ledger once the day has opened [A8]. The tracker and balloon mortgages have a month-end slot on 2026-12-31, exactly where their seeds stop.
- The first date a live schedule may change from (`earliest`) is the later of the business date and the day after the last posted slot.
- Forecast rows carry `posted: false`.
- If the engine lists only future slots, the adapter rebuilds the past rows from the journal's instalment postings, so the schedule shows the whole term.

**`solve` on a live account [A2].**
- `from` must be on or after `earliest`. Otherwise the action fails with "Past instalments cannot change. Solve from {earliest} or later."
- Every fixed date must be on or after `earliest`. Otherwise it fails with "The instalment on {date} is already posted."
- `fixed_instalments` (first/last N) count from `from`, as on forecast accounts; `from` is never before `earliest`.
- Forecast accounts skip these checks and keep the engine's own errors.
- Otherwise the forecast branch's logic applies: unfix, fix, `calculate_payment_from` on the live account, and record `adjusted_on`.
- The live journal records a `solve` operation on the business date, so History shows when the schedule changed.

**`forecast` on a live account [A3].**
- The engine projects a copy of the live account from its open day to `to`. The stored state is not written back.
- The preview's projection is `{through, positions, postings}`, like a forecast account's. The preview snapshot is the untouched live view, so its positions are today's.
- The UI shows the two side by side: "Today" is the baseline and "On {through}" is the scenario.
- As today for forecast accounts, the dialog never applies a forecast preview. Applying one through the API writes back the unchanged state, so the account changes in nothing but its revision number.

**`property`, `date` and `override` on a live instalment account [A4].**
- They go through `apply_changes` with the journal history, as today, so a backdated change replays within `max_back_value_days` and adds adjustment postings. Every bundled instalment type has a `max_back_value_days` of 0 (or none), so on the demo types these changes are prospective. Backdated replay with a re-solve is proven by a Rust test on a test copy of the tracker mortgage with `max_back_value_days: 31`. Its `margin` property drives daily interest, so a backdated change moves accruals; the fixed mortgage's properties (`advance`, `payment`) drive no mid-term posting.
- When the engine reports that the schedule must be re-solved (`Applied.solved`), the adapter re-solves from `max(from, earliest)` with `adjust_final: true`. It keeps the account's fixed future dates, drops fixed dates that are now posted, and returns a `SolveProjection` as forecast accounts do.

**`advance` [A5].** Unchanged. The roll posts the due instalment and any triggered children. The children carry `parent` set to the instalment posting; the instalment itself has no parent.

**Comparison.** `comparison_outcomes` compares the payments of two live instalment accounts as it does for forecast accounts, using unposted instalments only.

### 4. UI

**Accounts list (`main.tsx`).** A live instalment account shows its next unposted, **non-zero** instalment under the `summary_instalment` label. A paid-off loan, such as deferred-interest financing, keeps 0.00 slots to maturity; with no non-zero slot left, the row shows the summary position. Forecast accounts keep their first non-zero instalment.

**Account page (`configured-accounts.tsx`).**
- The header metrics lead with the next instalment for live and the first instalment for forecast, by the same rule as the list.
- The opening review shows the solved schedule in live mode too, not only in forecast.
- A live account with instalments gets a third section, **Schedule** (`#/accounts/detail/{id}/schedule`), between History and Terms. It holds the instalment table with a Status column:
  - **Posted** for past rows, muted and not selectable;
  - **Fixed**, **Adjusted** or **Calculated** for future rows, as forecast shows them today.
- History stays the posting ledger. Forecast accounts keep their "Forecast" section with the schedule, unchanged.
- The "Override applied" panel shows the before/after schedule for live instalment accounts too.

**Action dialog (`account-action-dialog.tsx`).**
- `solve` on a live account:
  - the `from` input defaults to the business date and has `min` set to it;
  - "Fix an instalment" lists only unposted slots, and a fixed row's date select offers only unposted slots;
  - the preview shows the before/after schedule (`OverrideSchedule`), as forecast does;
  - the summary line says "Posted instalments stay as they are."
- `forecast` on a live account:
  - the summary reads "Projects from business date {businessDate} through {to}. The account is not changed.";
  - the preview shows today's and the projected positions side by side, then the projected postings;
  - the footer offers only Close once the result shows, as today.
- `property`, `date` and `override` on a live instalment account show the posting replay (as live does today) and, when a re-solve happened, the before/after schedule.

**Product Studio.**
- `revision-comparison.tsx` already reads `display.opening.modes`. It now runs live comparisons for instalment types too; the plan checks it, with no new feature.
- `recipe-editor.tsx` keeps its mode checkboxes. Both modes are now offered for every type.

### 5. API (`api/openapi.json`)

- The source is `api/openapi.yaml`. `bun run generate:api` regenerates `api/openapi.json` and `src/api/schema.d.ts` from it.
- `Instalment` gains a required `posted` boolean, described as "Due before the business date and already in the ledger; it cannot be fixed or re-solved. Always false on a forecast account."
- `LiveView` gains an optional `instalments` array: "Present when the Account Type has an instalment rule." `LiveSummary`, the account list's live row, gains the same optional array, so the list can show the next payment.
- A new `LivePreview` repeats `LiveView` (the schemas are closed) and adds an optional `projection`. That projection is a `ForecastProjection` for `forecast` and a `SolveProjection` for `solve`, or for a change that re-solved. `AccountPreviewView` maps `live` to `LivePreview`, and its description "Only forecast previews carry a projection." becomes "A forecast or solve preview carries a projection."
- `AdvanceAction`'s description changes. `advance` rolls a live account. `forecast` projects either mode; on a live account it projects a copy from the business date and changes nothing.
- The `solve` action description: "On a live account, `from` and every fixed date must be on or after the business date."
- `PresentationSummaryInstalment`'s description: live accounts show the next unposted instalment and forecast accounts the first.
  - The rule stays valid wherever it is valid today (forecast offered), so no published revision stops validating.
  - It also becomes valid on a live-only type with an instalment rule.
- `opening_posting` keeps "Live accounts only.", which is still true.
- `src/api/schema.d.ts` is regenerated, and the conformance tests check the router against the new schemas.

### 6. Seeds

**Ten seeds become live, keeping their ids, labels and revisions.** Each one:
- opens through its recipe in live mode, on its current 2026 opening date;
- solves through the recipe step;
- runs its servicing actions on the business date they belong to;
- ends with `{"kind": "advance", "to": "2026-12-31"}`.

Live actions run on the business date, so a change that a forecast seed applied "from" a date is placed by advancing to that date first:

| Seed | Live scenario |
|---|---|
| fixed-mortgage | Open 2026-01-15, advance to year end. |
| calendar-mortgage | Open 2026-01-15, advance to year end. |
| tracker-mortgage | Open 2026-01-30, advance to 2026-07-31, set the margin from 2026-07-31, advance to year end. This is a prospective change. The 2026-07-31 slot has already posted at start of day, so the re-solve starts at 2026-08-01. |
| interest-only-mortgage | Open 2026-01-15 with `io_months` 6, advance to year end. `io_payout` runs February to July, then `cap` and `redemption`. |
| balloon-mortgage | Open 2026-01-30, advance to year end. |
| personal-loan | Open 2026-01-15, advance to 2026-04-01, add the payment-holiday override from 2026-04-15 to 2026-06-15 (the instalments re-solve), advance to year end. |
| equipment-lease | Open 2026-01-02, advance to year end. |
| deferred-interest-financing | Open 2026-01-02, advance to year end. Paid off by 2026-07-06, so `waive_def` fires. |
| deferred-interest-financing-carried | Open 2026-01-02 with 3 promotional instalments, advance to year end. `cap_def` then `post_promo_cap`. |
| student-loan | Open 2026-01-02, advance to 2026-03-01, move `repayment_start` to 2026-07-01 from 2026-03-01 and re-solve, advance to year end. |

The implementer may adjust amounts and dates when a product's expressions need it; the coverage test is the arbiter. Every change is recorded in this spec's "Re-pinned figures" section.

**Forecast seeds kept:** `tiered-savings-forecast`, the deliberate forecast twin, stays. With D1 at its default, `fixed-mortgage-forecast` ("Fixed Mortgage · forecast") is added on `fixed-mortgage-v1` with the old forecast form. It keeps one forecast-mode instalment account in the demo, for the forecast screens and their e2e checks: fixing and unfixing, scenarios, and the "Forecast" section.

The account count goes from 24 to 25. Live accounts go from 13 to 23.

### 7. Rule coverage

`engine/src/tests/coverage.rs` keeps its rules and attribution. What changes:
- The ten converted accounts are measured from stored live postings, so their instalment children are matched by `parent` [A5].
- The forecast branch of `ledger` now serves only `tiered-savings-forecast` and, by D1, `fixed-mortgage-forecast`.
- An instalment type's rules that fire only on the opening date (`advance`, `disburse`, `fund`) now post in the live ledger on that date, inside 2026.
- `docs/seed-coverage.md` is regenerated, so its mode column says `live` for the ten accounts.

If a forecast twin is added for an instalment type (D1), its rules are covered by its live sibling, using `SIBLING_COVERED` (with the reason "n/a: fired by the live sibling"). A forecast twin is not required to fire every rule.

### 8. Pinned figures

- `SEEDED_INSTALMENTS` (`engine/src/tests/catalog/mod.rs`): every pinned slot's date and amount must be unchanged. The live view lists the whole term, and a live solve from the opening date must equal the forecast solve. A difference is an engine discrepancy and must be reported, not re-pinned.
  - Exceptions, where the scenario itself changed the schedule: the tracker re-solve after its margin change, the personal loan after its holiday, and the student loan after the repayment-start move. A changed row is re-pinned with a reason only when it falls after that change.
  - New rows pin the fixed and calendar mortgages' first instalment, read from forecast-mode openings of the same forms. They prove that a live solve equals a forecast solve.
  - The test is renamed `every_instalment_bundle_seeds_its_catalog_instalments` and reads `snapshot.instalments` in either mode.
- `SEEDED`: the ten live accounts hold real 2026-12-31 positions, for example the outstanding principal, instead of forecast opening values. Each row is re-pinned with "live since 0.3.2, business date 2026-12-31".
- `opening_baseline.json` today holds forecast **opening** positions, all zero because a forecast run is never written back, so it cannot serve as a maturity cross-check. It is split:
  - `opening_baseline.json` keeps fresh-open figures (live opening, nothing posted);
  - a new `seeded_baseline.json` holds the seeded accounts at 2026-12-31.
- **The live-vs-forecast cross-check is its own test.** For the interest-only and balloon mortgages, the lease and deferred-interest financing, it opens each form live and in forecast mode, previews a forecast to maturity on each without applying, and requires equal projected positions.
- The PRODUCTS.md replays (`p*.rs`) must not change.

### 9. Returning browsers

A browser seeded before this release holds the ten instalment accounts as forecast accounts, with their seed ids, at revision 1 unless the user changed them. Stored forecast accounts stay valid: forecast mode is still supported, and their revisions now also offer live.

- **Default (D2): replace untouched seed accounts.**
  - A new workspace key, `seed_generation` (absent means 1), is set to 2 by this release.
  - On load, when the stored generation is below 2, `ensure_seeded` checks every bundled seed whose stored account is still untouched: it exists, is at account revision 1, and its mode differs from the bundled seed's. Each such account is deleted with its postings, operations and previews, and re-seeded, in one transaction per account.
  - Accounts the user changed (revision > 1) and accounts the user opened stay as they are.
  - The generation is written last, so an interrupted upgrade starts over. The store offers no transaction spanning a delete and a re-seed, so they are separate writes. An upgrade interrupted between them re-seeds the missing account on the next load.
  - A re-seeded account moves to the end of the Accounts list (new `created_seq`).
  - An imported export from before this release is upgraded the same way on the next load.
- "Reset to demo data" still replaces everything.
- **Engine state compatibility [A6].** 0.3.2 must load `AccountState` and `ForecastAccount` serialized by 0.3.1. If its CHANGELOG says it can't, the upgrade path becomes a forced reset: the generation bump wipes the workspace, and the Workspace page explains why. The plan's reconciliation task decides which.

### 10. Startup cost

First load seeds 25 live accounts instead of 15. Each of the ten new ones runs 335 to 364 day ends, about 3,500 more in total.

- Measure before and after in Chromium: from the first navigation on a fresh profile until the Accounts list shows all accounts. Take the median of 3 runs on the same machine.
- Measure native `ensure_seeded` with `--release` too.
- **Budget:** at most 3 s more than before, as the coverage design set, in each of Chromium, WebKit and Firefox. First load must also stay under 12 s in every browser: the e2e `resetWorkspace` waits 15 s for the seeded workspace.
- The measurement runs in all three browsers, because WebKit and Firefox run the WASM day ends more slowly.
- If seeding goes over the budget, fix the seeding path, not the histories. A seed `advance` can roll many days in one engine call (`runtime.advance` plus `take_postings` [A7]) instead of one `pending`/`roll`/`journal.record` per day. Only seeding takes this path; a user's advance keeps one operation per day. The seed accounts' History then shows one `day_end` operation per seed advance.

Before (0.3.1, 13 live accounts): Chromium / WebKit / Firefox medians 1363 / 966 / 967 ms (3 runs each, Apple M5), native release 272 ms. Run it with `SEED_TIMING=1 bunx playwright test -c playwright.local.config.ts e2e/seed-timing.spec.ts --project=<browser>` (the file comes before `--project`).

## Engine API (reconciled with 0.4.0)

0.3.2 was yanked; the plan targets `transaction-rules` 0.4.0 (with `business-calendar` 0.2), reconciled by its Task 0 on 2026-12-15. Where this spec says 0.3.2 elsewhere, read 0.4.0. The evidence (crate file and line, the A6 experiment) is in `.superpowers/sdd/task-0-report.md`.

- **[A1] True.** `open_live` accepts a type with an `instalment` rule. It stores the slots `open` would derive, at zero until solved; a start-of-day slot on the start date posts as part of opening.
- **[A2] True, generic and stricter than assumed.** `calculate_payment`, `calculate_payment_from`, `apply_calculated_instalment`, `fix_instalment`, `unfix_instalment`, `instalments` and `payment_cutoff` take any `A: ChangeableAccount` (`LiveAccount` or `ForecastAccount`). On a live account they refuse slots **on or before** the open day (`Error::InvalidParams`), including an end-of-day slot due on the open day that has not posted yet, and a solve starts the day after the open day from the live positions. `instalments` returns every slot, posted and to come. So §3 changes:
  - a slot is **posted** (history) when its date is on or before the business date; the view needs no journal scan and no rebuild of past rows;
  - a live `solve` accepts `from` on or after the business date and solves from the later of `from` and the next day. `from` before the business date fails with "Past instalments cannot change. Solve from {business date} or later." A fixed date on or before the business date fails with "The instalment on {date} is already posted." The adapter checks both before calling the engine.
- **[A3] True, as `projection`.** `projection(&LiveAccount) -> Result<ForecastAccount, Error>` continues the live account from its open day's positions, with no postings; then `forecast(&mut copy, to)`. The live account is unchanged.
- **[A4] True.** `apply_changes` on a live instalment account re-derives the slots after the open day and re-solves them from the later of the change's date and the next day (without adjusting the last payment), reporting `Applied::solved`. A back-dated batch reposts past instalments at their stored amounts. The adapter then re-solves once more with `adjust_final: true`, as its forecast branch does.
- **[A5] True.** A rolled instalment posts with no `parent`; its triggered children carry the instalment's sequence.
- **[A6] False.** 0.4.0 renames the business-day adjustments in product and saved-account JSON, and its calendar hash no longer covers per-schedule calendar names. A workspace seeded by 0.3.1, loaded under 0.4.0: as stored, no account opens and no configuration describes; after renaming the adjustments, the 3 seed accounts without calendars open and the 21 with calendars fail with `AccountMismatch`. §9 is replaced by the plan's Task 9: a one-time upgrade renames, replaces untouched seeds, and lists the visitor's accounts it cannot open, with Remove and Reset to demo data.
- **[A7] True by construction.** `advance` and `pending`/`roll` run the same engine day loop. The plan still checks posting equality before using it for seeding.
- **[A8] True.** A `StartOfDay` instalment due on day D posts when the live account opens day D.

## Open decisions for the user

D1–D4 below were settled by default in the plan. D5 is new from the review.

- **D5. A forecast action on the bundled live non-instalment types.** Engine-side, every live account can now forecast. But the savings, card and deposit presentation documents author their actions without `forecast`, so the button appears only on instalment types and on types with default actions. These are the options:
  - (a) leave those documents alone (**default**);
  - (b) add a "Run forecast" action to them.


- **D1. Forecast seeds for instalment types.** These are the options:
  - (a) none;
  - (b) one, `fixed-mortgage-forecast`, so the forecast screens stay demoed and tested (**default**);
  - (c) a forecast twin for every instalment type, per the earlier "a live sample per type, plus a forecast one" rule. That adds ten accounts.
- **D2. Returning browsers.** These are the options:
  - (a) replace untouched seed accounts automatically (**default**);
  - (b) leave them as forecast accounts until the user resets.

  On 0.4.0 (A6 false), (a) is extended: the upgrade also replaces untouched seeds that 0.4.0 cannot open, and lists the visitor's changed or opened accounts it cannot open, with Remove and Reset to demo data. Option (b) is no longer viable as worded: 21 of the 24 seed accounts cannot be left as they are, because they no longer open.
- **D3. Where the live schedule lives.** These are the options:
  - (a) a separate Schedule section (**default**);
  - (b) under History, below the ledger.
- **D4. Backdated changes on instalment types.** Every bundled instalment type has a `max_back_value_days` of 0, so no demo loan can show "a backdated property change replays and the future instalments re-solve". These are the options:
  - (a) leave the configurations alone and prove the behaviour in a Rust test only (**default**);
  - (b) give the tracker mortgage a 31-day back-value window and make its seeded margin change backdated. That is a configuration change, so it needs a new tracker revision or an edit to the bundled `06-tracker-mortgage.json`.

## Done

- Engine pinned to `=0.3.2`. Every assumption is reconciled, and the reconciliation is recorded in the plan.
- All ten instalment seeds are live at business date 2026-12-31, and the coverage test passes with them unignored.
- All Rust tests, `bun test src` and `bunx tsc --noEmit` pass. Playwright passes in Chromium, WebKit and Firefox.
- The seeding time is measured before and after and is within budget.
- `PLAN.md`, `INFORMATION-ARCHITECTURE.md`, `README.md` and the footer's "Engine 0.3.1" all say 0.3.2 and describe live instalment accounts.
- On `main`, the Pages and browsers workflows are green. On the deployed site, a returning profile shows the mortgages as live with their next payment.

## Re-pinned figures

Filled in during implementation, one line per changed pin with its reason.

### Live instalment seeds (Task 8)

`SEEDED` rows are now 2026-12-31 positions of live accounts (each was 0, a forecast opening value). `SEEDED_INSTALMENTS` rows are all unchanged; every solved schedule equals its forecast solve.

- `balloon-mortgage` principal 0 → 432211.55: eleven payments of 8206.18 posted.
- `interest-only-mortgage` principal 0 → 289642.21: six interest-only months, then five repayments of 3311.79.
- `tracker-mortgage` principal 0 → 395099.30: the margin change to 0.01 on 2026-07-31 re-solves 2211.95 to 2463.01 from 2026-08-28.
- `personal-loan` principal 0 → 1125.89: repayments suppressed 2026-04-15 to 2026-06-15, re-solved to 1134.56 (final 1134.49 on 2027-01-15).
- `equipment-lease` lease_receivable 0 → 36123.96: eleven rentals of 1027.06 posted.
- `deferred-interest-financing` interest_charged 0 → 0 (unchanged figure, now a live value): paid off within the promotion, 76.08 waived.
- `student-loan` principal 0 → 18041.37: repayment start moved to 2026-07-01, five payments of 590.06 posted.
- `SEEDED_INSTALMENTS` gains `fixed-mortgage` 2026-02-15 at 2761.79 and `calendar-mortgage` 2026-02-17 at 2761.97, equal to forecast openings of the same forms (`live_mortgages_post_the_forecast_first_instalment`).
- `opening_baseline.json` now holds the four instalment forms opened live with no actions: the same schedules as before, with opening positions (balloon principal 500000, interest-only 300000, lease receivable 45000, deferred-interest principal 1200) instead of zeros. Its three non-instalment entries moved, unchanged, to `seeded_baseline.json`, which also holds the four instalment accounts at 2026-12-31.
