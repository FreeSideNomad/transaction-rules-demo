# Catalog and polish 2: catalog harness and deposit products — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship catalog products #1 Everyday checking, #3 Certificate of deposit and #4 Goal Saver as seeded demo accounts, each with a native engine assertion. This plan also builds the shared catalog harness that later groups reuse.

**Architecture:** Each product's builder code from `PRODUCTS.md` is copied into a native test module. A test serializes it and checks it equals the bundled JSON fixture; `UPDATE_CATALOG=1` writes the fixture. A second test builds the runtime from the bundled JSON through the adapter and replays the doc-test's exact assertions. Two adapter features join the shared API:

- a `date` account action (the engine's `AccountChange::Date`);
- a `customer` per-account extension (`customer.loyalty_boost`) for Goal Saver.

**Tech Stack:** Rust 2024 (`engine/`), `transaction-rules =0.3.1`, serde_json, React + TypeScript, Playwright.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-14-catalog-and-polish-design.md` (decisions D1–D5).
- Catalog source: `PRODUCTS.md` of `transaction-rules` 0.3.1. It is on disk at `~/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/transaction-rules-0.3.1/PRODUCTS.md`; read it from there.
- Engine pinned `transaction-rules = "=0.3.1"`. The only new dependency allowed is the dev-dependency `rust_decimal_macros = "1.40"`, added offline: `cargo add --dev rust_decimal_macros@1.40 --offline --manifest-path engine/Cargo.toml`. `Cargo.lock` must be committed and `cargo test --locked` must pass.
- Fixture paths:
  - `engine/fixtures/catalog/NN-<slug>.json` for the configuration;
  - `NN-<slug>.presentation.json`;
  - `NN-<slug>.seed.json`.
  - NN is the two-digit catalog number.
- Revision id `<slug>-v1`. The seed account id and the configuration's `name` lineage come from the catalog's `AccountType::new(...)` name.
- Slugs:
  - `01-everyday-checking`;
  - `03-certificate-of-deposit`;
  - `04-goal-saver`.
- Seed accounts use USD and the catalog's own opening date and amounts.
- If the engine or the shared API cannot express a product faithfully, stop and report BLOCKED with the reason. Do not fake it.
- Commit messages are imperative, plain English, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.superpowers/`.
- Native tests: `cargo test --locked --manifest-path engine/Cargo.toml`. Front end: `bun test src && bun run build`. Browser: `bun run build:engine && bunx playwright test --project chromium`.
- After any change to `api/openapi.yaml`, run `bun run lint:api && bun run generate:api` and commit `api/openapi.json` and `src/api/schema.d.ts`.

---

### Task 1: Catalog harness

**Files:**
- Modify: `engine/Cargo.toml`, `engine/Cargo.lock` (dev-dependency)
- Modify: `engine/src/accounts.rs` (expose `pub(crate) fn configuration_parts`, make `build_runtime` `pub(crate)`)
- Create: `engine/src/tests/catalog/mod.rs`
- Modify: `engine/src/tests/mod.rs` (`#[cfg(not(target_family = "wasm"))] mod catalog;`)

**Interfaces:**
- Produces, for every later catalog task:
  - `crate::accounts::configuration_parts(value: &serde_json::Value) -> EngineResult<(AccountType, Vec<Calendar>)>` deserializes through `ProductConfiguration`;
  - `crate::accounts::build_runtime(product: AccountType, calendars: &[Calendar]) -> EngineResult<AccountTypeRuntime>`;
  - in `tests/catalog/mod.rs`:
    - `pub(super) fn check_fixture(file: &str, product: AccountType, calendars: Vec<Calendar>)`;
    - `pub(super) fn runtime(file: &str) -> AccountTypeRuntime`;
    - `pub(super) fn d(y: i16, m: i8, day: i8) -> Date`;
    - a test `every_bundle_seeds_its_expected_outcome` driven by `SEEDED: &[(&str, &str, &str)]`, which holds (seed account id, position, expected amount).

- [ ] **Step 1: Add the dev-dependency.** Run `cargo add --dev rust_decimal_macros@1.40 --offline --manifest-path engine/Cargo.toml`. Then run `cargo test --locked --manifest-path engine/Cargo.toml --no-run`, which must compile.

- [ ] **Step 2: Expose the configuration path** in `engine/src/accounts.rs`. Make `build_runtime` `pub(crate)` and add:

```rust
/// The engine model and calendars of a stored configuration, read the way
/// every request reads them.
pub(crate) fn configuration_parts(value: &Value) -> EngineResult<(AccountType, Vec<Calendar>)> {
    let configuration: ProductConfiguration = serde_json::from_value(value.clone())?;
    check_replay_positions(&configuration.product, &configuration.replay_minimums)?;
    Ok((configuration.product, configuration.calendars))
}
```

(Match the error conversion used elsewhere in the file. If `?` on a serde error doesn't convert into the engine error type, map it the way `run()` in `lib.rs` does.)

- [ ] **Step 3: Write the harness** `engine/src/tests/catalog/mod.rs`:

```rust
//! Catalog products from transaction-rules 0.3.1 PRODUCTS.md. Each module keeps the
//! catalog's builder code (`catalog()`), checks the bundled fixture equals it, and replays
//! the catalog's doc-test assertions on a runtime built from the bundled fixture.

use crate::accounts::{build_runtime, configuration_parts};
use crate::service::Service;
use crate::repo::sqlite::SqliteStore;
use futures::executor::block_on;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use transaction_rules::{AccountType, AccountTypeRuntime, Calendar, Date};

fn path(file: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/catalog").join(file)
}

pub(super) fn fixture(file: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(path(file)).unwrap()).unwrap()
}

pub(super) fn d(y: i16, m: i8, day: i8) -> Date {
    Date::new(y, m, day).unwrap()
}

/// The bundled configuration equals the catalog's builder output. With
/// UPDATE_CATALOG=1 the fixture is rewritten from the builder instead.
pub(super) fn check_fixture(file: &str, product: AccountType, calendars: Vec<Calendar>) {
    let mut expected = serde_json::to_value(&product).unwrap();
    if !calendars.is_empty() {
        expected["calendars"] = serde_json::to_value(&calendars).unwrap();
    }
    if std::env::var_os("UPDATE_CATALOG").is_some() {
        // Keep demo-only keys the builder does not know about.
        if let Ok(text) = std::fs::read_to_string(path(file)) {
            let old: Value = serde_json::from_str(&text).unwrap();
            if let Some(minimums) = old.get("replay_minimums") {
                expected["replay_minimums"] = minimums.clone();
            }
        }
        std::fs::write(path(file), serde_json::to_string_pretty(&expected).unwrap() + "\n").unwrap();
        return;
    }
    let mut actual = fixture(file);
    actual.as_object_mut().unwrap().remove("replay_minimums");
    assert_eq!(actual, expected, "{file} differs from the catalog builder; rerun with UPDATE_CATALOG=1");
}

/// A runtime built from the bundled fixture through the adapter.
pub(super) fn runtime(file: &str) -> AccountTypeRuntime {
    let (product, calendars) = configuration_parts(&fixture(file)).unwrap();
    build_runtime(product, &calendars).unwrap()
}

/// (seed account id, position, amount after the seed scenario). One row per catalog bundle.
const SEEDED: &[(&str, &str, &str)] = &[];

#[test]
fn every_bundle_seeds_its_expected_outcome() {
    let service = Service::new(Arc::new(SqliteStore::in_memory().unwrap()));
    block_on(service.ensure_seeded()).unwrap();
    for (id, position, amount) in SEEDED {
        let account = block_on(service.account(id)).unwrap();
        let positions = account["snapshot"]["positions"].as_array().unwrap();
        let found = positions.iter().find(|item| item["name"] == *position)
            .unwrap_or_else(|| panic!("{id} has no position {position}"));
        assert_eq!(found["amount"], *amount, "{id} {position}");
    }
}
```

Adapt `service.account(id)` and the JSON path to however the service returns an account. Look at `engine/src/tests/service.rs` for how it reads positions of a seeded account (for example the tiered-savings seed). Keep the assertion equally exact. Product modules get declared at the top of this file as `mod p01_everyday_checking;` and so on, in later tasks.

- [ ] **Step 4: Run it.** Run `cargo test --locked --manifest-path engine/Cargo.toml catalog`. Expected: PASS. `SEEDED` is empty, so this only proves the seeding still works.

- [ ] **Step 5: Commit** with the message "Add a harness for catalog product fixtures".

### Task 2: Dated account-date changes (`date` action)

**Files:**
- Modify: `engine/src/accounts.rs` (`AccountAction::Date`, preview branch for live and forecast)
- Modify: `engine/src/presentation/model.rs` (`ActionKind::Date`, `ActionSpec.date: Option<String>`, the `DisplayAction` field)
- Modify: `engine/src/presentation/validate.rs` (inputs `from` and `value`; `date` must name a date type, with code `unknown_date`; only a date action takes `date`)
- Modify: `engine/src/presentation/resolve.rs` (default label "Set dated date", placement Terms, offered by default only when the type has dates; modes the same as `Property`)
- Modify: `api/openapi.yaml` (a `DateAction` schema in the `AccountAction` oneOf and discriminator; `date` in the presentation `ActionKind` enum and `ActionSpec`/`DisplayAction` if those are in the spec), plus the regenerated files
- Modify: `src/account-api.ts` types if they are hand-written, and `src/components/account-actions.tsx` (a form for `date` like `property`, with a date-type select when `action.date` is unset, and `value` as a date input)
- Test: `engine/src/tests/service.rs` or `regression.rs`, `engine/src/presentation/tests.rs`, `src/` unit test if one exists for action building

**Interfaces:**
- Produces:
  - the JSON action `{ "kind": "date", "name": "<date type>", "from": "YYYY-MM-DD", "value": "YYYY-MM-DD" }`;
  - presentation action `{ "id": "...", "kind": "date", "date": "<date type>", "label": "..." }`.
- Seeds in Tasks 4 and 5 and in later plans use these shapes.

- [ ] **Step 1: Write failing native tests.** Read how the existing `property` action is tested (grep `"kind": "property"` in `engine/src/tests/`) and mirror one test for `date`:
  - On a live account of a test configuration that has a date type (for example the `reserve()` helper in `tests/service.rs` with `review_date`), preview and apply `{ "kind": "date", "name": "review_date", "from": <business date>, "value": "2027-09-01" }`. Assert that the terms or the stored account show the new date. Use the same read the property test uses.
  - On a forecast account (the fixed mortgage seed `fixed-mortgage`), apply `{ "kind": "date", "name": "end_date", "from": "2026-01-15", "value": "2057-01-15" }`. Assert the schedule's last due date moves to 2057, or near it after business-day adjustment.
  - Presentation: a document with `{ "id": "extend", "kind": "date", "date": "nope" }` is rejected with code `unknown_date`. `{ "kind": "date", "date": "end_date" }` validates for the mortgage.

- [ ] **Step 2: Run.** Expected: FAIL (unknown variant `date`).

- [ ] **Step 3: Implement.** In `accounts.rs`:

```rust
    Date {
        name: String,
        from: Date,
        value: Date,
    },
```

The new variant goes in `AccountAction`. Its preview branch copies the `Property` branch line for line, with `AccountChange::Date { name: name.clone(), from, value }` and the journal label `Some((&name, from, Some(value.to_string())))`. Do the same in the forecast arm. The forecast `Property` arm re-solves through `apply_changes`; keep the same handling for dates.

Then mirror `Property` in model, validate, resolve and TS, at each place `ActionKind::Property` or `'property'` appears (grep for them).

- [ ] **Step 4: Run** the native tests, `bun test src`, `bun run build`, and `bun run lint:api && bun run generate:api`. All must pass. The generated files must be committed.

- [ ] **Step 5: Commit** with the message "Change account dates through a dated date action".

### Task 3: The `customer` per-account extension

**Files:**
- Modify: `engine/src/accounts.rs`. It needs:
  - a `CustomerTier` struct;
  - namespace registration in `build_runtime`;
  - `OpenInputs.extensions`;
  - `StoredAccount.extensions`;
  - re-insertion after every `load_state`/`reopen`/`open_live`/`open`.
- Modify: `engine/src/presentation/model.rs` (`Opening.extensions: BTreeMap<String, Source>`), `recipe.rs` (bind into `OpenInputs.extensions`), `validate.rs` (key must be `customer.loyalty_boost`; otherwise code `unknown_extension`, path `/opening/extensions/<key>`)
- Modify: `api/openapi.yaml` (an `extensions` object on the opening inputs, and `opening.extensions` on the presentation schema if present), plus the regenerated files
- Test: native tests next to the existing open/restore tests

**Interfaces:**
- Produces:
  - opening inputs `"extensions": { "customer": { "loyalty_boost": "0.00365" } }`, a decimal string;
  - recipe `"opening": { "extensions": { "customer.loyalty_boost": { "source": "field", "field": "loyalty_boost_percent" } } }`. `percent` sources work as they do for properties.

- [ ] **Step 1: Write failing tests:**
  1. A live configuration whose daily accrual uses `customer.loyalty_boost` is opened with `extensions.customer.loyalty_boost = "0.0365"`, a deposit of 10000 and an advance of one day. The accrual equals `10000 * 0.0365 / 365 = 1`. Mirror the shape of an existing open+advance test.
  2. The same after a save and restore through the service: apply a second advance in a separate preview/apply round trip. The accrual is still 1, which proves `insert_extension` runs after `load_state`.
  3. Opening that account without the extension returns an engine error (422 at the service level), not a panic.
  4. A presentation with `"extensions": { "customer.unknown": ... }` is rejected with `unknown_extension`.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement** in `accounts.rs`:

```rust
use transaction_rules::{per_account, Value as RuleValue};

/// Goal Saver's per-account loyalty input (PRODUCTS.md #4). The engine does not
/// serialize extensions, so the adapter stores them with the account and
/// re-inserts them on every restore.
#[derive(Debug, Clone)]
struct CustomerTier {
    loyalty_boost: Decimal,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
pub(crate) struct Extensions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    customer: Option<CustomerExtension>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
struct CustomerExtension {
    loyalty_boost: Decimal,
}

impl Extensions {
    fn attach(&self, core: &mut impl ExtensionTarget) { /* see below */ }
}
```

`LiveAccount` and `ForecastAccount` both have `insert_extension<T>(&mut self, T)`. Write a small private helper per account type rather than a trait if that is simpler: `fn attach_live(account: &mut LiveAccount, extensions: &Extensions)` and `fn attach_forecast(...)`. Each calls `account.insert_extension(CustomerTier { loyalty_boost })` when the customer extension is set.

In `build_runtime`, register the namespace on every runtime:

```rust
    builder = builder.namespace(
        per_account::<CustomerTier>("customer")
            .field("loyalty_boost", |tier: &CustomerTier| Ok(RuleValue::Num(tier.loyalty_boost))),
    );
```

Check the exact names `per_account`, `Value::Num` and `.namespace` against the catalog's #4 code and `transaction_rules` exports. The `Value` type may clash with `serde_json::Value`, so alias it.

`OpenInputs` gets `#[serde(default)] extensions: Extensions`. `StoredAccount` gets `#[serde(default, skip_serializing_if = ...)] extensions: Extensions`, so accounts stored before this change still load. Call attach:

- in `open`, immediately after `open_live`/`open` and before the opening transaction;
- after every `load_state`/`reopen` in `inspect`, `inspect_terms`, `preview` and any other restore.

Grep `load_state(` and `reopen(` in `engine/src/` (`terms.rs` too) and cover each one.

Recipe: add `extensions` to `Opening`, resolve each `Source` to a decimal string the way `properties` are, and emit it as `inputs.extensions.customer.loyalty_boost`. Validation: the only allowed key is `customer.loyalty_boost`; reject any other key with `unknown_extension`. Field references inside the source are validated like property sources. Do not add extensions to `Display` unless the resolver requires it to round-trip.

- [ ] **Step 4: Run** the full native suite, `bun run lint:api && bun run generate:api`, `bun test src` and `bun run build`. All must pass.

- [ ] **Step 5: Commit** with the message "Keep Goal Saver's loyalty boost as a per-account extension".

### Task 4: Product #1 Everyday checking

The full procedure below applies to every product task, here and in later plans.

**Files:**
- Create: `engine/src/tests/catalog/p01_everyday_checking.rs`, and declare `mod p01_everyday_checking;` in `catalog/mod.rs`
- Create: `engine/fixtures/catalog/01-everyday-checking.json`, `.presentation.json`, `.seed.json`
- Modify: `engine/src/seed.rs`. Append a bundle with `bundle!("catalog/01-everyday-checking.json", ["catalog/01-everyday-checking.seed.json"], "catalog/01-everyday-checking.presentation.json")`, and update the `BUNDLES` array length.
- Modify: `src/demo-catalog.ts`. Import the seed and append its id to `demoAccountIds`.
- Modify: `engine/src/tests/catalog/mod.rs`. Add a `SEEDED` row.
- Modify: `engine/src/tests/service.rs`. Add the seed to its `SEEDS` constant if tests there assume exactly the bundled seeds.

**Procedure (TDD):**

- [ ] **Step 1: Copy the catalog builder.** In `p01_everyday_checking.rs`, write `fn catalog() -> (AccountType, Vec<Calendar>)` whose body is PRODUCTS.md #1's builder code verbatim, down to and excluding `AccountTypeRuntime::builder`. It returns `(p, vec![us])`. Calendar defaults: where the catalog calls `.default_calendar("X")` or `.default_calendars([...])` on the runtime builder, construct those calendars with `Calendar::new("X", true)` instead. The adapter derives runtime defaults from `is_default`. Add a comment on that line saying so. Calendars that are only registered (`.calendar(x)`) keep `false`. Then write:

```rust
#[test]
fn fixture_matches_the_catalog() {
    let (product, calendars) = catalog();
    check_fixture("01-everyday-checking.json", product, calendars);
}
```

- [ ] **Step 2: Write the engine assertion.** Copy the doc-test body that starts at `let rt = ...`, with every `assert!`/`assert_eq!` kept exactly, into:

```rust
#[test]
fn the_catalog_scenario_holds_on_the_bundled_fixture() -> Result<(), transaction_rules::Error> {
    let rt = runtime("01-everyday-checking.json");
    // ...doc-test body from `let mut acc = rt.open_live(...)` to the last assertion, unchanged...
    Ok(())
}
```

Use `use super::{check_fixture, d, runtime}; use transaction_rules::*; use rust_decimal_macros::dec;`. If the doc-test defines `d` as a closure, use the harness `d`. If its builder registers host namespaces that are not in the fixture (only #17's `joint_cal`), build that runtime from `configuration_parts` + `AccountTypeRuntime::builder` with the namespace instead of `runtime()`.

- [ ] **Step 3: Run** `cargo test --locked --manifest-path engine/Cargo.toml p01`. Expected: FAIL, because the fixture is missing.

- [ ] **Step 4: Generate the fixture** with `UPDATE_CATALOG=1 cargo test --manifest-path engine/Cargo.toml p01 -- fixture_matches`. Then run step 3 again without the variable. Expected: both tests PASS. If the scenario test fails, the adapter path differs from the catalog's (for example calendar defaults), so fix the cause. Never change an assertion.

- [ ] **Step 5: Write the presentation document** `01-everyday-checking.presentation.json`, following `engine/fixtures/tiered-savings.presentation.json`:
  - `account_type.label` and a one-sentence `description` from the catalog's business overview;
  - labels for every position, property, date and external transaction type;
  - `accrual: true` on daily accrual types;
  - `opening`:
    - `modes` (live products: `["live"]` unless forecast also makes sense; instalment products: `["forecast"]`);
    - fields for the amounts and dates the catalog passes to `OpenParams` and the opening deposit or advance;
    - `properties`/`dates` bindings;
    - `opening_transaction`;
    - `calendars.default` with the calendars the catalog passes through `OpenParams::with_calendar(s)` (none for #1);
  - `overview.featured_positions` and `summary_position`;
  - `actions`: post actions for the external transaction types, `advance` ("Run day ends"), `override` (placement terms), and `property`/`date` actions where the catalog changes one;
  - `ledger.columns` as in savings, with `running:<summary position>`.

  Validate it by running the next step's seed test. A rejected document makes seeding fail with diagnostics.

- [ ] **Step 6: Write the seed** `01-everyday-checking.seed.json`:

```json
{
  "id": "everyday-checking",
  "label": "Everyday Checking",
  "product_revision": "everyday-checking-v1",
  "form": { "mode": "live", "opened_on": "2027-01-01", "currency": "USD", "values": { "initial_deposit": "10000" } },
  "actions": [
    { "kind": "override", "id": "so-sched", "from": "2027-01-15", "to": null, "change": { "type": "add_schedule", "definition": { "...": "the rent ScheduleType as JSON" } } },
    { "kind": "override", "id": "so-tx", "from": "2027-01-15", "to": null, "change": { "type": "add_scheduled_transaction", "name": "rent", "schedule": "account:rent", "timing": "StartOfDay", "transaction_type": "standing_order_out", "amount_expression": "min(6000, max(0, account.balance))" } },
    { "kind": "override", "id": "waive-feb", "from": "2027-02-01", "to": "2027-03-01", "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "monthly_fee" } },
    { "kind": "advance", "to": "2027-03-01" }
  ]
}
```

The example shows the intent. Derive the exact `change` JSON from `engine/src/overrides.rs` (`Override` serde: tag `type`, snake_case) and from how its tests write each kind. Field names such as `new_schedule` or `schedule` and the shape of `RuleKind` come from there. The seed must reproduce the catalog's outcome: the balance is 1.28 on 2027-03-01.

The general rule for every product: replay the doc-test's opening, postings, account rules and advances with seed actions (`post`, `advance`, `override`, `property`, `date`, `solve` with `fixed`, `forecast`). The seeded account's summary position must then equal a figure the doc-test asserts. If a doc-test step has no seed action, such as `calculate_payment_from` on a date other than the opening (#7, #9, #11, #12), stop the seed at the nearest assertable figure. Record that figure.

Add `("everyday-checking", "balance", "1.28")` to `SEEDED`. Use the exact string the API returns, which may carry trailing zeros, such as `"1.28"`.

- [ ] **Step 7: Bundle and run.** Append the bundle to `seed.rs` and the id to `src/demo-catalog.ts`. Then run the full native suite. Expected: PASS, including `every_bundle_seeds_its_expected_outcome`. Then run `bun test src && bun run build`.

- [ ] **Step 8: Commit** with the message "Add the everyday checking account from the catalog". Include the fixture, presentation, seed, test module, `seed.rs`, `demo-catalog.ts` and `Cargo.lock` if it changed.

### Task 5: Product #3 Certificate of deposit

The procedure is Task 4's, steps 1–8, with:
- slug `03-certificate-of-deposit`;
- module `p03_certificate_of_deposit`;
- seed id `certificate-of-deposit`;
- label "Certificate of Deposit".

PRODUCTS.md #3 shows early withdrawal and rollover through `AccountChange::Date`. Use the Task 2 `date` action in the seed for the rollover, plus a presentation action `{ "id": "rollover", "kind": "date", "date": "maturity", "label": "Roll over maturity" }`. The date name is whatever the catalog's date type is called. Commit with the message "Add the certificate of deposit from the catalog".

### Task 6: Product #4 Goal Saver

The procedure is Task 4's, with:
- slug `04-goal-saver`;
- module `p04_goal_saver`;
- seed id `goal-saver`;
- label "Goal Saver".

`catalog()` omits the `per_account` namespace and the `CustomerTier` struct, because they are runtime, not product. The scenario test uses `runtime(...)`, which registers the adapter's `customer` namespace. It replaces the catalog's `acc.insert_extension(CustomerTier { loyalty_boost: dec!(0.00365) })` with the adapter's equivalent. Expose a `#[cfg(test)] pub(crate) fn attach_customer_tier(account: &mut LiveAccount, loyalty_boost: Decimal)` from `accounts.rs` if the struct is private.

The presentation opening has a field `loyalty_boost_percent`, labelled "Loyalty boost", with unit percent and default `"0.365"`. It is bound with `"extensions": { "customer.loyalty_boost": { "source": "percent", "of": { "source": "field", "field": "loyalty_boost_percent" } } }`. The seed uses `0.365`, the January promo `Replace` rate as an override action (`type: rate`), and advances to 2027-02-01. Expected `SEEDED` row: `("goal-saver", "balance", "10047.11")`.

Commit with the message "Add the Goal Saver from the catalog with its loyalty extension".

### Task 7: Deposits in the browser

**Files:**
- Create: `e2e/catalog.spec.ts`
- Modify: `src/main.tsx` so the Accounts search also matches the product label (`record.type`)
- Modify: `e2e/fixtures.ts` only if a helper is needed

- [ ] **Step 1: Write the failing test:**

```ts
import { expect, resetWorkspace, test } from './fixtures';

// One row per seeded catalog account: what its overview must show after the seed scenario.
export const catalogAccounts: { label: string; product: string; figure: string }[] = [
  { label: 'Everyday Checking', product: 'Everyday checking', figure: '1.28' },
  { label: 'Certificate of Deposit', product: '<label from 03 presentation>', figure: '<SEEDED amount>' },
  { label: 'Goal Saver', product: '<label from 04 presentation>', figure: '10,047.11' },
];

test('each catalog account opens on its catalog outcome', async ({ page }) => {
  await resetWorkspace(page);
  for (const account of catalogAccounts) {
    await page.goto('#/accounts');
    await page.getByRole('searchbox', { name: 'Search accounts' }).fill(account.product);
    await page.getByRole('link', { name: 'Open ' + account.label }).click();
    await expect(page.getByRole('heading', { name: account.label })).toBeVisible();
    await expect(page.locator('main')).toContainText(account.figure);
  }
});
```

Fill in the placeholders from the presentation documents and `SEEDED`, formatted as the overview formats them (thousands separators). Check how `e2e/presentation.spec.ts` reads the summary figure and use the same locator if it is more precise than `main`.

- [ ] **Step 2: Run.** Expected: FAIL, because the search does not match the product label.

- [ ] **Step 3: Implement** in `src/main.tsx`'s `Accounts`:

```ts
    (record.label + ' ' + record.id + ' ' + record.type).toLowerCase().includes(query.trim().toLowerCase()));
```

Also update the placeholder to "Search by account, product or ID".

- [ ] **Step 4: Run** `bun run build:engine && bunx playwright test --project chromium`. Everything must pass, the existing specs included.

- [ ] **Step 5: Commit** with the message "Check the deposit catalog accounts in the browser".
