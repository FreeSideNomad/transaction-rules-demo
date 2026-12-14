# Account Type Configuration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Account Type revision carries a presentation document that drives the opening form, the opening recipe (derived properties, opening transaction, follow-up steps), and the labels and layout of the shared account screens, with engine names as the fallback.

**Architecture:** A pure Rust module `engine/src/presentation/` parses, validates, resolves (fallback) and expands the document. The service stores it in a new `account_types.presentation` column, returns the resolved `display` with every Account Type, and turns a submitted opening form into engine `OpenInputs` plus follow-up actions run inside the existing opening preview. React renders only from `display`.

**Tech Stack:** Rust 2024, transaction-rules =0.3.1, rust_decimal 1.43, jiff 1.1 (already in `Cargo.lock` through the engine), serde_path_to_error 0.1, axum 0.8, rusqlite 0.44, OpenAPI 3.1 with openapi-typescript 7 and openapi-fetch 0.17, React 19, Bun 1.3.10, Vite 7, Playwright 1.66.

Spec: [2026-12-14-account-type-configuration-design.md](../specs/2026-12-14-account-type-configuration-design.md)

**Precondition:** Tasks 1–9 of the [SQLite REST backend plan](2026-12-14-sqlite-rest-backend.md) are on `main`. This plan names the interfaces that plan produces (`AccountTypeRecord`, `NewAccountType`, `AccountTypes`, `Service`, `ApiError`, `ROUTES`, `engine_call`, `seed.rs`, `api/openapi.yaml`, `src/account-api.ts`). Before Task 1, read `engine/src/repo/mod.rs`, `engine/src/repo/sqlite.rs`, `engine/src/service.rs`, `engine/src/seed.rs`, `engine/src/api_error.rs` and `engine/src/router.rs` on `main`. Where a landed name differs from the one used here, use the landed name and keep the behaviour described here.

## Global Constraints

- `transaction-rules = "=0.3.1"` and `wasm-bindgen = "=0.2.130"` stay pinned. The engine never reads the presentation document.
- REST paths live under `api/v1/`. Error bodies are `{ "code": string, "detail": string }`, now with an optional `diagnostics` array. Every response sets `Cache-Control: no-store`.
- Use only the SQL that SQLite and PostgreSQL share. No JSON1 functions in queries.
- Demo account ids `tiered-savings` and `fixed-mortgage` and revisions `tiered-savings-v2` and `fixed-mortgage-v1` stay stable. Upgrading must not delete accounts the user opened.
- `presentation_version` is `1`. Unknown keys in the document are rejected.
- Decimals and dates cross every boundary as strings. Decimal arithmetic uses `rust_decimal`; date arithmetic uses `jiff::civil::Date` (the engine's `Date`).
- An Account Type without a document opens and renders exactly as today.
- Push each verified task to `main` (`git fetch origin && git rebase origin/main`, then `git push origin HEAD:main`). Tasks 1–7 change no served behaviour visible to users except new optional API fields; Tasks 8–9 change the UI and need a deployed check. The `overrides-release` session also edits `src/components/configured-accounts.tsx`: rebase before Tasks 8 and 9 and keep its changes.

## File Structure

| Path | Responsibility |
|---|---|
| `engine/src/presentation/mod.rs` | Module wiring, `Diagnostic`, `EngineNames`, `display_name` |
| `engine/src/presentation/model.rs` | Serde types for the authored document and the resolved `Display` |
| `engine/src/presentation/validate.rs` | `validate(document, names) -> Result<Presentation, Vec<Diagnostic>>` |
| `engine/src/presentation/resolve.rs` | `resolve(presentation, names) -> Display` (fallback) |
| `engine/src/presentation/recipe.rs` | `OpeningForm`, `expand(display, form) -> Result<Expansion, Vec<Diagnostic>>` |
| `engine/src/presentation/tests.rs` | Pure unit tests for the four files above |
| `engine/fixtures/mortgage.presentation.json`, `engine/fixtures/tiered-savings.presentation.json` | Bundled documents |
| `engine/fixtures/mortgage.seed.json`, `engine/fixtures/tiered-savings.seed.json` | Seeds switched to `form` |
| `engine/migrations/0002_account_type_presentation.sql` | `presentation` column |
| `engine/src/repo/{mod,sqlite,contract}.rs` | Record field, `backfill_presentation`, contract cases |
| `engine/src/{service,seed,api_error,router}.rs` | Publish, validate, form opening, seeding, diagnostics |
| `engine/src/tests/{service,conformance}.rs` | Service and contract tests |
| `api/openapi.yaml` (+ generated `api/openapi.json`, `src/api/schema.d.ts`) | New schemas and request shapes |
| `src/lib/presentation.ts` | Label lookup and unit formatting from `display` |
| `src/components/opening-form.tsx` | Opening form rendered from `display.opening` |
| `src/components/account-actions.tsx` | Action buttons and action editor fields from `display.actions` |
| `src/components/configured-accounts.tsx` | Uses the two components above; overview, ledger and schedule from `display` |
| `src/main.tsx`, `src/demo-catalog.ts` | Account list summary position; seed type |
| `e2e/presentation.spec.ts` | Browser acceptance for this release |

---

### Task 1: Presentation model, fixtures and engine names

**Files:**
- Create: `engine/src/presentation/mod.rs`, `engine/src/presentation/model.rs`, `engine/src/presentation/tests.rs`, `engine/fixtures/mortgage.presentation.json`, `engine/fixtures/tiered-savings.presentation.json`
- Modify: `engine/src/lib.rs` (add `pub mod presentation;`), `engine/Cargo.toml`

**Interfaces (produced, exact):**

```rust
// engine/src/presentation/mod.rs
pub mod model; pub mod validate; pub mod resolve; pub mod recipe;
#[cfg(test)] mod tests;
pub use model::*;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Diagnostic { pub path: String, pub code: String, pub message: String }
impl Diagnostic { pub fn new(path: impl Into<String>, code: &str, message: impl Into<String>) -> Self }

/// Names the document may reference, taken from the engine descriptor and the configuration.
#[derive(Debug, Clone, PartialEq)]
pub struct EngineNames {
    pub name: String,
    pub positions: Vec<String>, pub properties: Vec<String>, pub dates: Vec<String>,
    pub transaction_types: Vec<String>,          // every type in the configuration, engine order
    pub external_transaction_types: Vec<String>, // descriptor.transactionTypes
    pub modes: Vec<Mode>,
    pub instalments: bool,
}
impl EngineNames { pub fn new(configuration: &serde_json::Value, descriptor: &serde_json::Value) -> Self }

/// Rust port of displayModelName: "interestAccrued" -> "Interest Accrued", "end_date" -> "End date".
pub fn display_name(name: &str) -> String
```

- [x] **Step 1: Add dependencies.** In `engine/Cargo.toml` `[dependencies]` add `jiff = "1.1"` (must resolve to the `1.1.1` already locked; run `cargo tree -i jiff --manifest-path engine/Cargo.toml` and confirm one version) and `serde_path_to_error = "0.1"`.

- [x] **Step 2: Write the two fixtures.** Copy the mortgage and savings examples from the spec's *The presentation document* section verbatim into `engine/fixtures/mortgage.presentation.json` and `engine/fixtures/tiered-savings.presentation.json`.

- [x] **Step 3: Write failing tests** in `engine/src/presentation/tests.rs`:

```rust
use super::*;
use serde_json::{json, Value};

const MORTGAGE: &str = include_str!("../../fixtures/mortgage.presentation.json");
const SAVINGS: &str = include_str!("../../fixtures/tiered-savings.presentation.json");

#[test]
fn bundled_documents_parse() {
    let m: Presentation = serde_json::from_str(MORTGAGE).unwrap();
    assert_eq!(m.presentation_version, 1);
    assert_eq!(m.opening.as_ref().unwrap().steps.len(), 1);
    let s: Presentation = serde_json::from_str(SAVINGS).unwrap();
    assert!(s.opening.as_ref().unwrap().opening_transaction.is_some());
}

#[test]
fn unknown_keys_are_rejected() {
    let doc = json!({ "presentation_version": 1, "positions": { "balance": { "lable": "Balance" } } });
    assert!(serde_json::from_value::<Presentation>(doc).is_err());
    let source = json!({ "source": "fixed", "value": "0", "extra": 1 });
    assert!(serde_json::from_value::<Source>(source).is_err());
}

#[test]
fn display_names_match_the_typescript_helper() {
    assert_eq!(display_name("interestAccrued"), "Interest Accrued");
    assert_eq!(display_name("end_date"), "End date");
    assert_eq!(display_name("interest_capitalized"), "Interest capitalized");
    assert_eq!(display_name("balance"), "Balance");
}

pub(crate) fn mortgage_names() -> EngineNames {
    let configuration: Value = serde_json::from_str(include_str!("../../fixtures/mortgage.json")).unwrap();
    let descriptor = crate::engine_call(json!({ "operation": "describe_account_type", "configuration": configuration })).unwrap();
    EngineNames::new(&configuration, &descriptor)
}

pub(crate) fn savings_names() -> EngineNames {
    let configuration: Value = serde_json::from_str(include_str!("../../fixtures/tiered-savings-v2.json")).unwrap();
    let descriptor = crate::engine_call(json!({ "operation": "describe_account_type", "configuration": configuration })).unwrap();
    EngineNames::new(&configuration, &descriptor)
}

#[test]
fn engine_names_come_from_descriptor_and_configuration() {
    let m = mortgage_names();
    assert_eq!(m.properties, ["advance", "payment"]);
    assert_eq!(m.transaction_types, ["interestAccrued", "interestCapitalized", "redemption", "advance"]);
    assert!(m.external_transaction_types.is_empty());
    assert_eq!(m.modes, [Mode::Forecast]);
    assert!(m.instalments);
    let s = savings_names();
    assert_eq!(s.external_transaction_types, ["deposit", "withdrawal"]);
    assert_eq!(s.modes, [Mode::Live, Mode::Forecast]);
}
```

  If the landed `engine_call` request for describing uses a different `operation` string, use the one `Service::validate_type` sends.

- [x] **Step 4: Run** `cargo test --manifest-path engine/Cargo.toml presentation`. Expected: compile failure (module missing).

- [x] **Step 5: Implement `model.rs`.** Every struct has `#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]` and `#[serde(deny_unknown_fields)]`; every optional field has `#[serde(default, skip_serializing_if = "Option::is_none")]` (or `Vec::is_empty` / `BTreeMap::is_empty`).

```rust
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum Mode { Live, Forecast }
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum Unit { Currency, Rate, Percent, Number, Years, Months, Days }
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum FieldType { Decimal, Integer, Date, Choice }
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum ActionKind { Post, Advance, Forecast, Solve, Property, Override }
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum Placement { Header, Terms }
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum Origin { External, Engine, Adjustment }
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")] pub enum Convert { Percent }

pub struct Presentation {
    pub presentation_version: u32,
    pub account_type: Option<Label>,
    pub positions: BTreeMap<String, Label>,
    pub properties: BTreeMap<String, Label>,
    pub dates: BTreeMap<String, Label>,
    pub transaction_types: BTreeMap<String, TransactionLabel>,
    pub opening: Option<Opening>,
    pub overview: Option<Overview>,
    pub actions: Option<Vec<ActionSpec>>,
    pub ledger: Option<Ledger>,
    pub schedule: Option<Schedule>,
}
pub struct Label { pub label: Option<String>, pub description: Option<String>, pub unit: Option<Unit> }
pub struct TransactionLabel { pub label: Option<String>, pub description: Option<String>, pub accrual: Option<bool> }

pub struct Opening {
    pub modes: Option<Vec<Mode>>,
    pub currency: Option<CurrencySpec>,
    pub opened_on_default: Option<String>,          // "today" or YYYY-MM-DD
    pub fields: Vec<Field>,
    pub layout: Vec<Group>,
    pub properties: BTreeMap<String, Source>,
    pub dates: BTreeMap<String, Source>,
    pub opening_transaction: Option<OpeningTransaction>,
    pub steps: Vec<Step>,
}
pub struct CurrencySpec { pub default: Option<String>, pub fixed: Option<String> }
pub struct Field {
    pub id: String, pub label: String,
    #[serde(rename = "type")] pub kind: FieldType,
    pub unit: Option<Unit>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")] pub required: bool,
    pub default: Option<String>, pub fixed: Option<String>,
    pub min: Option<String>, pub max: Option<String>, pub help: Option<String>,
    pub options: Vec<ChoiceOption>,
    /// Set only in `Display`; an authored document containing it is rejected.
    #[serde(default, skip_deserializing, skip_serializing_if = "Vec::is_empty")] pub modes: Vec<Mode>,
}
pub struct ChoiceOption { pub value: String, pub label: String }
pub struct Group { pub title: Option<String>, pub fields: Vec<String> }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "source", rename_all = "snake_case", deny_unknown_fields)]
pub enum Source {
    Field { field: String },
    Fixed { value: String },
    OpenedOn {},
    DateOffset { from: Box<Source>,
                 #[serde(default, skip_serializing_if = "Option::is_none")] years: Option<Box<Source>>,
                 #[serde(default, skip_serializing_if = "Option::is_none")] months: Option<Box<Source>>,
                 #[serde(default, skip_serializing_if = "Option::is_none")] days: Option<Box<Source>> },
    Percent { of: Box<Source> },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)] pub enum TypeRef { Name(String), Source(Source) }
pub struct OpeningTransaction { pub transaction_type: TypeRef, pub amount: Source }
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Step { Solve { from: Source, adjust_final: bool }, Advance { to: Source } }

pub struct Overview { pub featured_positions: Option<Vec<String>>, pub summary_position: Option<String>, pub chart: Option<Chart> }
pub struct Chart { pub series: Vec<Series> }
pub struct Series { pub position: String, pub label: Option<String> }

pub struct ActionSpec {
    pub id: String, pub kind: ActionKind, pub label: Option<String>, pub placement: Option<Placement>,
    pub transaction_type: Option<String>, pub property: Option<String>,
    pub inputs: BTreeMap<String, ActionInput>,   // keys: amount, value_date, to, from, value
}
pub struct ActionInput {
    pub label: Option<String>, pub help: Option<String>,
    pub default: Option<String>,                 // literal, "business_date", "opened_on", "as_of"
    #[serde(rename = "type")] pub kind: Option<FieldType>,
    pub unit: Option<Unit>, pub convert: Option<Convert>,
}
pub struct Ledger { pub columns: Option<Vec<String>>, pub default_filters: Option<LedgerFilters> }
pub struct LedgerFilters { pub origins: Vec<Origin>, pub show_accruals: bool }
pub struct Schedule { pub columns: Option<Vec<String>>, pub fixable: Option<bool> }

// ---- resolved document returned to clients ----
pub struct NamedLabel { pub name: String, pub label: String, pub description: Option<String>, pub unit: Option<Unit> }
pub struct NamedTransaction { pub name: String, pub label: String, pub description: Option<String>, pub accrual: bool, pub external: bool }
pub struct Display {
    pub account_type: NamedLabel,                // name = engine type name
    pub positions: Vec<NamedLabel>, pub properties: Vec<NamedLabel>, pub dates: Vec<NamedLabel>,
    pub transaction_types: Vec<NamedTransaction>,
    pub opening: DisplayOpening,
    pub overview: DisplayOverview,
    pub actions: Vec<DisplayAction>,
    pub ledger: DisplayLedger,
    pub schedule: DisplaySchedule,
}
pub struct DisplayOpening {
    pub modes: Vec<Mode>, pub currency_default: String, pub currency_fixed: Option<String>,
    pub opened_on_default: Option<String>,
    pub fields: Vec<Field>,                      // every field has a non-empty `modes`
    pub layout: Vec<Group>,                      // covers every field exactly once
    pub properties: BTreeMap<String, Source>, pub dates: BTreeMap<String, Source>,
    pub opening_transaction: Option<OpeningTransaction>, pub steps: Vec<Step>,
}
pub struct DisplayOverview { pub featured_positions: Vec<String>, pub summary_position: String, pub chart: Option<Chart> }
pub struct DisplayAction {
    pub id: String, pub kind: ActionKind, pub label: String, pub placement: Placement,
    pub modes: Vec<Mode>, pub transaction_type: Option<String>, pub property: Option<String>,
    pub inputs: BTreeMap<String, ActionInput>,
}
pub struct DisplayLedger { pub columns: Vec<String>, pub default_filters: LedgerFilters }
pub struct DisplaySchedule { pub columns: Vec<String>, pub fixable: bool }
```

  The `Display*` and `Named*` structs do not need `deny_unknown_fields`, only `Serialize`.

- [x] **Step 6: Implement `mod.rs`.** `EngineNames::new` reads `descriptor["name"|"positions"|"properties"|"dates"|"transactionTypes"|"modes"]` and `descriptor["capabilities"]["instalments"]`, and `configuration["transaction_types"][*]["name"]` (if the configuration nests the type under `product`, read `configuration["product"]["transaction_types"]`). `display_name` reproduces `displayModelName` in `src/components/configured-accounts.tsx` exactly: insert a space between a lowercase letter or digit and a following uppercase letter, replace every `_` with a space, and uppercase the first character. It changes no other case, so `interestAccrued` becomes `Interest Accrued` and `interest_capitalized` becomes `Interest capitalized`. Create empty `validate.rs`, `resolve.rs`, `recipe.rs` files so the module compiles.

- [x] **Step 7: Run** `cargo test --manifest-path engine/Cargo.toml presentation`. Expected: PASS.

- [x] **Step 8: Commit** "Model the Account Type presentation document", rebase, push.

### Task 2: Validation against the engine names

**Files:** Modify `engine/src/presentation/validate.rs`, `engine/src/presentation/tests.rs`.

**Interfaces:**
- Consumes: `Presentation`, `EngineNames`, `Diagnostic` (Task 1).
- Produces: `pub fn validate(document: &serde_json::Value, names: &EngineNames) -> Result<Presentation, Vec<Diagnostic>>`.

- [x] **Step 1: Write failing tests.** Add a helper and one test per row of the spec's validation table:

```rust
use super::validate::validate;

fn codes(doc: Value, names: &EngineNames) -> Vec<(String, String)> {
    validate(&doc, names).unwrap_err().into_iter().map(|d| (d.path, d.code)).collect()
}

#[test]
fn bundled_documents_validate() {
    validate(&serde_json::from_str(MORTGAGE).unwrap(), &mortgage_names()).unwrap();
    validate(&serde_json::from_str(SAVINGS).unwrap(), &savings_names()).unwrap();
}

#[test]
fn version_is_required() {
    assert_eq!(codes(json!({}), &savings_names()), [("/presentation_version".into(), "unsupported_version".into())]);
    assert_eq!(codes(json!({"presentation_version": 2}), &savings_names())[0].1, "unsupported_version");
}

#[test]
fn shape_errors_carry_a_pointer() {
    let found = codes(json!({"presentation_version": 1, "positions": {"balance": {"lable": "B"}}}), &savings_names());
    assert_eq!(found[0].1, "invalid_shape");
    assert!(found[0].0.starts_with("/positions/balance"), "{found:?}");
}

#[test]
fn unknown_names_are_reported_together() {
    let found = codes(json!({"presentation_version": 1,
        "positions": {"balanse": {"label": "B"}},
        "transaction_types": {"refund": {"label": "R"}},
        "opening": {"properties": {"advanse": {"source": "fixed", "value": "0"}}, "dates": {"start": {"source": "opened_on"}}}
    }), &mortgage_names());
    assert!(found.contains(&("/positions/balanse".into(), "unknown_position".into())));
    assert!(found.contains(&("/transaction_types/refund".into(), "unknown_transaction_type".into())));
    assert!(found.contains(&("/opening/properties/advanse".into(), "unknown_property".into())));
    assert!(found.contains(&("/opening/dates/start".into(), "unknown_date".into())));
}

#[test]
fn field_rules() {
    let field = |id: &str| json!({"id": id, "label": "L", "type": "decimal"});
    let found = codes(json!({"presentation_version": 1, "opening": {
        "fields": [field("a"), field("a"), field("property:x"), field("unused")],
        "layout": [{"fields": ["a", "missing"]}, {"fields": ["a"]}],
        "properties": {"margin": {"source": "field", "field": "a"}}
    }}), &savings_names());
    for path in ["/opening/fields/1/id", "/opening/fields/2/id", "/opening/fields/3", "/opening/layout/0/fields/1", "/opening/layout/1/fields/0"] {
        assert!(found.contains(&(path.into(), "invalid_field".into())), "{path} {found:?}");
    }
}

#[test]
fn source_rules() {
    let found = codes(json!({"presentation_version": 1, "opening": {
        "fields": [{"id": "d", "label": "D", "type": "date"}],
        "properties": {"advance": {"source": "field", "field": "d"}, "payment": {"source": "field", "field": "nope"}},
        "dates": {"end_date": {"source": "fixed", "value": "12"}}
    }}), &mortgage_names());
    assert!(found.contains(&("/opening/properties/advance".into(), "invalid_source".into())));
    assert!(found.contains(&("/opening/properties/payment/field".into(), "invalid_source".into())));
    assert!(found.contains(&("/opening/dates/end_date".into(), "invalid_source".into())));
}

#[test]
fn modes_and_actions() {
    let found = codes(json!({"presentation_version": 1,
        "opening": {"modes": ["live"],
            "fields": [{"id": "amt", "label": "A", "type": "decimal"}],
            "opening_transaction": {"transaction_type": "redemption", "amount": {"source": "field", "field": "amt"}},
            "steps": [{"kind": "advance", "to": {"source": "opened_on"}}]},
        "actions": [{"id": "p", "kind": "post", "transaction_type": "redemption"}, {"id": "p", "kind": "solve", "placement": "terms"}]
    }), &mortgage_names());
    assert!(found.contains(&("/opening/modes/0".into(), "mode_unavailable".into())));
    assert!(found.contains(&("/opening/opening_transaction/transaction_type".into(), "transaction_not_external".into())));
    assert!(found.contains(&("/actions/0/transaction_type".into(), "transaction_not_external".into())));
    assert!(found.contains(&("/actions/1/id".into(), "invalid_action".into())));
}

#[test]
fn solve_needs_instalments() {
    let found = codes(json!({"presentation_version": 1, "opening": {"steps": [{"kind": "solve", "from": {"source": "opened_on"}, "adjust_final": true}]}}), &savings_names());
    assert_eq!(found, [("/opening/steps/0".into(), "action_unavailable".into())]);
}

#[test]
fn columns_and_values() {
    let found = codes(json!({"presentation_version": 1,
        "opening": {"fields": [{"id": "t", "label": "T", "type": "integer", "min": "5", "max": "1", "default": "2.5"}],
                    "properties": {"margin": {"source": "field", "field": "t"}}},
        "ledger": {"columns": ["value_date", "running:nope", "colour"]},
        "schedule": {"columns": ["due_date", "interest"]}
    }), &savings_names());
    assert!(found.contains(&("/ledger/columns/1".into(), "invalid_column".into())));
    assert!(found.contains(&("/ledger/columns/2".into(), "invalid_column".into())));
    assert!(found.contains(&("/schedule/columns/1".into(), "invalid_column".into())));
    assert!(found.contains(&("/opening/fields/0/max".into(), "invalid_value".into())));
    assert!(found.contains(&("/opening/fields/0/default".into(), "invalid_value".into())));
}
```

- [x] **Step 2: Run** `cargo test --manifest-path engine/Cargo.toml presentation`. Expected: FAIL (validate missing).

- [x] **Step 3: Implement `validate`.**
  1. If `document["presentation_version"]` is not the number `1`, return `[Diagnostic("/presentation_version", "unsupported_version", "Use presentation_version 1.")]`.
  2. Parse with `serde_path_to_error::deserialize::<_, Presentation>(document)`. On error, convert the path to a JSON Pointer (`.` and `[n]` segments become `/name` and `/n`; use `error.path().iter()` and match `Segment::Map { key }`, `Segment::Seq { index }`, `Segment::Enum { variant }` → skip, `Segment::Unknown` → stop) and append the unknown field name when the message is `unknown field \`x\``. Return one `invalid_shape` diagnostic with `error.inner().to_string()` as the message.
  3. Run every check below into one `Vec<Diagnostic>` and return `Err` if non-empty. Messages are full sentences naming the engine type (`format!("{x} is not a position of {}.", names.name)`).
  - Label maps: each key must be in the matching `names` list (`unknown_position`, `unknown_property`, `unknown_date`, `unknown_transaction_type` at `/<section>/<key>`).
  - Opening `modes` (default `names.modes`): each must be in `names.modes`, else `mode_unavailable` at `/opening/modes/<i>`.
  - Fields: an id seen before → `invalid_field` at `/opening/fields/<i>/id`; an id starting with `property:`, `date:` or `opening:` → `invalid_field` at the same path; a `choice` field without options → `invalid_field` at `/opening/fields/<i>/options`; a field no source references (properties, dates, opening transaction amount and type, steps, recursively inside `date_offset` and `percent`) → `invalid_field` at `/opening/fields/<i>`.
  - Layout: unknown id → `invalid_field` at `/opening/layout/<g>/fields/<j>`; an id already placed → same code at that path.
  - Sources, via `fn check_source(source, want: Kind, path, fields, out)` where `Kind` is `Decimal`, `Integer` or `Date`. `field` with an unknown id → `invalid_source` at `<path>/field`. A field whose type does not fit the wanted kind (decimal and integer fields fit `Decimal`; integer fits `Integer`; date fits `Date`; choice fits nothing here) → `invalid_source` at `<path>`. `fixed` whose value does not parse as the kind → `invalid_source` at `<path>`. `opened_on` fits only `Date`. `date_offset` fits only `Date`; check `from` as `Date` and each offset as `Integer` at `<path>/years` etc. `percent` fits only `Decimal`; check `of` as `Decimal`. Property bindings are `Decimal`; date bindings are `Date`; key checks come first, so an unknown key is not also checked.
  - Opening transaction: `transaction_type` `Name(n)` must be in `external_transaction_types` (`transaction_not_external` at `/opening/opening_transaction/transaction_type`); `Source(Source::Field{field})` must reference a `choice` field whose option values are all external (`invalid_source`, or `transaction_not_external` at `/opening/fields/<i>/options/<k>`); any other source → `invalid_source`. `amount` is `Decimal`. If `live` is not among the offered modes → `action_unavailable` at `/opening/opening_transaction`.
  - Steps: `solve` requires `names.instalments` and `forecast` offered; `advance` requires `live` offered; else `action_unavailable` at `/opening/steps/<i>`. Check `from`/`to` as `Date`.
  - Overview: each featured position and `summary_position` and series position must be a position (`unknown_position`).
  - Actions: duplicate `id` → `invalid_action` at `/actions/<i>/id`. A kind with no offered mode supporting it → `action_unavailable` at `/actions/<i>` (live: `post`, `advance`, `property`, `override`; forecast: `forecast`, `override`, and `solve` only with instalments). `post` with `transaction_type` not external → `transaction_not_external` at `/actions/<i>/transaction_type`; `transaction_type` on another kind → `invalid_action`. `property` with an unknown `property` → `unknown_property`; `property` on another kind → `invalid_action`. Input keys allowed per kind: post `amount`, `value_date`; advance and forecast `to`; solve `from`; property `from`, `value`; override none. Others → `invalid_action` at `/actions/<i>/inputs/<key>`.
  - Ledger columns must be one of `value_date`, `action_date`, `transaction_type`, `origin`, `amount`, or `running:<position>`; schedule columns one of `due_date`, `status`, `amount`. Else `invalid_column` at `/<section>/columns/<i>`.
  - Field values: for `decimal`, `default`, `fixed`, `min`, `max` must parse as `rust_decimal::Decimal`; for `integer`, as a decimal with no fraction; for `date`, as `jiff::civil::Date`; for `choice`, `default`/`fixed` must be an option value. `min > max` → `invalid_value` at `/opening/fields/<i>/max`. `opened_on_default` must be `today` or a date (`invalid_value` at `/opening/opened_on_default`). Currency codes (`default`, `fixed`) must be three ASCII uppercase letters.

- [x] **Step 4: Run** the tests. Expected: PASS.

- [x] **Step 5: Commit** "Validate presentation documents against the engine descriptor", rebase, push.

### Task 3: Fallback resolution (`display`)

**Files:** Modify `engine/src/presentation/resolve.rs`, `engine/src/presentation/tests.rs`.

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `pub fn resolve(presentation: Option<&Presentation>, names: &EngineNames) -> Display`.

- [x] **Step 1: Write failing tests:**

```rust
use super::resolve::resolve;

#[test]
fn fallback_reproduces_todays_opening_form() {
    let d = resolve(None, &savings_names());
    assert_eq!(d.account_type.label, "Tiered savings");
    assert_eq!(d.opening.modes, [Mode::Live, Mode::Forecast]);
    assert_eq!(d.opening.currency_default, "USD");
    let ids: Vec<_> = d.opening.fields.iter().map(|f| f.id.as_str()).collect();
    assert_eq!(ids, ["property:margin", "opening:transaction_type", "opening:amount"]);
    assert!(d.opening.fields[0].required);
    assert_eq!(d.opening.fields[0].modes, [Mode::Live, Mode::Forecast]);
    assert_eq!(d.opening.fields[1].modes, [Mode::Live]);
    assert_eq!(d.opening.fields[1].options.iter().map(|o| o.value.as_str()).collect::<Vec<_>>(), ["deposit", "withdrawal"]);
    assert_eq!(d.opening.layout.len(), 1);
    assert_eq!(d.overview.summary_position, "balance");
    assert_eq!(d.overview.featured_positions, ["balance", "accrued"]);
    let actions: Vec<_> = d.actions.iter().map(|a| (a.id.as_str(), a.placement)).collect();
    assert_eq!(actions, [("post", Placement::Header), ("advance", Placement::Header), ("forecast", Placement::Header),
                         ("property", Placement::Terms), ("override", Placement::Terms)]);
    assert_eq!(d.ledger.columns, ["value_date", "action_date", "transaction_type", "origin", "amount"]);
    assert!(d.ledger.default_filters.show_accruals);
    assert!(!d.schedule.fixable);
}

#[test]
fn fallback_dates_are_optional_fields() {
    let d = resolve(None, &mortgage_names());
    let end = d.opening.fields.iter().find(|f| f.id == "date:end_date").unwrap();
    assert_eq!(end.kind, FieldType::Date);
    assert!(!end.required);
    assert!(d.opening.fields.iter().all(|f| !f.id.starts_with("opening:")), "mortgage has no live mode");
    assert!(d.actions.iter().any(|a| a.kind == ActionKind::Solve));
    assert!(d.schedule.fixable);
}

#[test]
fn document_labels_and_recipe_win() {
    let p: Presentation = serde_json::from_str(MORTGAGE).unwrap();
    let d = resolve(Some(&p), &mortgage_names());
    assert_eq!(d.account_type.label, "Fixed-rate mortgage");
    assert_eq!(d.positions[0].label, "Outstanding principal");
    let accrued = d.transaction_types.iter().find(|t| t.name == "interestAccrued").unwrap();
    assert!(accrued.accrual && !accrued.external);
    let ids: Vec<_> = d.opening.fields.iter().map(|f| f.id.as_str()).collect();
    assert_eq!(ids, ["loan_amount", "term_years"], "all properties and dates are bound");
    assert_eq!(d.opening.fields[0].modes, [Mode::Forecast]);
    assert_eq!(d.actions[0].label, "Run forecast");
}

#[test]
fn opening_transaction_fields_are_live_only() {
    let p: Presentation = serde_json::from_str(SAVINGS).unwrap();
    let d = resolve(Some(&p), &savings_names());
    let modes = |id: &str| d.opening.fields.iter().find(|f| f.id == id).unwrap().modes.clone();
    assert_eq!(modes("initial_deposit"), [Mode::Live]);
    assert_eq!(modes("margin_percent"), [Mode::Live, Mode::Forecast]);
}
```

- [x] **Step 2: Run.** Expected: FAIL.

- [x] **Step 3: Implement `resolve`** (`p = presentation.cloned().unwrap_or_default()`, so derive `Default` on `Presentation` and `Opening`):
  - Labels: for each engine name in engine order, take the document entry's `label` or `display_name(name)`, plus `description`/`unit`. Transaction types also get `accrual` (default `false`) and `external` (`names.external_transaction_types.contains`). `account_type.name = names.name`.
  - Opening: `modes` = document modes or `names.modes`; `currency_default` = `currency.default` or `"USD"`; `currency_fixed` as authored. Fields = authored fields, then for each unbound property a field `{id: "property:<name>", label: <property label>, type: decimal, unit: <property unit>, required: true}` with a `Field` source added to `properties`, then for each unbound date `{id: "date:<name>", type: date, required: false}` with a `Field` source added to `dates`. If no `opening_transaction` is authored, `Live` is offered and `external_transaction_types` is non-empty, add `{id: "opening:transaction_type", label: "Opening transaction", type: choice, options: one per external type with its resolved label}` and `{id: "opening:amount", label: "Opening amount", type: decimal, unit: currency}`, and set `opening_transaction = {transaction_type: Source(Field opening:transaction_type), amount: Field opening:amount}`.
  - Field modes: a field gets every offered mode if any property or date source references it; otherwise `Live` if the opening transaction or an `advance` step references it; plus `Forecast` if a `solve` step references it. Keep offered-mode order.
  - Layout: authored groups, then one untitled group with every field not yet placed (omit the group if empty).
  - Overview: `featured_positions` or all positions; `summary_position` or the first featured; chart as authored.
  - Actions: authored list, each with `label` defaulting to the kind's default label (`post` "Post transaction", `advance` "Run day ends", `forecast` "Run forecast", `solve` "Solve instalments", `property` "Set dated property", `override` "Account override"), `placement` defaulting to `Terms` for `property` and `override` and `Header` otherwise, and `modes` = offered modes supporting the kind. Without authored actions, use ids equal to the kind names in this order: `post` (only if external types exist), `advance`, `forecast`, `solve` (only with instalments), `property` (only if properties exist), `override`; drop any whose `modes` is empty.
  - Ledger: columns or `["value_date", "action_date", "transaction_type", "origin", "amount"]`; filters or `{origins: [External, Engine, Adjustment], show_accruals: true}`.
  - Schedule: columns or `["due_date", "status", "amount"]`; `fixable` or `names.instalments`, and always `false` when `!names.instalments`.

- [x] **Step 4: Run** the tests. Expected: PASS.

- [x] **Step 5: Commit** "Resolve presentation documents with engine-name fallbacks", rebase, push.

### Task 4: Opening recipe expansion

**Files:** Modify `engine/src/presentation/recipe.rs`, `engine/src/presentation/tests.rs`.

**Interfaces:**
- Consumes: `Display`, `Source`, `Step` (Tasks 1, 3).
- Produces:

```rust
#[derive(Debug, Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct OpeningForm {
    #[serde(default, skip_serializing_if = "Option::is_none")] pub mode: Option<Mode>,
    pub opened_on: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub currency: Option<String>,
    #[serde(default)] pub values: std::collections::BTreeMap<String, String>,
}
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Expansion { pub inputs: serde_json::Value /* AccountOpening */, pub steps: Vec<serde_json::Value> /* AccountAction */ }
pub fn expand(display: &Display, form: &OpeningForm) -> Result<Expansion, Vec<Diagnostic>>;
```

- [x] **Step 1: Write failing tests:**

```rust
use super::recipe::{expand, OpeningForm};

fn form(mode: Option<Mode>, opened_on: &str, values: &[(&str, &str)]) -> OpeningForm {
    OpeningForm { mode, opened_on: opened_on.into(), currency: None,
                  values: values.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect() }
}
fn mortgage_display() -> Display { resolve(Some(&serde_json::from_str(MORTGAGE).unwrap()), &mortgage_names()) }
fn savings_display() -> Display { resolve(Some(&serde_json::from_str(SAVINGS).unwrap()), &savings_names()) }

#[test]
fn mortgage_recipe_matches_the_old_seed() {
    let e = expand(&mortgage_display(), &form(None, "2025-01-15", &[("loan_amount", "500000"), ("term_years", "30")])).unwrap();
    assert_eq!(e.inputs, json!({"mode": "forecast", "opened_on": "2025-01-15", "currency": "USD",
        "properties": {"advance": "500000", "payment": "0"}, "dates": {"end_date": "2055-01-15"}}));
    assert_eq!(e.steps, [json!({"kind": "solve", "from": "2025-01-15", "fixed": {}, "adjust_final": true})]);
}

#[test]
fn defaults_fill_missing_values() {
    let e = expand(&mortgage_display(), &form(None, "2025-01-15", &[("loan_amount", "1")])).unwrap();
    assert_eq!(e.inputs["dates"]["end_date"], "2055-01-15");
}

#[test]
fn savings_recipe_matches_the_old_seed() {
    let e = expand(&savings_display(), &form(Some(Mode::Live), "2027-01-01", &[("initial_deposit", "10000"), ("margin_percent", "0")])).unwrap();
    assert_eq!(e.inputs["opening_posting"], json!({"transaction_type": "deposit", "amount": "10000"}));
    assert_eq!(rust_decimal::Decimal::from_str_exact(e.inputs["properties"]["margin"].as_str().unwrap()).unwrap(), rust_decimal::Decimal::ZERO);
    assert!(e.steps.is_empty());
}

#[test]
fn percent_is_exact_and_forecast_drops_the_opening_transaction() {
    let e = expand(&savings_display(), &form(Some(Mode::Forecast), "2027-01-01", &[("margin_percent", "1.25")])).unwrap();
    assert_eq!(e.inputs["properties"]["margin"], "0.0125");
    assert!(e.inputs.get("opening_posting").is_none());
}

#[test]
fn month_end_offsets_clamp() {
    let mut d = mortgage_display();
    d.opening.dates.insert("end_date".into(), serde_json::from_value(json!({"source": "date_offset", "from": {"source": "opened_on"}, "months": {"source": "fixed", "value": "1"}})).unwrap());
    let e = expand(&d, &form(None, "2024-01-31", &[("loan_amount", "1")])).unwrap();
    assert_eq!(e.inputs["dates"]["end_date"], "2024-02-29");
}

#[test]
fn form_errors_are_field_diagnostics() {
    let errs = expand(&mortgage_display(), &form(Some(Mode::Live), "2025-13-01",
        &[("term_years", "2.5"), ("bogus", "1")])).unwrap_err();
    let paths: Vec<_> = errs.iter().map(|d| (d.path.as_str(), d.code.as_str())).collect();
    for expected in [("/form/mode", "mode_unavailable"), ("/form/opened_on", "invalid_value"),
                     ("/form/values/loan_amount", "required"), ("/form/values/term_years", "invalid_value"),
                     ("/form/values/bogus", "unknown_field")] {
        assert!(paths.contains(&expected), "{expected:?} in {paths:?}");
    }
    let over = expand(&mortgage_display(), &form(None, "2025-01-15", &[("loan_amount", "1"), ("term_years", "41")])).unwrap_err();
    assert_eq!(over[0].code, "out_of_range");
}

#[test]
fn fallback_opening_transaction_is_optional_but_needs_an_amount() {
    let d = resolve(None, &savings_names());
    let none = expand(&d, &form(Some(Mode::Live), "2027-01-01", &[("property:margin", "0")])).unwrap();
    assert!(none.inputs.get("opening_posting").is_none());
    let errs = expand(&d, &form(Some(Mode::Live), "2027-01-01", &[("property:margin", "0"), ("opening:transaction_type", "deposit")])).unwrap_err();
    assert_eq!(errs[0].path, "/form/values/opening:amount");
}
```

- [x] **Step 2: Run.** Expected: FAIL.

- [x] **Step 3: Implement `expand`.**
  1. Mode: `form.mode` or `display.opening.modes[0]`; not offered → `mode_unavailable` at `/form/mode`, and continue checking with `modes[0]` so every other diagnostic is still reported.
  2. Currency: `currency_fixed` wins; else `form.currency` or `currency_default`. A form currency that differs from a fixed one → `invalid_value` at `/form/currency`.
  3. `opened_on` must parse as `jiff::civil::Date` (`invalid_value` at `/form/opened_on`).
  4. Values: a key that is not the id of a field active in the mode → `unknown_field`. For each active field: value = `fixed`, else the trimmed submitted value if non-empty, else `default`. Missing and `required` → `required`. Parse by type (`decimal` → `Decimal`, `integer` → `Decimal` with `scale() == 0` after `normalize()`, `date` → `Date`, `choice` → must be an option value); failure → `invalid_value`. Outside `min`/`max` → `out_of_range`. All at `/form/values/<id>`. Collect every diagnostic and return `Err` if any.
  5. Evaluate sources with `fn eval(source, ctx) -> Option<Value>` where `Value` is an enum of `Decimal` or `Date`, `ctx` holds `opened_on` and the parsed values. `field` returns the parsed value or `None` if empty; `fixed` parses its literal; `opened_on` returns the date; `date_offset` adds `jiff::Span::new().years(y).months(m).days(d)` via `checked_add` (an offset that is `None` counts as 0; if `from` is `None` the result is `None`); `percent` returns `of / Decimal::ONE_HUNDRED` (normalize the result).
  6. Inputs JSON: `{"mode", "opened_on", "currency", "properties": {name: decimal string}, "dates": {name: date string}}`, skipping `None` results. Decimals are written with `Decimal::normalize().to_string()` except values that came straight from a field or literal, which keep the submitted text (so `"500000"` stays `"500000"`).
  7. Opening transaction, live mode only: resolve the type (`Name` literal or the choice field's value) and the amount. Both present → `"opening_posting": {"transaction_type", "amount"}`. Type present, amount missing → `required` at `/form/values/<amount field id>` (or `/form/values` if the amount is not a field source). Type missing → skip.
  8. Steps, filtered by mode (`solve` forecast, `advance` live): `solve` → `{"kind": "solve", "from": <date>, "fixed": {}, "adjust_final": b}`; `advance` → `{"kind": "advance", "to": <date>}`.

- [x] **Step 4: Run** the tests. Expected: PASS.

- [x] **Step 5: Commit** "Expand opening forms through the Account Type recipe", rebase, push.

### Task 5: Store the document with each revision

**Files:**
- Create: `engine/migrations/0002_account_type_presentation.sql`
- Modify: `engine/src/repo/mod.rs`, `engine/src/repo/sqlite.rs`, `engine/src/repo/contract.rs`, and every constructor of `NewAccountType`/`AccountTypeRecord` (`grep -rn "NewAccountType {" engine/src`)

**Interfaces:**
- Produces:

```rust
pub struct AccountTypeRecord { pub revision: String, pub configuration: Value, pub descriptor: Value, pub presentation: Option<Value> }
pub struct NewAccountType { pub revision: Option<String>, pub configuration: Value, pub descriptor: Value, pub presentation: Option<Value> }
// on trait AccountTypes:
/// Sets the document only when the stored column is NULL. Returns whether a row changed.
async fn backfill_presentation(&self, revision: &str, presentation: Value) -> RepoResult<bool>;
```

- [x] **Step 1: Write failing contract cases** in `repo/contract.rs`, added to `run_all`:

```rust
pub async fn account_type_presentation_round_trips(store: &dyn Store) {
    let doc = serde_json::json!({ "presentation_version": 1 });
    let with = store.insert_account_type(NewAccountType { revision: Some("p-with".into()), configuration: json!({}), descriptor: json!({}), presentation: Some(doc.clone()) }).await.unwrap();
    assert_eq!(with.presentation, Some(doc.clone()));
    let without = store.insert_account_type(NewAccountType { revision: Some("p-without".into()), configuration: json!({}), descriptor: json!({}), presentation: None }).await.unwrap();
    assert_eq!(store.account_type("p-without").await.unwrap().unwrap().presentation, None);
    assert!(store.backfill_presentation(&without.revision, doc.clone()).await.unwrap());
    assert_eq!(store.account_type("p-without").await.unwrap().unwrap().presentation, Some(doc.clone()));
    assert!(!store.backfill_presentation("p-with", json!({ "presentation_version": 1, "x": 1 })).await.unwrap());
    assert_eq!(store.account_type("p-with").await.unwrap().unwrap().presentation, Some(doc));
    assert_eq!(store.backfill_presentation("missing", json!({})).await, Ok(false));
}
```

- [x] **Step 2: Run** `cargo test --manifest-path engine/Cargo.toml repo`. Expected: compile failure.

- [x] **Step 3: Implement.**
  - `0002_account_type_presentation.sql`: `ALTER TABLE account_types ADD COLUMN presentation TEXT;`
  - Register it after `0001_init.sql` in the migration list in `repo/sqlite.rs` (the same mechanism that applies `0001`, recorded in `schema_migrations`).
  - Insert and select `presentation` (`NULL` ↔ `None`, otherwise `serde_json::to_string`/`from_str`).
  - `backfill_presentation`: `UPDATE account_types SET presentation = ?1 WHERE revision = ?2 AND presentation IS NULL`, returning `changes() == 1`, inside `BEGIN IMMEDIATE`.
  - Add a test that opens a store, applies only `0001`, inserts a type, then reopens and checks the migration ran and the old row reads `presentation: None` (use the store's existing open-from-path test helper; for in-memory, call the migration runner twice on one connection).
  - Fix every other constructor with `presentation: None` for now.

- [x] **Step 4: Run** `cargo test --manifest-path engine/Cargo.toml`. Expected: PASS. Run the OPFS contract test from backend Task 9 Step 2. Expected: PASS.

- [x] **Step 5: Commit** "Store a presentation document with each Account Type revision", rebase, push.

### Task 6: Service, diagnostics and seeds

**Files:**
- Modify: `engine/src/api_error.rs`, `engine/src/service.rs`, `engine/src/seed.rs`, `engine/src/tests/service.rs`, `engine/fixtures/mortgage.seed.json`, `engine/fixtures/tiered-savings.seed.json`, `src/demo-catalog.ts` (seed type, if the file still exists)

**Interfaces:**
- Consumes: `validate`, `resolve`, `expand`, `OpeningForm`, `Diagnostic`, `EngineNames` (Tasks 1–4), `backfill_presentation` (Task 5).
- Produces:

```rust
// api_error.rs
pub struct ApiError { pub status: StatusCode, pub code: &'static str, pub detail: String, pub diagnostics: Vec<Diagnostic> }
impl ApiError { pub fn invalid(code: &'static str, detail: impl Into<String>, diagnostics: Vec<Diagnostic>) -> Self } // 422
// body: {code, detail} plus "diagnostics" only when non-empty

// service.rs
pub enum OpeningRequest { Inputs(Value), Form(OpeningForm) }
pub async fn validate_type(&self, configuration: Value, presentation: Option<Value>) -> ApiResult<Value>; // {descriptor, display}
pub async fn publish_type(&self, configuration: Value, presentation: Option<Value>) -> ApiResult<Value>;  // PublishedAccountType
pub async fn preview_opening(&self, revision: &str, request: OpeningRequest) -> ApiResult<Value>;       // PreviewResource
// PublishedAccountType = {product_revision, configuration, descriptor, presentation: doc|null, display}
```

- [x] **Step 1: Switch the seed fixtures.** `engine/fixtures/mortgage.seed.json`:

```json
{
  "id": "fixed-mortgage",
  "label": "Fixed Mortgage",
  "product_revision": "fixed-mortgage-v1",
  "form": { "opened_on": "2025-01-15", "currency": "USD", "values": { "loan_amount": "500000", "term_years": "30" } },
  "actions": []
}
```

`engine/fixtures/tiered-savings.seed.json`:

```json
{
  "id": "tiered-savings",
  "label": "Tiered Savings",
  "product_revision": "tiered-savings-v2",
  "form": { "mode": "live", "opened_on": "2027-01-01", "currency": "USD", "values": { "initial_deposit": "10000", "margin_percent": "0" } },
  "actions": [{ "kind": "advance", "to": "2027-01-04" }]
}
```

- [x] **Step 2: Write failing service tests** in `tests/service.rs`:
  - `seeded_accounts_equal_the_raw_input_openings`: on a seeded service, `get_account("fixed-mortgage")` instalments and positions equal those of an account opened with `OpeningRequest::Inputs` `{mode: forecast, opened_on: 2025-01-15, currency: USD, properties: {advance: "500000", payment: "0"}, dates: {end_date: "2055-01-15"}}` followed by `preview_action`/`apply_action` with `{kind: solve, from: 2025-01-15, fixed: {}, adjust_final: true}`. Do the same for savings with `{mode: live, opened_on: 2027-01-01, properties: {margin: "0"}, opening_posting: {transaction_type: deposit, amount: "10000"}}` plus `advance` to `2027-01-04`, comparing positions and posting `(type, valueDate, amount)` triples. Compare decimals with `Decimal::from_str(..).normalize()`.
  - `form_preview_echoes_the_expansion`: `preview_opening("fixed-mortgage-v1", Form{..loan 250000, term 25..})` returns `opening.inputs.dates.end_date == "2050-01-15"`, `opening.steps[0].kind == "solve"`, and a snapshot whose first instalment amount is positive.
  - `form_errors_are_422_opening_invalid`: missing `loan_amount` returns status 422, code `opening_invalid`, a diagnostic at `/form/values/loan_amount`, and stores no preview (the previews count is unchanged; use the repository directly).
  - `invalid_presentation_is_rejected_and_not_stored`: `publish_type(mortgage, Some({presentation_version: 1, positions: {nope: {label: "x"}}}))` returns 422 `presentation_invalid` with a diagnostic at `/positions/nope`, and `list_types` still has two entries. `validate_type` with the same input returns the same error.
  - `types_without_a_document_fall_back`: `publish_type(reserve, None)` returns `presentation: null` and `display.positions[0].label` equal to `display_name` of the first position; opening it with `Form{values: {"property:...": ...}}` works.
  - `upgrade_backfills_bundled_documents`: seed, set both bundled rows to `NULL` with raw SQL (`UPDATE account_types SET presentation = NULL`), publish a user type without a document, call `ensure_seeded` again: the bundled types have documents, the user type does not, and the user type and its account still exist.
- [x] **Step 3: Run** `cargo test --manifest-path engine/Cargo.toml tests::service`. Expected: FAIL.
- [x] **Step 4: Implement.**
  - `ApiError` gains `diagnostics` (empty from `new` and from `From<RepoError>`). Serialize as `json!({"code", "detail"})` and insert `"diagnostics"` when non-empty.
  - A private `fn published(record: &AccountTypeRecord) -> ApiResult<Value>` builds `PublishedAccountType`: parse `record.presentation` into `Presentation` (it was validated at publish; a parse failure is a 500 `internal_error`), build `EngineNames::new(&record.configuration, &record.descriptor)`, and add `presentation` and `display: resolve(..)`. `get_type`, `list_types`, `publish_type` and `get_account`'s `product` all use it.
  - `validate_type` / `publish_type`: describe through the engine (422 `engine_rejected` on failure, as before), then if `presentation` is `Some`, run `validate`; `Err(d)` → `ApiError::invalid("presentation_invalid", format!("The presentation document has {} problem(s).", d.len()), d)`. Publish stores the authored JSON as submitted.
  - `preview_opening`:
    - `Inputs(v)`: unchanged path (no `opening` key in the response).
    - `Form(f)`: load the type, build `display`, `expand` → on `Err(d)` return `ApiError::invalid("opening_invalid", "Check the highlighted fields.", d)`. Call the engine open with `expansion.inputs`, then for each step call the engine preview on the previous view's `state` with `{action: step}` exactly as `preview_action` does, and keep the last view. Store one opening preview with that view; return `{id, snapshot, opening: expansion}`.
  - `seed.rs`: seeds deserialize `{id, label, product_revision, form: OpeningForm, actions: Vec<Value>}`. Insert each bundled type with `presentation: Some(<fixture document>)` (`include_str!` the two `*.presentation.json`). Open via `preview_opening(.., OpeningRequest::Form(seed.form))` and `open_account`, then run the actions as before.
  - `ensure_seeded`: when already seeded, call `backfill_presentation` for both bundled revisions with their fixture documents. When not seeded, behave as before.
  - `src/demo-catalog.ts`: if it still exists after the backend plan, change `inputs: AccountOpening` to `form: { mode?: AccountMode; opened_on: string; currency?: string; values: Record<string, string> }` and fix its users (`grep -rn "seed.inputs\|bundledAccounts" src`). If nothing imports it any more, delete it.
- [x] **Step 5: Run** `cargo test --manifest-path engine/Cargo.toml` and `bunx tsc --noEmit`. Expected: PASS.
- [x] **Step 6: Commit** "Open accounts from Account Type recipes and seed through them", rebase, push.

### Task 7: Router, OpenAPI contract and conformance

**Files:** Modify `engine/src/router.rs`, `engine/src/tests/router.rs`, `engine/src/tests/conformance.rs`, `api/openapi.yaml`; regenerate `api/openapi.json` and `src/api/schema.d.ts`; modify `src/account-api.ts`, `src/account-browser-api.ts`.

- [x] **Step 1: Write failing router tests:**
  - `POST /api/v1/account-type-revisions` with `{configuration: <reserve>, presentation: {presentation_version: 1, positions: {nope: {}}}}` returns 422, body code `presentation_invalid`, `diagnostics[0].path == "/positions/nope"`.
  - The same route with a valid document returns 201 and a body whose `display.account_type.label` is the document's label.
  - `POST /api/v1/account-opening-previews` with both `inputs` and `form` returns 400 `invalid_body`; with neither, 400 `invalid_body`; with `form: {opened_on: "2025-01-15", values: {}}` on `fixed-mortgage-v1`, 422 `opening_invalid`; with a valid form, 201 and an `opening` object.
  - `GET /api/v1/account-type-revisions/fixed-mortgage-v1` returns `presentation.presentation_version == 1` and `display`.
- [x] **Step 2: Run** `cargo test --manifest-path engine/Cargo.toml tests::router`. Expected: FAIL.
- [x] **Step 3: Router.** The two type routes read `configuration` (required object) and `presentation` (optional; when present it must be an object, else 400 `invalid_field` "Provide a valid presentation."). The opening route requires `productRevision` and exactly one of `inputs` (object) and `form`; `form` is deserialized into `OpeningForm` (failure → 400 `invalid_field` "Provide a valid form."). Exactly-one failures return 400 `invalid_body` "Provide either inputs or form.".
- [x] **Step 4: OpenAPI.** In `api/openapi.yaml`:
  - `Error`: add `diagnostics: {type: array, items: {$ref: Diagnostic}}` (optional). `Diagnostic {path: string, code: string, message: string}`, all required, `additionalProperties: false`.
  - `Mode`: reuse `AccountMode`. Add `Unit`, `FieldType`, `ActionKind`, `Placement`, `Origin` enums with the spec's values.
  - `PresentationSource`: `oneOf` five objects discriminated by `source` (`field {field}`, `fixed {value}`, `opened_on {}`, `date_offset {from, years?, months?, days?}`, `percent {of}`), each `additionalProperties: false`, nested sources as `$ref: PresentationSource`.
  - `AccountTypePresentation`: the authored document exactly as `model.rs` (`Label`, `TransactionLabel`, `PresentationOpening`, `PresentationField`, `ChoiceOption`, `FieldGroup`, `OpeningTransaction` with `transaction_type: oneOf [string, PresentationSource]`, `OpeningStep` discriminated by `kind`, `PresentationOverview`, `Chart`, `ChartSeries`, `PresentationAction`, `ActionInput`, `LedgerPresentation`, `LedgerFilters`, `SchedulePresentation`), `required: [presentation_version]`, `presentation_version: {const: 1}`, `additionalProperties: false` throughout.
  - `AccountTypeDisplay`: `Display` exactly as `model.rs`, every property required except the `Option` ones; `NamedLabel`, `NamedTransaction`, `DisplayOpening` (fields are `PresentationField` plus required `modes: Mode[]`; model it as `DisplayField` with `allOf` avoided: write it out), `DisplayOverview`, `DisplayAction`, `DisplayLedger`, `DisplaySchedule`.
  - `PublishedAccountType`: add required `presentation: oneOf [AccountTypePresentation, null]` (`type: [object, "null"]` via `oneOf: [{$ref}, {type: "null"}]`) and required `display`.
  - `AccountTypeValidation {descriptor, display}` for the validations 200 response; the request bodies of both type routes become `{configuration: object, presentation?: AccountTypePresentation}`. Keep the request `presentation` loosely typed as `type: object` so a document with errors reaches the 422 path instead of failing schema validation in the conformance request check; document that the full schema is `AccountTypePresentation`.
  - `OpeningForm {mode?, opened_on: date, currency?, values: map<string>}`. The opening request becomes `oneOf [{productRevision, inputs: AccountOpening}, {productRevision, form: OpeningForm}]`, each `additionalProperties: false`.
  - `PreviewResource` gains optional `opening: {inputs: AccountOpening, steps: AccountAction[]}`.
  - Add 422 (already present) descriptions naming `presentation_invalid` and `opening_invalid`.
- [x] **Step 5: Regenerate** with `bun run lint:api && bun run generate:api`. Update `src/account-api.ts` with aliases `AccountTypePresentation`, `AccountTypeDisplay`, `OpeningForm`, `Diagnostic`, and add `previewOpeningForm(revision: string, form: OpeningForm): Promise<PreviewResource>` to `AccountApi` and `account-browser-api.ts`. `AccountHttpError` gains `diagnostics: Diagnostic[]` (default `[]`), filled from the error body.
- [x] **Step 6: Conformance.** Add cases for every new `(method, template, status)` pair and for both opening request variants, the two 422 codes, and a published type with and without a document. Run `cargo test --manifest-path engine/Cargo.toml tests::conformance`. Expected: PASS. Run `bunx tsc --noEmit`. Expected: PASS.
- [x] **Step 7: Commit** "Carry presentation documents and opening forms through the REST contract", rebase, push. Wait for the Pages deploy (served UI unchanged).

### Task 8: Opening form from the recipe (first browser-visible slice)

**Files:**
- Create: `src/lib/presentation.ts`, `src/components/opening-form.tsx`
- Modify: `src/components/configured-accounts.tsx` (`OpenConfiguredAccount`)

**Interfaces (produced):**

```ts
// src/lib/presentation.ts
import type { AccountTypeDisplay } from '../account-api';
export type Display = AccountTypeDisplay;
export function labelOf(list: { name: string; label: string }[], name: string): string; // falls back to name
export function positionLabel(display: Display, name: string): string;
export function transactionLabel(display: Display, name: string): string;
export function propertyLabel(display: Display, name: string): string;
export function isAccrual(display: Display, type: string): boolean;
export function formatUnitValue(value: string, unit: string | undefined, currency: string): string;
//   currency -> formatAccountAmount; rate -> (value*100 via string decimal shift) + '%'; percent -> value + '%';
//   years/months/days -> value + ' ' + unit; otherwise value
```

```tsx
// src/components/opening-form.tsx
export function OpeningForm({ display, busy, onSubmit, errors }: {
  display: AccountTypeDisplay; busy: boolean;
  onSubmit: (label: string, form: OpeningForm) => void;
  errors: Record<string, string>;   // key = diagnostic path, e.g. "/form/values/loan_amount"
}): JSX.Element;
```

- [x] **Step 1: Implement `presentation.ts`.** Shift `rate` values by moving the decimal point two places with string arithmetic on `normalizeDecimal` output (no floating point), for example `"0.015"` → `"1.5%"`, `"0"` → `"0%"`.
- [x] **Step 2: Implement `opening-form.tsx`.**
  - State: `mode` (default `display.opening.modes[0]`).
  - Render, in order: account name (required); currency `<select>` from `accountCurrencies` defaulting to `currency_default`, or a read-only value when `currency_fixed`; opening date (`type="date"`, default `opened_on_default === 'today'` → local ISO date, a literal date → that date); a mode `<select>` only when `modes.length > 1`, labelled "Account mode" with `displayModelName`-free labels `Live` and `Forecast`.
  - Then each layout group as `<fieldset>` with `<legend>` (when titled) containing the group's fields whose `modes` include `mode`. `decimal` and `integer` → `<input inputMode="decimal|numeric">`; `date` → `type="date"`; `choice` → `<select>` with an empty option when not required. `fixed` → `readOnly` with the fixed value. `default` → `defaultValue`. `help` → `<small id>` referenced by `aria-describedby`. `unit` → suffix text (currency code for `currency`, `%` for `percent`, the unit word otherwise). `required` → `required`.
  - Errors: show `errors['/form/values/' + id]` under its field with `aria-invalid`, and `errors['/form/mode' | '/form/currency' | '/form/opened_on']` under those controls.
  - Submit builds `{ mode, opened_on, currency, values }` from the inputs of visible fields (skip fixed ones; the server applies them) and calls `onSubmit(label, form)`.
  - Key the form on `mode` so hidden fields' values do not leak across modes.
- [x] **Step 3: Rewrite `OpenConfiguredAccount`** to render `<OpeningForm display={product.display} …/>`, call `api.previewOpeningForm(revision, form)`, map `AccountHttpError.diagnostics` to the `errors` record (falling back to `setError(String(failure))` when there are none), and render the opening preview with:
  - a "Derived terms" list from `preview.opening.inputs`: each property and date with its display label and unit-formatted value, and the opening transaction (`transactionLabel` + amount), when present;
  - positions labelled through `positionLabel`;
  - the existing posting table for live previews.
  - The page subtitle uses `display.account_type.label`.
- [ ] **Step 4: Verify in the browser.** `bun run build:engine && bun run dev`, then in the browser pane:
  1. Open `#/accounts/new/fixed-mortgage-v1`. Expect only Loan amount and Term (default 30), no mode picker, a "Loan" group. Enter 300000, review: Derived terms shows Maturity date 30 years after the opening date and Regular payment 0; the preview shows Outstanding principal. Open the account; the instalment schedule is filled.
  2. Open `#/accounts/new/tiered-savings-v2`. In Live mode see Initial deposit and Bonus margin; switch to Forecast and see only Bonus margin. Submit Live with no deposit: the field shows the required diagnostic from the server.
  3. Publish the reserve test type without a document (use `window.__accountApi` or the dev console with `fetch` through `workerFetch`; if neither is exposed, add a dev-only `window.__publishType` next to `window.__resetWorkspace` in `main.tsx`), open it, and see engine-name fields plus the Opening transaction picker, as before.
  Fix and re-run until all three pass. Run `bunx tsc --noEmit` and `bun run build`.
- [x] **Step 5: Commit** "Render the account opening form from the Account Type recipe", rebase (keep the overrides session's changes), push, wait for Pages, and repeat Step 4's checks 1–2 on the deployed site.

### Task 9: Labels, actions, ledger and schedule from `display`

**Files:**
- Create: `src/components/account-actions.tsx`, `e2e/presentation.spec.ts`
- Modify: `src/components/configured-accounts.tsx` (`ConfiguredAccountDetail`, `PositionSummary`, `PostingTable`), `src/main.tsx`, `PLAN.md`

**Interfaces (produced):**

```tsx
// src/components/account-actions.tsx
import type { AccountAction, AccountTypeDisplay } from '../account-api';
type DisplayAction = AccountTypeDisplay['actions'][number];
export function actionsFor(display: AccountTypeDisplay, mode: 'live' | 'forecast', placement: 'header' | 'terms'): DisplayAction[];
export function ActionFields({ action, display, defaults, busy }: {
  action: DisplayAction; display: AccountTypeDisplay; busy: boolean;
  defaults: { business_date?: string; opened_on: string; as_of?: string };
}): JSX.Element; // the inputs for post/advance/forecast/solve/property, named amount, value_date, to, from, value, type, property
export function buildAction(action: DisplayAction, form: FormData): AccountAction; // applies convert: 'percent'
```

- [x] **Step 1: Implement `account-actions.tsx`.**
  - `actionsFor` filters by `modes.includes(mode)` and `placement`, keeping order.
  - `ActionFields` renders per kind, using `action.inputs[key]` for label, help, default and unit, with today's labels as defaults (`Value date`, `Amount`, `Target business date`, `Forecast through`, `Solve from`, `Effective from`, `Value`). Default tokens map to `defaults[token]`; a literal default is used as is. `post` with `transaction_type` renders no type picker; without it, a picker of `display.transaction_types.filter(t => t.external)` with their labels. `property` with `property` renders no property picker; without it, a picker of `display.properties`. `post` keeps `max={business_date}` on the value date.
  - `buildAction` builds today's `AccountAction` shapes (see `propose` in `configured-accounts.tsx`); for an input with `convert: 'percent'`, divide the string by 100 with the same string decimal shift as `presentation.ts` (`"1.25"` → `"0.0125"`). `solve` keeps the existing fixed-instalment editor, which stays in `configured-accounts.tsx` and is shown when `display.schedule.fixable`.
- [x] **Step 2: Rewire `ConfiguredAccountDetail`.**
  - Replace the `Editor` union and `actionLabels` with the selected `DisplayAction` (state holds its `id`). Header buttons: `actionsFor(display, snapshot.mode, 'header')`. Terms buttons: `actionsFor(.., 'terms')`; the `override` action still requires `terms.overrideOptions` to be non-empty, as today.
  - The editor panel title is `action.label`; the form body is `<ActionFields>` plus the solve editor; `propose` calls `buildAction`.
  - `PositionSummary` takes `display` and renders `display.overview.featured_positions` in order with `positionLabel` (positions not featured are not shown on the overview; previews still show every position).
  - Page subtitle: `display.account_type.label`.
  - Terms: property names through `propertyLabel`; resolved rules keep their engine names (rules are not labelled in this release).
- [x] **Step 3: Ledger.** `PostingTable` takes `display` and renders `display.ledger.columns` in order: `value_date`, `action_date`, `transaction_type` (via `transactionLabel`), `origin`, `amount`, `running:<position>` (via `positionLabel`). Add an origin filter (three checkboxes, initial state `default_filters.origins`) and a "Show accruals" toggle (initial `default_filters.show_accruals`) above the history table; a row's origin is `adjustment`, `engine` (`systemGenerated`) or `external`; accrual rows are those with `isAccrual(display, row.type)`. The trace menu's initial selection is the `running:` columns' positions; when there are none, keep today's first-position default and do not add running columns beyond the selected traces.
- [x] **Step 4: Schedule.** The instalment table renders `display.schedule.columns` (`due_date` "Due date", `status`, `amount` "Current") plus the preview column when a preview is open. The fix and unfix controls show only when `display.schedule.fixable`.
- [x] **Step 5: Account list.** In `src/main.tsx`, load the published types once (`api.listTypes()`), and for each account summary show `display.account_type.label` and the amount of `display.overview.summary_position`, labelled by `positionLabel`. Delete `displayModelName` and its imports once `grep -rn displayModelName src` finds no callers.
- [x] **Step 6: End-to-end test.** `e2e/presentation.spec.ts`, using `window.__resetWorkspace` in `beforeEach`:
  1. Open a mortgage from Loan amount 300000 and Term 25 only; expect the "Outstanding principal" label, a non-empty instalment schedule, and a maturity date 25 years after the chosen opening date in Derived terms.
  2. Open the seeded savings account; expect header buttons "Deposit", "Withdraw", "Run day ends"; ledger header "Running Balance" (from `running:balance`); no "Daily interest" rows until "Show accruals" is ticked.
  3. Post a Deposit through the "Deposit" action (no type picker), apply it, reload, and see it.
  4. Publish a document with an unknown position through the API helper; expect a 422 whose diagnostics include `/positions/<name>`.
  5. Publish the reserve type without a document and open it with engine-name fields.
  Run `bunx playwright test --project chromium`. Expected: PASS, along with the existing `e2e/smoke.spec.ts`.
- [x] **Step 7: Docs.** In `PLAN.md`, mark *Account Type presentation* shipped in the releases table and status line, and replace "The Account Type presentation document gets its own spec." with a link to the spec and this plan.
- [x] **Step 8: Commit** "Drive account labels, actions, ledger and schedule from the presentation document", rebase, push, wait for the Pages deploy, and check on the deployed site: the seeded savings and mortgage screens show configured labels; reload keeps them; the account list shows "Balance" and "Outstanding principal".

---

## Self-review notes

- Spec coverage: model (T1), validation table (T2), fallback (T3), recipe and form diagnostics (T4), migration and backfill (T5), service flow, seeds, `opening` echo (T6), API changes (T7), React opening (T8), React detail and list (T9), tests per spec *Testing* (T2–T9). `overview.chart` is validated (T2) and returned (T3, T7), not rendered, as the spec scopes.
- Names used across tasks: `Presentation`, `Display`, `EngineNames`, `Diagnostic`, `validate`, `resolve`, `expand`, `OpeningForm`, `Expansion`, `OpeningRequest`, `backfill_presentation`, `ApiError::invalid`, `previewOpeningForm`, `actionsFor`, `ActionFields`, `buildAction`, `positionLabel`, `transactionLabel`, `propertyLabel`, `isAccrual`, `formatUnitValue`.

## Deviations

- **Seed actions run inside the opening candidate.** `Service::seed` builds the candidate (form, recipe steps, then the seed's `actions`) and stores and commits one opening preview, so a demo account starts at revision 1. It does not call `preview_opening` followed by `open_account`.
- **Validation response.** `POST account-type-validations` switches to `{descriptor, display}` in Task 7. The service already returns that shape.
- **Default actions.** In Terms, the fallback orders `override` then `property`, and labels `override` "Add account override", matching the screens before documents existed.
- **Account calendars added.** This plan predates them. `EngineNames.calendars` comes from the descriptor. The document takes `opening.calendars.default`; `display.opening.calendars` is `{available: [{name, label}], default: [name]}`; `OpeningForm.calendars` is optional (omitted takes the default, an empty list takes none). `calendar-mortgage.presentation.json` is new, its seed opens through the form, and the backfill covers `calendar-mortgage-v1`. Every seed now uses `form`, so the seed format no longer accepts raw `inputs`.
- **Currency codes** in a document are checked against the supported currency list, not only for their shape.
- **Task 7 must include calendars** in the OpenAPI schemas: `OpeningForm.calendars`, `AccountTypePresentation.opening.calendars` and `AccountTypeDisplay.opening.calendars`, with conformance cases.
- **Task 8 must include calendars** in the opening form: a checkbox per `display.opening.calendars.available`, ticked from `default`, and the ticked names sent as `form.calendars` (an empty list when none are ticked). The calendar names also belong in "Derived terms".
- **Task 7 schemas follow serde where the brief differs.** `OpeningForm` requires only `opened_on` (`values` may be left out). In `display.opening.fields`, `required` (left out when false) and `options` (left out when empty) are optional.
- **Account Type 422 responses** have their own OpenAPI components, `UnprocessableType` and `UnprocessableOpening`, so that the descriptions name `presentation_invalid` and `opening_invalid` without changing the other routes.
- **`describeType` returns `AccountTypeValidation`** (`{descriptor, display}`); the Account types screen reads `descriptor.name` from it.
- **The opening form has `noValidate`.** The `required` attributes stay, but the browser's own validation would stop the submit before the server could report its field diagnostics. React checks the account name.
- **`OpeningForm` takes `onEdit`**, called from the form's `onChange`, to clear the preview and the errors. `onInput` re-rendered between a select's `input` and `change` events and put the old value back.
- **Only the opening form's field groups are keyed on the mode**, not the whole form, so the account name, currency and opening date survive a mode change.
- **Task 8 Step 4 is unticked.** The dev-server check in the built-in browser needed an approval nobody could give. Playwright covered the scenarios, and checks 1 and 2 were repeated on the deployed site after the push.
- **`displayModelName` stays.** Account override rules, effective rates and calendar bindings, the override form and the Account types screen still name things the document does not label.
- **The override editor keeps the heading "Account override"** instead of `action.label`: the fallback labels its button "Add account override", and the screen looked different before.
- **The override button needs loaded terms only in Terms.** A document may place `override` in the header, where choosing it loads the terms. The button is shown as before whenever terms are loaded, since `overrideOptions` is always present and "Add rule" is always possible.
- **"Show accruals" decides about accrual rows by itself,** not the trace. Accruals move positions that are not traced by default, so under the trace's row filter the toggle would show nothing. The toggle is left out for a type with no accrual transaction; the origin filter shows for every type.
- **`ActionFields` also takes `currency`,** for the unit of a currency input.
- **A `convert: "percent"` input that is not a plain decimal is refused in the browser.** Sent on unchanged it would not be divided, and the engine reads `1_25` as 125.
- **The override form and the action form clear the preview on `onChange`,** as the opening form does. With `onInput`, a keyboard choice in "Override type" or a fixed instalment's date was put back while a preview was open. Changing the Terms as-of date now drops the preview too, and the date is disabled while the server answers.
- **`window.__postApi`** (localhost only, next to `__resetWorkspace`) lets the end-to-end test publish a presentation document, which no screen does. The shared Playwright fixture moved to `e2e/fixtures.ts`.
- **`e2e/smoke.spec.ts` follows the document's labels:** "Deposit" (no type picker), "Run through", "Re-solve instalments", "Account override", "Interest earned", and it ticks "Show accruals" before looking for adjustments.
- **Checked on the deployed site 2026-12-14** after c8a638f: an existing workspace upgraded with its user accounts, the account list and the seeded savings and mortgage screens show document labels, and a mortgage and a savings account opened from the form.
- **Known minor gaps:** with "Show accruals" off, tracing an accrued position shows no accrual rows; `schedule.fixable: false` still sends fixed instalments an account already has; an action input's `default` token and `unit` without `convert` are not validated at publish.
- **Opening review shows the solved schedule** (after the live check). It lists the first instalment, the count and dates, and the first three rows. A zero that the recipe fixes ahead of a `solve` step is left out of Derived terms. An unrounded position whose unit is `currency` is shown as money with all its decimals.
