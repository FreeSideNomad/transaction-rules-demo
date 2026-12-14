# Revolving credit card: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship catalog product #14 (revolving credit card) as a seeded Account Type with two accounts on one revision, a ledger that shows a payment's waterfall children, and a comparison of two accounts.

**Architecture:** The engine configuration is the `transaction-rules` 0.3.1 catalog blueprint serialized to `engine/fixtures/credit-card.json`. The shared account screen renders it from a presentation document. The waterfall disclosure is a generic ledger feature built on the `parent` field. Account comparison is a new Rust REST resource (`GET /accounts/{id}/comparison?with=`) with a React section.

**Tech Stack:** Rust 2024 (`transaction-rules =0.3.1`, axum, rusqlite), React 19 + TypeScript, `bun test`, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-revolving-credit-card-design.md`. Read it first.

## Global constraints

- Engine pin: `transaction-rules = "=0.3.1"`. Do not change engine code paths for other products.
- Financial arithmetic stays in Rust (`rust_decimal`). TS only formats amounts and compares decimal strings for equality (`normalizeDecimal`).
- React reaches the backend only through the REST API in `api/openapi.yaml`. After you edit the spec, run `bun run generate:api` (it updates `src/api/schema.d.ts`) and `bun run lint:api`.
- Copy style: sentence case, plain words, no exclamation marks.
- Commands: native Rust tests `cargo test --locked --manifest-path engine/Cargo.toml`; TS unit tests `bun test src`; type check and build `bun run build`; Playwright `bunx playwright test --project=chromium` (it builds the WASM-free part; run `bun run build:engine` first when Rust changed).
- Commit after each task with a message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push. The controller pushes.
- Another session adds catalog products in parallel and edits the same `seed.rs` `BUNDLES` array, `src/demo-catalog.ts` and `engine/src/tests/service.rs` `SEEDS`. Keep your additions to those lists small and appended at the end.

---

## Slice 1: card product and seeds

### Task 1: Card fixture with catalog parity tests

**Files:**
- Create: `engine/fixtures/credit-card.json`
- Create: `engine/src/tests/credit_card.rs`
- Modify: `engine/src/tests/mod.rs` (add `mod credit_card;`)

**Interfaces:**
- Produces: `engine/fixtures/credit-card.json`, an engine configuration with `"name": "tsys_credit_card"`, 11 positions, properties `credit_limit` and `min_due_floor`, and a `calendars` array with one calendar, `{"name": "US", "is_default": true, "holidays": [...]}`.

- [ ] **Step 1: Write the parity test.** In `engine/src/tests/credit_card.rs`, add `fn blueprint() -> transaction_rules::AccountType` that copies the builder code of `PRODUCTS.md` section 14 verbatim (from `~/.cargo/registry/src/*/transaction-rules-0.3.1/PRODUCTS.md`, lines ~1285–1370: every `add_position_type`, `add_property_type`, `add_rate_type`, `add_transaction_type`, `add_constraint`, `add_trigger_transaction`, `add_schedule_type` and `add_scheduled_transaction` call, in the same order). Add the test:

```rust
#[test]
fn the_fixture_is_the_catalog_blueprint() {
    let mut fixture: serde_json::Value =
        serde_json::from_str(include_str!("../../fixtures/credit-card.json")).unwrap();
    let calendars = fixture.as_object_mut().unwrap().remove("calendars").expect("calendars");
    assert_eq!(fixture, serde_json::to_value(blueprint()).unwrap());
    assert_eq!(calendars[0]["name"], "US");
    assert_eq!(calendars[0]["is_default"], true);
}
```

- [ ] **Step 2: Run it and see it fail** (missing file): `cargo test --locked --manifest-path engine/Cargo.toml credit_card`.

- [ ] **Step 3: Generate the fixture.** Write `serde_json::to_string_pretty(&blueprint())` to a file once (a temporary `#[test] #[ignore]` writer is fine; delete it afterwards). Then add a `calendars` key in the same format as `engine/fixtures/calendar-mortgage.json` (`name`, `is_default`, `holidays: [{description, value}]`, plus any other fields that file's calendars have, such as a weekend mask). Use these 2027 US federal holidays, with their names as descriptions: 2027-01-01 New Year's Day, 2027-01-18 Martin Luther King Jr. Day, 2027-02-15 Presidents' Day, 2027-05-31 Memorial Day, 2027-06-18 Juneteenth (observed), 2027-07-05 Independence Day (observed), 2027-09-06 Labor Day, 2027-10-11 Columbus Day, 2027-11-11 Veterans Day, 2027-11-25 Thanksgiving Day, 2027-12-24 Christmas Day (observed). If the fixture format requires `replay_minimums`, leave it out. The adapter defaults it.

- [ ] **Step 4: Add the catalog example through the adapter.** In the same file, add a test that drives `crate::engine_call` with the `open_account` and `preview_account` operations, like the existing tests in `engine/src/tests/regression.rs` do (read them for the request shape and how `state` threads from one call to the next). It must reproduce the `PRODUCTS.md` #14 assertions:
  - open live on 2027-01-01 with properties `credit_limit` 2500 and `min_due_floor` 25;
  - post `purchase` 1000 on 2027-01-01, advance to 2027-02-01, then `statement_balance` = 1000 and `billed_interest` = 0;
  - an `override` action `{id: "bt-0pct", from: 2027-02-01, to: 2027-03-01, change: {type: "rate", name: "bt_apr", tiers: [{from: "0", to: "1000000", rate: "0"}]}}`, then a `property` action `credit_limit` = 5000 from 2027-02-01;
  - post `balance_transfer` 1000 and `cash_advance` 200 on 2027-02-01, then `fees` = 10;
  - advance to 2027-02-16 and post `payment` 100 on 2027-02-16, then `fees` = 0, `cash_advances` = 110 and `purchases` = 1000;
  - advance to 2027-03-01, then `fees` = 0 and `billed_interest` = 17.10.
  - Also assert that the `pay_fees` and `pay_cash` postings of the payment have the payment's sequence as `parent`.
  Read positions from the returned view's `positions` array (name/amount). Compare decimals with `Decimal::from_str`.

- [ ] **Step 5: Run the tests and see them pass.** `cargo test --locked --manifest-path engine/Cargo.toml credit_card`. If the adapter rejects a step, fix the fixture, not the expectations. The expectations are the catalog's.

- [ ] **Step 6: Commit.** `git add engine/fixtures/credit-card.json engine/src/tests && git commit -m "Add the revolving credit card configuration from catalog product 14"`

### Task 2: Presentation document, two seeded accounts and the demo links

**Files:**
- Create: `engine/fixtures/credit-card.presentation.json`, `engine/fixtures/credit-card.seed.json`, `engine/fixtures/credit-card-twin.seed.json`
- Modify: `engine/src/seed.rs` (a bundle holds a slice of seeds), `engine/src/service.rs` (`seed`, `backfill`), `engine/src/tests/service.rs` (`SEEDS` and new tests), `src/demo-catalog.ts`
- Test: `engine/src/tests/service.rs`, `e2e/credit-card.spec.ts`

**Interfaces:**
- Consumes: `engine/fixtures/credit-card.json` from Task 1.
- Produces: product revision `credit-card-v1`, and accounts `credit-card` ("Revolving card") and `credit-card-twin` ("Revolving card · twin"), both at business date 2027-02-10. `Bundle::seeds() -> ApiResult<Vec<Seed>>`.

- [ ] **Step 1: Write the failing service tests.** Append to `SEEDS`: `("credit-card", "credit-card-v1"), ("credit-card-twin", "credit-card-v1")`. Fix the array length. Check how `SEEDS` is used, and if a test assumes one account per revision, update it to group by revision. Add:

```rust
#[test]
fn the_two_cards_share_one_revision_and_one_state() {
    let service = seeded();
    let card = block_on(service.account("credit-card")).unwrap();
    let twin = block_on(service.account("credit-card-twin")).unwrap();
    assert_eq!(card["product"]["product_revision"], "credit-card-v1");
    assert_eq!(twin["product"]["product_revision"], "credit-card-v1");
    assert_eq!(card["snapshot"]["positions"], twin["snapshot"]["positions"]);
    assert_eq!(card["snapshot"]["businessDate"], "2027-02-10");
    let position = |name: &str| card["snapshot"]["positions"].as_array().unwrap().iter()
        .find(|p| p["name"] == name).unwrap()["amount"].as_str().unwrap().to_owned();
    assert_eq!(Decimal::from_str(&position("statement_balance")).unwrap(), Decimal::from(1000));
    assert_eq!(Decimal::from_str(&position("fees")).unwrap(), Decimal::from(10));
    assert_eq!(Decimal::from_str(&position("cash_advances")).unwrap(), Decimal::from(200));
    assert_eq!(Decimal::from_str(&position("balance_transfers")).unwrap(), Decimal::from(1000));
}
```

Use the account read method and JSON field names that `service.rs` actually has. Read an existing test that loads `"tiered-savings"` and match it. Run the tests and see them fail.

- [ ] **Step 2: Bundle seeds.** Change `Bundle.seed: &'static str` to `seeds: &'static [&'static str]`, and `Bundle::seed()` to `seeds() -> ApiResult<Vec<Seed>>`. The `bundle!` macro takes `[$($seed:literal),+]`. Existing bundles pass a one-element list. In `Service::seed`, insert the Account Type once, then open and commit one account per seed. Every seed of a bundle must name the same `product_revision`. Return `ApiError::internal()` otherwise. `backfill` uses the first seed's revision. Append the bundle `bundle!("credit-card.json", ["credit-card.seed.json", "credit-card-twin.seed.json"], "credit-card.presentation.json")`.

- [ ] **Step 3: Seeds.** `credit-card.seed.json`:

```json
{
  "id": "credit-card",
  "label": "Revolving card",
  "product_revision": "credit-card-v1",
  "form": { "mode": "live", "opened_on": "2027-01-01", "currency": "USD", "values": { "credit_limit": "5000", "min_due_floor": "25" } },
  "actions": [
    { "kind": "post", "transaction_type": "purchase", "amount": "1000", "value_date": "2027-01-01" },
    { "kind": "advance", "to": "2027-02-01" },
    { "kind": "post", "transaction_type": "balance_transfer", "amount": "1000", "value_date": "2027-02-01" },
    { "kind": "post", "transaction_type": "cash_advance", "amount": "200", "value_date": "2027-02-01" },
    { "kind": "advance", "to": "2027-02-10" }
  ]
}
```

`credit-card-twin.seed.json` is identical, except `"id": "credit-card-twin"` and `"label": "Revolving card · twin"`. Check the `post` action's field names against `AccountAction::Post(ExternalTransaction)` in `engine/src/accounts.rs` and fix them if they differ.

- [ ] **Step 4: Presentation document.** `credit-card.presentation.json`. Match the schema used by `tiered-savings.presentation.json` and `mortgage.presentation.json`, and check every key against `engine/src/presentation/model.rs`.

```json
{
  "presentation_version": 1,
  "account_type": { "label": "Revolving credit card",
    "description": "Card with separate purchase, cash advance and balance transfer plans. Payments are allocated in one fixed order: billed interest, fees, cash advances, purchases, balance transfers." },
  "positions": {
    "purchases": { "label": "Purchases", "unit": "currency" },
    "cash_advances": { "label": "Cash advances", "unit": "currency" },
    "balance_transfers": { "label": "Balance transfers", "unit": "currency" },
    "billed_interest": { "label": "Billed interest", "unit": "currency" },
    "fees": { "label": "Fees", "unit": "currency" },
    "payment_clearing": { "label": "Payment to allocate", "unit": "currency" },
    "accrued_purchase_interest": { "label": "Purchase interest accrued", "unit": "currency" },
    "accrued_cash_interest": { "label": "Cash interest accrued", "unit": "currency" },
    "accrued_bt_interest": { "label": "Balance transfer interest accrued", "unit": "currency" },
    "statement_balance": { "label": "Statement balance", "unit": "currency" },
    "cycle_payments": { "label": "Paid this cycle", "unit": "currency" }
  },
  "properties": {
    "credit_limit": { "label": "Credit limit", "unit": "currency" },
    "min_due_floor": { "label": "Minimum payment floor", "unit": "currency" }
  },
  "transaction_types": {
    "purchase": { "label": "Purchase" }, "cash_advance": { "label": "Cash advance" },
    "balance_transfer": { "label": "Balance transfer" }, "payment": { "label": "Payment" },
    "cash_adv_fee": { "label": "Cash advance fee" }, "late_fee": { "label": "Late fee" },
    "pay_billed_interest": { "label": "Payment to billed interest" }, "pay_fees": { "label": "Payment to fees" },
    "pay_cash": { "label": "Payment to cash advances" }, "pay_purchases": { "label": "Payment to purchases" },
    "pay_bt": { "label": "Payment to balance transfers" },
    "accrue_purch": { "label": "Purchase interest accrual", "accrual": true },
    "accrue_cash": { "label": "Cash interest accrual", "accrual": true },
    "accrue_bt": { "label": "Balance transfer interest accrual", "accrual": true },
    "cap_purch_int": { "label": "Purchase interest billed" }, "waive_purch_int": { "label": "Purchase interest waived" },
    "cap_cash_int": { "label": "Cash interest billed" }, "cap_bt_int": { "label": "Balance transfer interest billed" },
    "snapshot_stmt": { "label": "Statement" }, "reset_cycle_pmt": { "label": "New cycle" }
  },
  "opening": {
    "modes": ["live"],
    "currency": { "default": "USD" },
    "fields": [
      { "id": "credit_limit", "label": "Credit limit", "type": "decimal", "unit": "currency", "required": true, "min": "1", "default": "5000" },
      { "id": "min_due_floor", "label": "Minimum payment floor", "type": "decimal", "unit": "currency", "default": "25",
        "help": "The minimum due is this amount or 3% of the statement balance, whichever is higher." }
    ],
    "properties": {
      "credit_limit": { "source": "field", "field": "credit_limit" },
      "min_due_floor": { "source": "field", "field": "min_due_floor" }
    }
  },
  "overview": {
    "featured_positions": ["purchases", "cash_advances", "balance_transfers", "fees", "billed_interest",
      "accrued_purchase_interest", "accrued_cash_interest", "accrued_bt_interest"],
    "summary_position": "statement_balance"
  },
  "actions": [
    { "id": "purchase", "kind": "post", "label": "Purchase", "transaction_type": "purchase" },
    { "id": "cash_advance", "kind": "post", "label": "Cash advance", "transaction_type": "cash_advance" },
    { "id": "balance_transfer", "kind": "post", "label": "Balance transfer", "transaction_type": "balance_transfer" },
    { "id": "payment", "kind": "post", "label": "Payment", "transaction_type": "payment" },
    { "id": "day_end", "kind": "advance", "label": "Run day ends", "inputs": { "to": { "label": "Run through" } } },
    { "id": "credit_limit", "kind": "property", "label": "Change credit limit", "property": "credit_limit", "placement": "terms",
      "inputs": { "value": { "label": "New credit limit", "type": "decimal", "unit": "currency" } } },
    { "id": "override", "kind": "override", "label": "Account override", "placement": "terms" }
  ],
  "ledger": {
    "columns": ["value_date", "transaction_type", "origin", "amount", "running:fees", "running:cash_advances", "running:purchases"],
    "default_filters": { "origins": ["external", "engine", "adjustment"], "show_accruals": false }
  }
}
```

Add a service test that `validate_type` accepts the fixture with this document (no diagnostics). If validation rejects a key, fix the document, not the validator.

- [ ] **Step 5: Run the Rust tests.** `cargo test --locked --manifest-path engine/Cargo.toml`. All pass, including the conformance and seeding-twice tests.

- [ ] **Step 6: Demo links.** In `src/demo-catalog.ts`, import both card seeds and append their ids to `demoAccountIds`.

- [ ] **Step 7: Playwright smoke.** Create `e2e/credit-card.spec.ts`, using `resetWorkspace` and `panel` from `./fixtures` like `e2e/presentation.spec.ts`:
  - go to `#/accounts/credit-card`, and expect the heading "Revolving card" and the text `Revolving credit card · USD · Business date 2027-02-10`;
  - the metrics show "Fees" $10.00 and "Cash advances" $200.00;
  - header buttons are `['Purchase', 'Cash advance', 'Balance transfer', 'Payment', 'Run day ends']`;
  - post a Payment of 100 dated 2027-02-10 through the action form (Preview, then Apply preview), and expect Fees $0.00 and Cash advances $110.00;
  - reload, and the values stay.
  Run `bun run build:engine && bunx playwright test e2e/credit-card.spec.ts --project=chromium`, then the whole suite with `bunx playwright test --project=chromium`.

- [ ] **Step 8: Commit.** "Seed a revolving credit card and its twin on one revision"

---

## Slice 2: waterfall in the ledger

### Task 3: Posting tree helpers

**Files:**
- Create: `src/lib/posting-tree.ts`, `src/lib/posting-tree.test.ts`

**Interfaces:**
- Consumes: `AccountPosting` from `src/account-api.ts`. It has `sequence: string`, `parent: string | null`, `type`, `amount`, `positions?: Record<string, string>`, the running positions after the posting. Check the generated type.
- Produces:
  - `childrenBySequence(rows: AccountPosting[]): Map<string, AccountPosting[]>`: the children of each parent sequence, in ascending numeric sequence order;
  - `parentOf(rows: AccountPosting[], row: AccountPosting): AccountPosting | undefined`;
  - `movedPositions(rows: AccountPosting[], row: AccountPosting): string[]`: the names whose running value differs from the posting before it in sequence order (missing counts as `'0'`). Compare with `normalizeDecimal` from wherever `configured-accounts.tsx` imports it.

- [ ] **Step 1: Failing tests** (`bun test src/lib/posting-tree.test.ts`). Build a payment, sequence 10, with running `payment_clearing` 100 and `fees` 10. Its children are 11 `pay_fees` (`fees` 0, `payment_clearing` 90) and 12 `pay_cash` (`cash_advances` 110, `payment_clearing` 0), plus one unrelated row. Expect `childrenBySequence` to map `'10'` to `[11, 12]`, ordered numerically even when the input is shuffled and sequences have different digit counts ('9', '10'). Expect `parentOf(rows, row11)` to be the payment, `movedPositions` of row 11 to be `['fees', 'payment_clearing']` (sorted), and a row whose numbers only differ in format ('10.00' vs '10') to report nothing.
- [ ] **Step 2: Implement** with sorting by `Number(sequence)`, or `BigInt` if sequences can exceed 2^53. Check the type.
- [ ] **Step 3: Pass, then commit** "Resolve triggered postings and the positions they move".

### Task 4: Triggered postings in the ledger

**Files:**
- Modify: `src/components/configured-accounts.tsx` (`PostingTable` and its call sites)
- Modify: `src/styles.css` (only if needed)
- Test: `e2e/credit-card.spec.ts`

**Interfaces:**
- Consumes: `childrenBySequence`, `parentOf` and `movedPositions` from Task 3.

- [ ] **Step 1: Failing Playwright test.** On `credit-card`, post a Payment of 100 on 2027-02-10. In the "Posting history" panel, the Payment row has a "Triggered postings" disclosure. Opening it lists "Payment to fees $10.00" moving "Fees, Payment to allocate", and "Payment to cash advances $90.00" moving "Cash advances, Payment to allocate". The "Payment to fees" row shows "Triggered by Payment". Choose "Payment to allocate" in the Trace positions menu, and the ledger shows exactly the payment and its two allocation rows.
- [ ] **Step 2: Implement.** `PostingTable` takes an optional `allRows?: AccountPosting[]`, the full unfiltered list, defaulting to `rows`. Children and parents resolve against `allRows`. In the `transaction_type` cell, after the adjustment details:
  - if the row has children, render `<details><summary>Triggered postings ({n})</summary><ul>` with one `<li>` per child: `{transactionLabel} {formatAccountAmount(child.amount, currency, child.fullPrecision)} · {movedPositions(allRows, child).map(name => positionLabel(display, name)).join(', ')}`;
  - if the row has a parent in `allRows`, render `<span className="posting-parent">Triggered by {transactionLabel(display, parent.type)}</span>`.
  Pass `allRows={snapshot.postings}` from the Posting history call site. For previews, pass the preview's full postings.
- [ ] **Step 3: Run** `bun run build`, `bun test src` and `bunx playwright test --project=chromium`. All pass.
- [ ] **Step 4: Commit** "Show a posting's triggered children and parent in the ledger".

---

## Slice 3: account comparison

### Task 5: Comparison resource in Rust

**Files:**
- Modify: `api/openapi.yaml` (path `/accounts/{id}/comparison` GET, query `with` required; schemas `AccountComparison`, `AccountComparisonSide`, `AccountComparisonPosition`, `AccountComparisonOverride`, `AccountComparisonPosting`)
- Modify: `engine/src/service.rs` (`pub async fn compare_accounts(&self, left: &str, right: &str) -> ApiResult<Value>`)
- Modify: `engine/src/router.rs` (route plus its entry in the route list used by conformance at ~line 25)
- Test: `engine/src/tests/service.rs`, `engine/src/tests/router.rs` or `conformance.rs` (follow how `/account-type-comparisons` is tested)
- Regenerate: `src/api/schema.d.ts` with `bun run generate:api`

**Interfaces:**
- Produces, as the response body (`200`):

```json
{
  "left":  { "id": "credit-card", "label": "Revolving card", "businessDate": "2027-02-17", "product_revision": "credit-card-v1" },
  "right": { "id": "credit-card-twin", "label": "Revolving card · twin", "businessDate": "2027-02-17", "product_revision": "credit-card-v1" },
  "positions": [ { "name": "fees", "left": "0", "right": "35", "difference": "35" } ],
  "overrides": [ { "id": "...", "name": "late_fee", "kind": "ScheduledTransaction", "from": "2027-02-01", "to": "2027-03-01", "side": "left" } ],
  "postings": [ { "valueDate": "2027-02-16", "type": "late_fee", "amount": "35", "side": "right" } ]
}
```

`positions` lists every position in the descriptor's order, and `difference` is right − left. `overrides` holds the account rules of each side: a rule equal on both sides (same id, name, kind, from and to) is `both`. `postings` holds the postings left after a multiset match on (valueDate, type, normalized amount), sorted by value date and then side. Internal postings count. Field casing follows the existing `AccountView` and `AccountPosting` schemas, so check them and match.
- Errors use the existing `ApiError` body: `404` (unknown account), and `422` with code `comparison_unavailable` when the two ids are equal, the revisions differ, or either account is not live.

- [ ] **Step 1: Failing service tests.** (a) Seeded `credit-card` vs `credit-card-twin` gives all differences "0" and empty `overrides` and `postings`. (b) Attach a late-fee suppression override to `credit-card` from 2027-02-10 to 2027-03-01, and advance both cards to 2027-02-17 through `preview_action`/`apply_action` (see existing service tests). The comparison then shows `fees` left 10, right 45, difference 35, a `left` override named `late_fee`, and a `right` posting `late_fee` 35 on 2027-02-16. (c) `credit-card` vs `tiered-savings` gives 422 `comparison_unavailable`. (d) An unknown id gives 404. (e) The same id on both sides gives 422.
- [ ] **Step 2: Implement** `compare_accounts`, reusing the account reads, the terms/overrides reads and `outcome_row` (or its decimal-difference logic) from `service.rs`. Find where an account's overrides come from (`terms.rs` / the stored state) and use the same source.
- [ ] **Step 3: OpenAPI, router and conformance.** Add the path and schemas, register `GET /accounts/{id}/comparison`, and add a conformance case that validates a 200 body and a 422 body against the spec. Run `bun run lint:api`, `bun run generate:api` and `cargo test --locked --manifest-path engine/Cargo.toml`. All pass.
- [ ] **Step 4: Commit** "Compare two accounts on one Account Type revision".

### Task 6: Compare section in the account screen, and the acceptance walkthrough

**Files:**
- Modify: `src/account-api.ts` and `src/account-browser-api.ts` (add `compareAccounts(id: string, other: string): Promise<AccountComparison>`, following how other GETs are wired, including the error mapping)
- Create: `src/components/account-comparison.tsx`
- Modify: `src/components/configured-accounts.tsx` (`section?: 'terms' | 'compare'`, nav link "Compare" for live accounts), `src/main.tsx` (routes `accounts/detail/{id}/compare` and `accounts/{demo}/compare`)
- Test: `e2e/credit-card.spec.ts`

**Interfaces:**
- Consumes: the `AccountComparison` type from `src/api/schema.d.ts` (Task 5), and the account list API already used by `main.tsx` to list accounts with their product revision.

- [ ] **Step 1: Failing Playwright walkthrough** (the release acceptance):
  1. Open `#/accounts/credit-card/terms`, choose Account override, select "Change posting rule", pick `late_fee · Scheduled posting`, choose Suppress, set from 2027-02-10 and to 2027-03-01, then Preview and Apply preview. Terms lists the override as in effect.
  2. On `credit-card`, run day ends through 2027-02-17, and do the same on `credit-card-twin`.
  3. On both, post a Payment of 100 dated 2027-02-17. The card's Triggered postings show Payment to fees $10.00 and Payment to cash advances $90.00. The twin's show $45.00 and $55.00, and the twin's ledger has a Late fee $35.00 on 2027-02-16.
  4. Run day ends through 2027-03-01 on the card, and trace "Purchase interest accrued". The ledger shows "Purchase interest billed" on 2027-02-28.
  5. Open `#/accounts/credit-card/compare` and pick "Revolving card · twin". The Fees row shows a difference of +$35.00 (text, not colour only, for example "+$35.00 more on Revolving card · twin"). Overrides lists late_fee under "Revolving card" only. Postings lists the twin's Late fee $35.00 on 2027-02-16.
  6. Reload. The comparison is still there with the same numbers.
  If the advance on the card runs to 2027-03-01 before the comparison, the business dates differ, so the page shows the warning "The accounts are at different business dates". Assert that warning in step 5, or advance the twin too and assert there is no warning. Pick one, and say which in a comment.
- [ ] **Step 2: Implement** `account-comparison.tsx`: a select of the other live accounts on the same `product_revision` (the current one is excluded), labelled "Compare with". The selection is kept in the URL query (`?with=`) so reloads keep it. Below it, three tables:
  - "Positions": position label, left, right, difference with sign text;
  - "Account overrides": rule, period, account;
  - "Postings on one account only": value date, posting, amount, account.
  Add the business-date warning, an empty state ("No other live account uses this revision.") and a rejected-request alert using `AccountAlert`. Format amounts with `formatPositionAmount`/`formatAccountAmount`, and labels with `positionLabel`/`transactionLabel`.
- [ ] **Step 3: Run** `bun run build`, `bun test src` and `bunx playwright test` for both projects. All pass.
- [ ] **Step 4: Commit** "Compare a card with its twin from the account screen".

### Task 7 (controller): release notes

- [ ] Mark the *Revolving credit card* row of `PLAN.md` shipped with what was verified, and update its status line. Commit "Mark the revolving credit card release shipped".
