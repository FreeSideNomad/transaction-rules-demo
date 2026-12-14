# Catalog and polish 3: mortgages, consumer loans, revolving credit, treasury — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the remaining 14 non-credit-card catalog products in four groups. Each product is an Account Type revision with a presentation document, an opening recipe, a seeded account, and a native engine assertion.

**Architecture:** This reuses the catalog harness from plan 2 (`engine/src/tests/catalog/mod.rs`: `check_fixture`, `runtime`, `d`, `SEEDED`), and its `date` action and `customer` extension. Each group ships to `main` on its own, and the controller publishes the group after its browser task.

**Tech Stack:** Rust (`engine/`), `transaction-rules =0.3.1`, React + TypeScript, Playwright.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-14-catalog-and-polish-design.md`.
- Catalog source: `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/transaction-rules-0.3.1/PRODUCTS.md`.
- Engine pinned `transaction-rules = "=0.3.1"`. Add no dependencies.
- Fixture paths are `engine/fixtures/catalog/NN-<slug>.json`, `.presentation.json` and `.seed.json`. The revision id is `<slug without NN->-v1` and the seed account id is `<slug without NN->`.
- Seed accounts use USD and the catalog's own dates and amounts.
- If the engine or the shared API cannot express a product faithfully, stop and report BLOCKED with the reason. Never fake an outcome and never change a catalog assertion.
- Commit messages are imperative, plain English, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.superpowers/`.
- Native tests: `cargo test --locked --manifest-path engine/Cargo.toml`. Front end: `bun test src && bun run build`. Browser: `bun run build:engine && bunx playwright test --project chromium`.

## Product procedure (every product task follows this; it repeats plan 2, Task 4)

1. **Builder copy.** In `engine/src/tests/catalog/pNN_<snake_slug>.rs`, write `fn catalog() -> (AccountType, Vec<Calendar>)`. Its body is the catalog's builder code verbatim, up to but not including `AccountTypeRuntime::builder`.
   - Calendars the catalog makes runtime defaults (`.default_calendar("X")` / `.default_calendars([...])`) are constructed with `Calendar::new("X", true)` instead. Add a comment saying the adapter derives defaults from `is_default`.
   - Calendars that are only registered keep `false`.
   - Weekend masks (`.with_weekends(...)`) stay.
   - Add `#[test] fn fixture_matches_the_catalog()` calling `check_fixture("NN-<slug>.json", product, calendars)`.
   - Declare the module in `catalog/mod.rs`.
2. **Engine assertion.** Add `#[test] fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error>` with `let rt = runtime("NN-<slug>.json");`. Below that line, copy the doc-test body from the account opening to the last assertion, unchanged. Use `use super::{check_fixture, d, runtime}; use transaction_rules::*; use rust_decimal_macros::dec;`.
   - If the doc-test registers a host namespace that is not part of the product (#17 `joint_cal`), build that runtime with `crate::accounts::configuration_parts` + `AccountTypeRuntime::builder(...)`, registering the fixture's calendars and the namespace, and explain this in a comment.
3. **RED.** Run `cargo test --locked --manifest-path engine/Cargo.toml pNN`. It must fail because the fixture is missing.
4. **Generate.** Run `UPDATE_CATALOG=1 cargo test --manifest-path engine/Cargo.toml pNN -- fixture_matches`, then rerun step 3 without the variable. Both tests must pass. If the scenario fails on the fixture, find the cause (usually calendar defaults or account calendars) and fix it in `catalog()`'s calendar flags or in the opening calendars. Never edit an assertion.
5. **Presentation** `NN-<slug>.presentation.json`. Follow `engine/fixtures/tiered-savings.presentation.json` for live products and `engine/fixtures/mortgage.presentation.json` for instalment (forecast) products. It must include:
   - an `account_type` label and a one-sentence description from the catalog's business overview;
   - labels for all positions, properties, dates and external transaction types, with `accrual: true` on daily accrual types;
   - opening fields for what the catalog passes to `OpenParams`, along with bindings, the opening transaction, and the forecast `solve` step (`adjust_final: true` when the catalog solves with `true`);
   - `calendars.default` for calendars the catalog passes through `OpenParams::with_calendar(s)`;
   - featured positions, a summary position and a chart series for forecast products;
   - actions: post actions per external transaction type, `advance` or `forecast`/`solve`, `property` (percent-converted where the property is a rate) and `date` actions where the catalog changes one, and `override` in Terms;
   - ledger columns for live products and schedule columns plus `fixable: true` for instalment products.

   Where the seed fixes instalments (balloon, residual, waived path), the description says the seeded account fixes them and that a newly opened account can fix them in the schedule (spec D5).
6. **Seed** `NN-<slug>.seed.json` (`id`, `label`, `product_revision`, `form`, `actions`). It replays the doc-test's opening, postings, account rules and advances with the shared actions. The shapes come from `engine/src/accounts.rs` `AccountAction` and `engine/src/overrides.rs`:
   - `post`;
   - `advance`;
   - `forecast`;
   - `solve` with `fixed` (adjusted dates → amounts) and `adjust_final`;
   - `property`;
   - `date`;
   - `override`.

   The final summary position, or another featured position, must equal a figure the doc-test asserts. If a doc-test step has no seed action (`calculate_payment_from` from a non-opening date), stop at the nearest assertable figure. Add the row `(id, position, amount-string-as-returned)` to `SEEDED` in `catalog/mod.rs`.
7. **Bundle.** Append `bundle!("catalog/NN-<slug>.json", ["catalog/NN-<slug>.seed.json"], "catalog/NN-<slug>.presentation.json")` to `engine/src/seed.rs` `BUNDLES` and fix the array length. Append the seed id to `src/demo-catalog.ts` by importing its seed JSON. If `engine/src/tests/service.rs`'s `SEEDS` must list every bundle, add the product there.
8. **Verify and commit.** Run the full native suite and `bun test src && bun run build`. Commit with the message "Add the <product> from the catalog".

## Group browser task (one per group; it extends `e2e/catalog.spec.ts` from plan 2)

Append one row per product of the group to `catalogAccounts` in `e2e/catalog.spec.ts`:

- `label`: the seed label;
- `product`: the presentation `account_type.label`;
- `figure`: the `SEEDED` amount formatted the way the overview shows it, with thousands separators.

Run `bun run build:engine && bunx playwright test e2e/catalog.spec.ts --project chromium`. It must pass. Then run the whole chromium suite. Commit with the message "Check the <group> catalog accounts in the browser".

---

## Group A: Mortgages (slice "Mortgages")

### Task A1: #6 Adjustable-rate / tracker mortgage
Slug `06-tracker-mortgage`, module `p06_tracker_mortgage`, label "Tracker Mortgage". Forecast. Expose a `margin` property action (rate in percent, `convert: percent`). The seed opens as the catalog does, solves, then applies the catalog's dated margin reset as a `property` action.

### Task A2: #7 Interest-only then amortising mortgage
Slug `07-interest-only-mortgage`, module `p07_interest_only_mortgage`, label "Interest-Only Mortgage". Forecast. Its `io_end` date is an opening field derived from the opening date plus an IO term in years (`date_offset`). Also expose a `date` action for `io_end`. The seed opens with the catalog's dates and solves from the catalog's amortisation start (`solve` `from` 2026-02-17, `adjust_final: true`). That is the catalog's `calculate_payment_from(d(2026, 2, 17), true)`.

### Task A3: #8 Balloon commercial mortgage
Slug `08-balloon-mortgage`, module `p08_balloon_mortgage`, label "Balloon Mortgage". Forecast, with US+GB account calendars (`calendars.default`). The seed's `solve` has `fixed: { "2030-06-28": "150000" }` and `adjust_final: true`.

### Task A4: Mortgages in the browser
This is the group browser task for #6, #7 and #8.

## Group B: Consumer loans (slice "Consumer loans")

### Task B1: #9 Personal instalment loan
Slug `09-personal-loan`, module `p09_personal_loan`, label "Personal Loan". Forecast. The origination fee comes from `fee_rate`, an opening field in percent. The seed adds the catalog's two-month payment holiday as a `suppress` override and re-solves where the catalog does.

### Task B2: #10 Finance lease
Slug `10-equipment-lease`, module `p10_equipment_lease`, label "Equipment Lease". Forecast, on the DE calendar as the catalog binds it. The seed fixes the residual `{ "2030-01-02": "15000" }` and solves.

### Task B3: #11 Deferred-interest financing
Slug `11-deferred-interest-financing`, module `p11_deferred_interest_financing`, label "Deferred-Interest Financing". Forecast. The seed is the catalog's *waived* path: six fixed instalments of 200 on the catalog's dates. `interest_charged` must be 0 and `principal` must be 0. Put the capitalised path in the native test only.

### Task B4: #12 Student loan
Slug `12-student-loan`, module `p12_student_loan`, label "Student Loan". Forecast. Expose a `date` action for `repayment_start` ("Extend grace period"). The seed opens and solves as the catalog does.

### Task B5: Consumer loans in the browser
This is the group browser task for #9–#12.

## Group C: Revolving credit (slice "Revolving credit")

### Task C1: #13 Overdraft facility
Slug `13-overdraft`, module `p13_overdraft`, label "Overdraft". Live. Expose an `overdraft_limit` property action. The seed replays the catalog's postings and advances. The native test also asserts that the catalog's breaching withdrawal is rejected, as the doc-test does. In the browser task, add an extra Playwright check: posting a withdrawal beyond the limit on the seeded overdraft shows a rejection, and the balance is unchanged afterwards.

### Task C2: #15 Revolving credit facility
Slug `15-revolving-credit-facility`, module `p15_revolving_credit_facility`, label "Revolving Credit Facility". Live, with US+GB account calendars. The seed replays the drawdowns and the negotiated `Replace` rate and `Add` rate (`accountRate.<name>`) overrides, then advances to the catalog's billing figures.

### Task C3: #16 Invoice factoring
Slug `16-invoice-factoring`, module `p16_invoice_factoring`, label "Invoice Factoring". Live, with US+IL account calendars. IL's `WeekendMask::FRIDAY_SATURDAY` must survive the fixture round trip, and `check_fixture` proves it does. The seed replays the drawdown and settlement.

### Task C4: Revolving credit in the browser
This is the group browser task for #13, #15 and #16, including the rejected-breach check.

## Group D: Treasury (slice "Treasury")

### Task D1: #17 Escrow account
Slug `17-escrow`, module `p17_escrow`, label "Escrow Account". Live. The doc-test's `joint_cal` namespace is registered only in the native test (see procedure step 2). It is not part of the product. The seed deposits 100,000 on 2027-05-01 with `release_date` 2027-05-29 and advances to 2027-06-01. Expected: `disbursed` 100285.

### Task D2: #18 Treasury bond
Slug `18-treasury-bond`, module `p18_treasury_bond`, label "Treasury Bond". Live, with US+CA account calendars. Expose a `date` action for the maturity rollover. The seed uses it as the catalog does.

### Task D3: #19 Brokerage margin account
Slug `19-brokerage-margin`, module `p19_brokerage_margin`, label "Brokerage Margin". Live, with US+JP account calendars. The seed reproduces the back-dated property change through a `property` action whose `from` is in the past. The adapter replays history for it.

### Task D4: #20 Treasury sweep
Slug `20-treasury-sweep`, module `p20_treasury_sweep`, label "Treasury Sweep". Live. The catalog's `default_calendars(["US", "DE"])` becomes both calendars with `is_default: true`. The seed reproduces the sweep and the `accountRate` bonus tier.

### Task D5: Treasury in the browser
This is the group browser task for #17–#20.
