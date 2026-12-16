# Guided Tour, Slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the guided-tour player, its engine routes, `DELETE /accounts/{id}`, and the first tour (back-value a deposit on Tiered savings), verified in the browser and deployed to Pages.

**Architecture:** Tour documents are JSON fixtures compiled into the WASM engine (`engine/src/tours.rs`) and served by three new routes. A tour account is opened from a bundled seed through the same path as demo seeding. In React, a `TourProvider` at the app root keeps `{tourId, accountId, step}` in `localStorage`. It draws a spotlight and a step card over elements marked `data-tour`. It either lets the visitor act through a prefilled `AccountActionDialog` or animates the same clicks and typing itself.

**Tech Stack:** Rust (axum, rusqlite, serde_json), the `transaction-rules` engine, React 19, TypeScript, openapi-fetch, Bun tests, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-15-guided-tour-design.md](../specs/2026-12-15-guided-tour-design.md).

## Global Constraints

- Tours live in `engine/fixtures/tours/<id>.tour.json` and are included with `include_str!`. They are never stored in SQLite.
- A tour's `seed` names a bundled seed id (`seed::BUNDLES`). The tour account opens with that seed's form and actions, labelled `Tour · {title} · {n}`.
- Step `screen` ∈ `history`, `terms`, `compare` (the account page sections). Step `anchor` is a `data-tour` key. Anchors never contain CSS selectors.
- An action step carries three things. `control` is the id of a display action in the type's presentation. `values` are the strings typed into that dialog, by input name. `action` is the API request the native test runs. `control`'s kind must equal `action.kind`.
- `expect.positions` holds exact decimal strings by position name. `expect.new_postings` counts the rows added during the step, by transaction type. Its `adjustment` key counts rows with `adjustment: true`, whatever their type.
- `DELETE /accounts/{id}` requires `If-Match: "<revision>"`. A stale revision returns `412 revision_conflict`, an unknown id `404 account_not_found`, and success `204`.
- `localStorage` key `tour` holds `{"tourId","accountId","step"}`. Nothing else is stored.
- Below 640 px wide, the step card docks to the bottom. Under `prefers-reduced-motion`, values appear at once and the pointer stays still.
- Text is plain. `{name}` placeholders are replaced from the step's `values`.
- Follow repo conventions: the YAML is the API source of truth (`api/openapi.yaml` → `bun run generate:api`), and every documented response is exercised by `engine/src/tests/conformance.rs`.

## Files

| File | Responsibility |
|---|---|
| `engine/src/tours.rs` (new) | `Tour`/`Step` types, `TOURS`, lookup, document validation |
| `engine/fixtures/tours/tiered-savings-backdate.tour.json` (new) | The first tour |
| `engine/src/seed.rs` | `Seed: Clone`, `find_seed(id)` |
| `engine/src/service.rs` | Shared `open_seeded` helper, `list_tours`, `get_tour`, `open_tour_account`, `delete_account` |
| `engine/src/repo/mod.rs`, `engine/src/repo/sqlite.rs`, `engine/src/repo/contract.rs` | `delete_account(id, revision)` |
| `engine/src/router.rs` | Four routes |
| `engine/src/tests/tours.rs` (new) | Validation, opening, running every tour against its `expect`, delete |
| `engine/src/tests/router.rs`, `engine/src/tests/conformance.rs` | Route and contract coverage |
| `api/openapi.yaml` (+ generated `api/openapi.json`, `src/api/schema.d.ts`) | Tour schemas and routes |
| `src/account-api.ts`, `src/account-browser-api.ts` | `listTours`, `getTour`, `openTourAccount`, `deleteAccount` |
| `src/lib/tour.ts` (+ `tour.test.ts`) | Pure logic: placeholders, expectation check, stored progress |
| `src/components/tour/tour-provider.tsx` (new) | Context, progress, routing, starting, reset, exit |
| `src/components/tour/tour-overlay.tsx` (new) | Spotlight, step card, live region, keyboard |
| `src/components/tour/tour-driver.ts` (new) | The animated pointer, clicks and typing |
| `src/components/tour/tour-list.tsx` (new) | Guided tour card and the top-bar list |
| `src/components/account-action-dialog.tsx`, `src/components/account-actions.tsx` | `initial` values prop |
| `src/components/configured-accounts.tsx`, `src/components/posting-table.tsx`, `src/main.tsx` | `data-tour` anchors, tour hooks, provider and link |
| `src/styles.css` | Overlay, card, pointer |
| `e2e/tour.spec.ts` (new) | Browser acceptance |
| `PLAN.md`, `INFORMATION-ARCHITECTURE.md` | Record the slice |

---

### Task 1: Tour documents and their validation

**Files:**
- Create: `engine/src/tours.rs`, `engine/fixtures/tours/tiered-savings-backdate.tour.json`, `engine/src/tests/tours.rs`
- Modify: `engine/src/lib.rs` (add `mod tours;`), `engine/src/seed.rs`, `engine/src/tests/mod.rs` (add `mod tours;`)

**Interfaces:**
- Produces: `tours::Tour { id, title, summary, order: u32, seed: String, steps: Vec<Step> }`, `tours::Step { id, screen, anchor, text, control: Option<String>, values: Option<Map<String,Value>>, action: Option<Value>, expect: Option<Expect> }`, `tours::Expect { positions: BTreeMap<String,String>, new_postings: BTreeMap<String,u32> }` (both `#[serde(default)]`). Also `tours::all() -> Vec<Tour>` sorted by `order`, `tours::find(id) -> Option<Tour>`, `tours::problems(&Tour) -> Vec<String>`, `seed::find_seed(id) -> Option<(&'static Bundle, Seed)>`. All types derive `Serialize, Deserialize, Clone`.

- [ ] **Step 1: Write the tour document**

`engine/fixtures/tours/tiered-savings-backdate.tour.json`. The Tiered savings seed stands at business date 2026-12-31 with a 15-day back-value window (`max_back_value_days: 15`), so 2026-12-18 is inside it. Leave `expect` figures as `"PIN"` for now. Task 4 replaces them with the figures the engine produces, and a test fails while any `"PIN"` remains.

```json
{
  "id": "tiered-savings-backdate",
  "title": "Back-value a deposit",
  "summary": "Post a deposit that should have arrived two weeks ago, and watch the engine re-accrue interest without rewriting closed days.",
  "order": 1,
  "seed": "tiered-savings",
  "steps": [
    { "id": "intro", "screen": "history", "anchor": "positions",
      "text": "This savings account has run every day of 2026. Its balance and accrued interest are as of today, 31 December 2026." },
    { "id": "ledger", "screen": "history", "anchor": "ledger",
      "text": "Each day-end accrued interest on the balance. Those days are closed: their postings are frozen." },
    { "id": "post-backdated", "screen": "history", "anchor": "action:deposit",
      "text": "A deposit of {amount} arrived on {value_date} but was missed. Post it with that value date. The preview shows the days it replays.",
      "control": "deposit",
      "values": { "amount": "1000", "value_date": "2026-12-18" },
      "action": { "kind": "post", "transaction_type": "deposit", "amount": "1000", "value_date": "2026-12-18" },
      "expect": { "positions": { "balance": "PIN", "accrued": "PIN" }, "new_postings": { "deposit": 1, "adjustment": 0 } } },
    { "id": "adjustments", "screen": "history", "anchor": "ledger",
      "text": "The deposit sits on 18 December. Rows marked as adjustments re-accrue each day since, and the original accruals stay as they were." },
    { "id": "result", "screen": "history", "anchor": "positions",
      "text": "The balance and accrued interest now include the late deposit and the interest it would have earned." },
    { "id": "terms", "screen": "history", "anchor": "nav:terms",
      "text": "Terms shows the rate tiers and margin behind every accrual. The tour ends here, but the account is yours to keep exploring." }
  ]
}
```

- [ ] **Step 2: Write the failing tests**

`engine/src/tests/tours.rs`:

```rust
use crate::tours::{self, Tour};
use serde_json::json;

#[test]
fn every_bundled_tour_is_valid() {
    let all = tours::all();
    assert!(!all.is_empty());
    for tour in &all {
        assert_eq!(tours::problems(tour), Vec::<String>::new(), "{}", tour.id);
    }
}

#[test]
fn tours_are_listed_in_order_and_found_by_id() {
    let all = tours::all();
    let orders: Vec<u32> = all.iter().map(|tour| tour.order).collect();
    let mut sorted = orders.clone();
    sorted.sort();
    assert_eq!(orders, sorted);
    assert_eq!(tours::find("tiered-savings-backdate").unwrap().seed, "tiered-savings");
    assert!(tours::find("nope").is_none());
}

fn broken(change: impl FnOnce(&mut serde_json::Value)) -> Vec<String> {
    let mut document = serde_json::to_value(tours::find("tiered-savings-backdate").unwrap()).unwrap();
    change(&mut document);
    let tour: Tour = serde_json::from_value(document).unwrap();
    tours::problems(&tour)
}

#[test]
fn a_tour_names_a_bundled_seed_and_known_screens() {
    assert_eq!(broken(|d| d["seed"] = json!("nope")), ["unknown seed nope"]);
    assert_eq!(broken(|d| d["steps"][0]["screen"] = json!("overview")),
        ["step intro: unknown screen overview"]);
}

#[test]
fn an_action_step_matches_its_control_and_names_declared_things() {
    assert_eq!(broken(|d| d["steps"][2]["control"] = json!("withdraw")),
        ["step post-backdated: control withdraw does not post deposit"]);
    assert_eq!(broken(|d| d["steps"][2]["control"] = json!("nope")),
        ["step post-backdated: unknown control nope"]);
    assert_eq!(broken(|d| d["steps"][2]["expect"]["positions"]["nope"] = json!("1")),
        ["step post-backdated: unknown position nope"]);
    assert_eq!(broken(|d| d["steps"][2]["expect"]["new_postings"]["nope"] = json!(1)),
        ["step post-backdated: unknown transaction type nope"]);
    assert_eq!(broken(|d| d["steps"][2]["action"] = json!(null)),
        ["step post-backdated: control, values and action go together"]);
}

#[test]
fn no_tour_has_unpinned_figures() {
    for tour in tours::all() {
        let text = serde_json::to_string(&tour).unwrap();
        assert!(!text.contains("\"PIN\""), "{} has figures to pin (Task 4)", tour.id);
    }
}
```

Add `mod tours;` to `engine/src/tests/mod.rs` next to `mod service;`.

- [ ] **Step 3: Run and see them fail**

Run: `cargo test --manifest-path engine/Cargo.toml tests::tours`
Expected: compile error, `unresolved import crate::tours`.

- [ ] **Step 4: Implement**

In `engine/src/seed.rs`, change `#[derive(Deserialize)]` on `Seed` to `#[derive(Deserialize, Clone)]` and add:

```rust
/// A bundled seed and its bundle, by seed id.
pub(crate) fn find_seed(id: &str) -> Option<(&'static Bundle, Seed)> {
    BUNDLES.iter().find_map(|bundle| {
        bundle.seeds().ok()?.into_iter().find(|seed| seed.id == id).map(|seed| (bundle, seed))
    })
}
```

Create `engine/src/tours.rs`:

```rust
//! Guided tours: scripted steps over a fresh account opened from a bundled seed.

use crate::seed;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

pub(crate) const SCREENS: &[&str] = &["history", "terms", "compare"];

macro_rules! tour {
    ($file:literal) => {
        include_str!(concat!("../fixtures/tours/", $file))
    };
}

// One tour per line, so that branches adding tours merge cleanly.
#[rustfmt::skip]
const DOCUMENTS: &[&str] = &[
    tour!("tiered-savings-backdate.tour.json"),
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Expect {
    #[serde(default)]
    pub positions: BTreeMap<String, String>,
    #[serde(default)]
    pub new_postings: BTreeMap<String, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Step {
    pub id: String,
    pub screen: String,
    pub anchor: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub control: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub values: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expect: Option<Expect>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Tour {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub order: u32,
    pub seed: String,
    pub steps: Vec<Step>,
}

/// Every bundled tour, by `order`. A document that does not parse is a build defect,
/// caught by `every_bundled_tour_is_valid`.
pub fn all() -> Vec<Tour> {
    let mut tours: Vec<Tour> = DOCUMENTS
        .iter()
        .map(|text| serde_json::from_str(text).expect("tour document"))
        .collect();
    tours.sort_by_key(|tour| tour.order);
    tours
}

pub fn find(id: &str) -> Option<Tour> {
    all().into_iter().find(|tour| tour.id == id)
}

/// What is wrong with a tour, as one line per problem.
pub fn problems(tour: &Tour) -> Vec<String> {
    let Some((bundle, _)) = seed::find_seed(&tour.seed) else {
        return vec![format!("unknown seed {}", tour.seed)];
    };
    let configuration: Value = serde_json::from_str(bundle.configuration).expect("configuration");
    let presentation = bundle.presentation().expect("presentation");
    let names = |key: &str| -> Vec<String> {
        configuration[key].as_array().into_iter().flatten()
            .filter_map(|item| item.as_str().or_else(|| item["name"].as_str()).map(str::to_owned))
            .collect()
    };
    let positions = names("positions");
    let types = names("transaction_types");
    let controls = presentation["actions"].as_array().cloned().unwrap_or_default();
    let mut problems = Vec::new();
    for step in &tour.steps {
        let mut say = |problem: String| problems.push(format!("step {}: {problem}", step.id));
        if !SCREENS.contains(&step.screen.as_str()) {
            say(format!("unknown screen {}", step.screen));
        }
        match (&step.control, &step.values, &step.action) {
            (None, None, None) => {}
            (Some(control), Some(_), Some(action)) => {
                match controls.iter().find(|item| item["id"] == control.as_str()) {
                    None => say(format!("unknown control {control}")),
                    Some(item) => {
                        let fixed = item["transaction_type"].as_str();
                        let same = item["kind"] == action["kind"]
                            && fixed.is_none_or(|t| action["transaction_type"] == t);
                        if !same {
                            let what = action["transaction_type"].as_str()
                                .map_or_else(|| action["kind"].as_str().unwrap_or("").to_owned(),
                                    |t| format!("{} {t}", action["kind"].as_str().unwrap_or("")));
                            say(format!("control {control} does not {what}"));
                        }
                    }
                }
            }
            _ => say("control, values and action go together".into()),
        }
        if let Some(expect) = &step.expect {
            for name in expect.positions.keys().filter(|name| !positions.contains(name)) {
                say(format!("unknown position {name}"));
            }
            for name in expect.new_postings.keys()
                .filter(|name| *name != "adjustment" && !types.contains(name))
            {
                say(format!("unknown transaction type {name}"));
            }
        }
    }
    problems
}
```

Add `mod tours;` to `engine/src/lib.rs` after `mod terms;`.

- [ ] **Step 5: Run the tests**

Run: `cargo test --manifest-path engine/Cargo.toml tests::tours`
Expected: every test passes except `no_tour_has_unpinned_figures`, which fails with "tiered-savings-backdate has figures to pin (Task 4)". That failure is intended and Task 4 fixes it. Mark the test `#[ignore = "Task 4 pins the figures"]` for now and run again: all pass.

- [ ] **Step 6: Commit**

```bash
git add engine/src/tours.rs engine/src/seed.rs engine/src/lib.rs engine/src/tests/tours.rs engine/src/tests/mod.rs engine/fixtures/tours
git commit -m "Bundle guided tour documents and check them against their seed's Account Type"
```

---

### Task 2: `delete_account` in the repository

**Files:**
- Modify: `engine/src/repo/mod.rs` (trait `Accounts`), `engine/src/repo/sqlite.rs`, `engine/src/repo/contract.rs`

**Interfaces:**
- Produces: `Accounts::delete_account(&self, id: &str, revision: i64) -> RepoResult<()>`. It returns `NotFound(Missing::Account)` for an unknown id and `Conflict` when the stored revision differs. The account row is deleted, and its postings, operations and previews go with it through `ON DELETE CASCADE`.

- [ ] **Step 1: Write the failing contract test**

`contract.rs` holds tests that run against every `Store`. Add one to it, using the helpers that file already uses to open an account (read its `open_*` helper and copy its use):

```rust
#[test]
fn deleting_an_account_removes_it_and_its_rows() {
    let store = store();
    let id = opened_account(&store); // the file's existing helper that opens one account at revision 1
    assert_eq!(block_on(store.delete_account(&id, 2)), Err(RepoError::Conflict));
    assert!(block_on(store.account(&id)).unwrap().is_some());
    block_on(store.delete_account(&id, 1)).unwrap();
    assert!(block_on(store.account(&id)).unwrap().is_none());
    assert_eq!(block_on(store.postings(&id, Page { offset: 0, limit: 10 })).unwrap().total, 0);
    assert!(block_on(store.operations(&id)).unwrap().is_empty());
    assert_eq!(block_on(store.delete_account(&id, 1)), Err(RepoError::NotFound(Missing::Account)));
}
```

If the helper has a different name, use it. Don't add a second way to open an account.

- [ ] **Step 2: Run and see it fail**

Run: `cargo test --manifest-path engine/Cargo.toml repository_contract`
Expected: compile error, `no method named delete_account`.

- [ ] **Step 3: Implement**

In `repo/mod.rs`, add to `trait Accounts`:

```rust
    /// Removes an account and everything stored under it, when it is still at `revision`.
    async fn delete_account(&self, id: &str, revision: i64) -> RepoResult<()>;
```

In `repo/sqlite.rs`, in `impl Accounts for SqliteStore`:

```rust
    async fn delete_account(&self, id: &str, revision: i64) -> RepoResult<()> {
        let id = id.to_owned();
        self.with(move |db| {
            // Dropping the transaction on an early return rolls it back.
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(storage)?;
            let stored: Option<i64> = tx
                .query_row("SELECT revision FROM accounts WHERE id = ?1", [&id], |row| row.get(0))
                .optional()
                .map_err(storage)?;
            match stored {
                None => return Err(RepoError::NotFound(Missing::Account)),
                Some(current) if current != revision => return Err(RepoError::Conflict),
                Some(_) => {}
            }
            // postings, operations and previews cascade (foreign_keys is ON).
            tx.execute("DELETE FROM accounts WHERE id = ?1", [&id]).map_err(storage)?;
            tx.commit().map_err(storage)
        })
    }
```

Import `rusqlite::OptionalExtension` if the file doesn't already. Match the exact signature of `self.with` used by `reset` in the same file.

- [ ] **Step 4: Run the contract tests natively and on wasm**

Run: `cargo test --manifest-path engine/Cargo.toml repository_contract`
Expected: PASS.
Run: `cargo test --locked --manifest-path engine/Cargo.toml --target wasm32-unknown-unknown --lib repository_contract`
Expected: PASS (the same command CI runs).

- [ ] **Step 5: Commit**

```bash
git add engine/src/repo
git commit -m "Delete an account and its rows when it is still at the expected revision"
```

---

### Task 3: Tour service: list, read, open, delete

**Files:**
- Modify: `engine/src/service.rs`, `engine/src/tests/tours.rs`

**Interfaces:**
- Consumes: `tours::{all, find}`, `seed::find_seed`, `Accounts::delete_account`.
- Produces: `Service::list_tours() -> Vec<Value>` (each `{id,title,summary,order,steps:<count>}`), `Service::get_tour(id) -> ApiResult<Value>` (the document), `Service::open_tour_account(id) -> ApiResult<Value>` (an `AccountResource`), `Service::delete_account(id, revision) -> ApiResult<()>`, and a private `Service::open_seeded(kind, form, actions, label, account_id) -> ApiResult<Value>` that `seed()` also uses. Unknown tour → `404 tour_not_found` "This tour is unavailable.".

- [ ] **Step 1: Write the failing tests** (append to `engine/src/tests/tours.rs`)

```rust
use crate::service::Service;
use futures::executor::block_on;
use http::StatusCode;
use std::sync::Arc;

fn service() -> Service {
    Service::new(Arc::new(crate::tests::seeded_store()))
}

#[test]
fn listing_tours_gives_a_summary_of_each() {
    let listed = service().list_tours();
    assert_eq!(listed[0]["id"], "tiered-savings-backdate");
    assert_eq!(listed[0]["steps"], 6);
    assert!(listed[0].get("seed").is_none());
}

#[test]
fn a_tour_account_matches_its_seed_and_counts_up_its_label() {
    let service = service();
    let first = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    let second = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    assert_eq!(first["label"], "Tour · Back-value a deposit · 1");
    assert_eq!(second["label"], "Tour · Back-value a deposit · 2");
    assert_ne!(first["id"], second["id"]);
    assert_eq!(first["revision"], 1);
    let seeded = block_on(service.get_account("tiered-savings")).unwrap()["record"]["snapshot"].clone();
    assert_eq!(first["snapshot"]["positions"], seeded["positions"]);
    assert_eq!(first["snapshot"]["businessDate"], seeded["businessDate"]);
}

#[test]
fn an_unknown_tour_is_not_found() {
    let error = block_on(service().open_tour_account("nope")).unwrap_err();
    assert_eq!((error.status, error.code), (StatusCode::NOT_FOUND, "tour_not_found"));
    let error = block_on(service().get_tour("nope")).unwrap_err();
    assert_eq!(error.code, "tour_not_found");
}

#[test]
fn deleting_a_tour_account_leaves_the_others() {
    let service = service();
    let before = block_on(service.list_accounts()).unwrap().len();
    let opened = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    let id = opened["id"].as_str().unwrap();
    let stale = block_on(service.delete_account(id, 2)).unwrap_err();
    assert_eq!(stale.status, StatusCode::PRECONDITION_FAILED);
    block_on(service.delete_account(id, 1)).unwrap();
    assert_eq!(block_on(service.list_accounts()).unwrap().len(), before);
    assert_eq!(block_on(service.get_account(id)).unwrap_err().status, StatusCode::NOT_FOUND);
}
```

Check that `ApiError` exposes `status` and `code` as fields, as `tests/service.rs` uses them. If it uses accessors instead, use those.

- [ ] **Step 2: Run and see them fail**

Run: `cargo test --manifest-path engine/Cargo.toml tests::tours`
Expected: compile errors, `no method named list_tours` and the others.

- [ ] **Step 3: Implement**

In `service.rs`, extract the loop body of `seed()` into:

```rust
    /// Opens an account from an opening form and the actions that follow it, as one
    /// revision-1 commit: nothing is stored when any step fails.
    async fn open_seeded(
        &self,
        kind: &AccountTypeRecord,
        form: OpeningForm,
        actions: Vec<Value>,
        label: String,
        account_id: Option<String>,
    ) -> ApiResult<Value> {
        let (mut view, _) = candidate(kind, OpeningRequest::Form(form))?;
        if !actions.is_empty() {
            let arguments = json!({ "state": view["state"], "actions": actions });
            view = on_type("preview_account_actions", kind, arguments).map_err(rejected)?;
        }
        let preview = self.store_opening(kind, view).await?;
        self.commit(&preview, Commit::Opening { label, account_id }).await
    }
```

Make `seed()` call `self.open_seeded(&kind, seed.form, seed.actions, seed.label, Some(seed.id)).await?;`. Keep its current mapping of failures to `ApiError::internal()`, wrapping with `.map_err(|_| ApiError::internal())?` so seeding behaves as before. Then add:

```rust
    pub fn list_tours(&self) -> Vec<Value> {
        crate::tours::all().iter().map(|tour| json!({
            "id": tour.id, "title": tour.title, "summary": tour.summary,
            "order": tour.order, "steps": tour.steps.len(),
        })).collect()
    }

    pub fn get_tour(&self, id: &str) -> ApiResult<Value> {
        let tour = crate::tours::find(id).ok_or_else(tour_not_found)?;
        serde_json::to_value(tour).map_err(|_| ApiError::internal())
    }

    pub async fn open_tour_account(&self, id: &str) -> ApiResult<Value> {
        let tour = crate::tours::find(id).ok_or_else(tour_not_found)?;
        let (_, seed) = seed::find_seed(&tour.seed).ok_or_else(ApiError::internal)?;
        let kind = self.account_type(&seed.product_revision).await?;
        let prefix = format!("Tour · {} · ", tour.title);
        // One more than the highest number in use, so a deleted account's number
        // is never reused while a higher one exists.
        let highest = self.store.accounts().await?.iter()
            .filter_map(|account| account.label.strip_prefix(&prefix)?.parse::<u32>().ok())
            .max()
            .unwrap_or(0);
        let label = format!("{prefix}{}", highest + 1);
        self.open_seeded(&kind, seed.form, seed.actions, label, None).await
    }

    pub async fn delete_account(&self, id: &str, revision: i64) -> ApiResult<()> {
        Ok(self.store.delete_account(id, revision).await?)
    }
```

and at module level:

```rust
fn tour_not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "tour_not_found", "This tour is unavailable.")
}
```

Labels only need to be distinct, not dense. After "· 1" is deleted, the next opening is "· 1" again if no higher number exists.

- [ ] **Step 4: Run the tests**

Run: `cargo test --manifest-path engine/Cargo.toml`
Expected: PASS, including the existing seeding tests (`reset_then_seeding_restores_the_seed_state`), which prove the extraction changed nothing.

- [ ] **Step 5: Commit**

```bash
git add engine/src/service.rs engine/src/tests/tours.rs
git commit -m "Open a fresh tour account from its bundled seed and delete accounts by revision"
```

---

### Task 4: Run every tour against the engine and pin its figures

**Files:**
- Modify: `engine/src/tests/tours.rs`, `engine/fixtures/tours/tiered-savings-backdate.tour.json`

**Interfaces:**
- Consumes: `Service::{open_tour_account, preview_action, apply_action, get_account}`, `tours::all`.

- [ ] **Step 1: Write the tour runner test**

```rust
use rust_decimal::Decimal;
use std::str::FromStr;

/// Runs a tour's action steps in order and returns, per action step, the
/// positions after it and the rows it added (by type, plus `adjustment`).
fn run(tour: &Tour) -> Vec<(String, serde_json::Value, std::collections::BTreeMap<String, u32>)> {
    let service = service();
    let account = block_on(service.open_tour_account(&tour.id)).unwrap();
    let id = account["id"].as_str().unwrap().to_owned();
    let mut revision = account["revision"].as_i64().unwrap();
    let mut seen = account["snapshot"]["postings"].as_array().unwrap().len();
    let mut results = Vec::new();
    for step in tour.steps.iter().filter(|step| step.action.is_some()) {
        let preview = block_on(service.preview_action(&id, revision, step.action.clone().unwrap()))
            .unwrap_or_else(|error| panic!("{} {}: {error:?}", tour.id, step.id));
        let applied = block_on(service.apply_action(&id, revision, preview["id"].as_str().unwrap())).unwrap();
        revision = applied["revision"].as_i64().unwrap();
        let rows = applied["snapshot"]["postings"].as_array().unwrap();
        let mut added = std::collections::BTreeMap::new();
        for row in &rows[seen..] {
            *added.entry(row["type"].as_str().unwrap().to_owned()).or_insert(0) += 1;
            if row["adjustment"] == true {
                *added.entry("adjustment".to_owned()).or_insert(0) += 1;
            }
        }
        seen = rows.len();
        results.push((step.id.clone(), applied["snapshot"]["positions"].clone(), added));
    }
    results
}

fn amount(positions: &serde_json::Value, name: &str) -> Decimal {
    let found = positions.as_array().unwrap().iter().find(|p| p["name"] == name).unwrap();
    Decimal::from_str(found["amount"].as_str().unwrap()).unwrap().normalize()
}

#[test]
fn every_tour_reaches_its_expected_figures() {
    for tour in tours::all() {
        let results = run(&tour);
        for (step, (id, positions, added)) in
            tour.steps.iter().filter(|step| step.action.is_some()).zip(results)
        {
            let expect = step.expect.as_ref().expect("an action step has expect");
            for (name, value) in &expect.positions {
                assert_eq!(amount(&positions, name), Decimal::from_str(value).unwrap().normalize(),
                    "{} {id}: {name}", tour.id);
            }
            for (name, count) in &expect.new_postings {
                assert_eq!(added.get(name).copied().unwrap_or(0), *count, "{} {id}: {name} rows", tour.id);
            }
        }
    }
}

#[test]
#[ignore = "prints the figures to pin; run with --ignored --nocapture"]
fn print_tour_figures() {
    for tour in tours::all() {
        for (id, positions, added) in run(&tour) {
            println!("{} {id}: {positions} {added:?}", tour.id);
        }
    }
}
```

`every_tour_reaches_its_expected_figures` can't parse `"PIN"` as a decimal yet, so it fails.

- [ ] **Step 2: Print the engine's figures**

Run: `cargo test --manifest-path engine/Cargo.toml print_tour_figures -- --ignored --nocapture`
Expected: one line, `tiered-savings-backdate post-backdated: [{"name":"balance","amount":"…"},…] {"adjustment": n, "daily_interest": m, "deposit": 1}`.

- [ ] **Step 3: Pin them**

In the tour JSON, replace both `"PIN"` values with the printed `balance` and `accrued` amounts, and set `new_postings` to the printed `deposit` and `adjustment` counts, keeping only those two keys. If `adjustment` is 0, the step text's claim about re-accrual rows is wrong. Look at the added rows, which have `daily_interest` types and `adjustment` flags, and correct the `post-backdated` and `adjustments` step text to describe what the ledger actually shows. Remove the `#[ignore]` from `no_tour_has_unpinned_figures`.

- [ ] **Step 4: Run the tour tests**

Run: `cargo test --manifest-path engine/Cargo.toml tests::tours`
Expected: PASS, every test.

- [ ] **Step 5: Commit**

```bash
git add engine/src/tests/tours.rs engine/fixtures/tours
git commit -m "Run each tour against the engine and pin its expected figures"
```

---

### Task 5: Routes, OpenAPI and the TypeScript client

**Files:**
- Modify: `engine/src/router.rs`, `api/openapi.yaml`, `engine/src/tests/router.rs`, `engine/src/tests/conformance.rs`, `src/account-api.ts`, `src/account-browser-api.ts`
- Generated: `api/openapi.json`, `src/api/schema.d.ts` (run `bun run generate:api`)

**Interfaces:**
- Produces: `GET /tours` → `200 TourSummary[]`. `GET /tours/{id}` → `200 Tour`, or `404`. `POST /tours/{id}/accounts` → `201 AccountResource` with `Location` and `ETag` headers, or `404`. `DELETE /accounts/{id}` with `If-Match` → `204`, `404`, `412`, `428` or `400`. On the TS `AccountApi`: `listTours(): Promise<TourSummary[]>`, `getTour(id): Promise<Tour>`, `openTourAccount(id): Promise<AccountResource>`, `deleteAccount(id, revision): Promise<void>`, plus exported types `TourSummary = Schemas['TourSummary']`, `Tour = Schemas['Tour']`, `TourStep = Schemas['TourStep']`.

- [ ] **Step 1: Write the failing router tests** (`engine/src/tests/router.rs`)

```rust
#[test]
fn tours_are_listed_read_and_opened() {
    let app = app();
    let listed = get(&app, "/api/v1/tours");
    assert_eq!(listed.status, 200);
    assert_eq!(listed.body[0]["id"], "tiered-savings-backdate");
    let tour = get(&app, "/api/v1/tours/tiered-savings-backdate");
    assert_eq!(tour.body["steps"][2]["control"], "deposit");
    failed(get(&app, "/api/v1/tours/nope"), 404, "tour_not_found");
    let opened = post(&app, "/api/v1/tours/tiered-savings-backdate/accounts", json!({}));
    assert_eq!(opened.status, 201);
    let id = opened.body["id"].as_str().unwrap();
    assert_eq!(opened.headers["location"], format!("/api/v1/accounts/{id}"));
    failed(post(&app, "/api/v1/tours/nope/accounts", json!({})), 404, "tour_not_found");
}

#[test]
fn an_account_is_deleted_at_its_revision() {
    let app = app();
    let opened = post(&app, "/api/v1/tours/tiered-savings-backdate/accounts", json!({}));
    let uri = format!("/api/v1/accounts/{}", opened.body["id"].as_str().unwrap());
    failed(send(&app, "DELETE", &uri, &[], ""), 428, "revision_required");
    failed(send(&app, "DELETE", &uri, &[("if-match", "\"2\"")], ""), 412, "revision_conflict");
    assert_eq!(send(&app, "DELETE", &uri, &[("if-match", "\"1\"")], "").status, 204);
    failed(send(&app, "DELETE", &uri, &[("if-match", "\"1\"")], ""), 404, "account_not_found");
}
```

`POST /tours/{id}/accounts` takes no body. Check that `post()` sends `{}` and that the handler ignores the body. Accept an empty body or any JSON object, and don't call `json_object` on it.

- [ ] **Step 2: Run and see them fail**

Run: `cargo test --manifest-path engine/Cargo.toml tests::router`
Expected: the two new tests fail with 404 `not_found`. `every_route_is_served_and_names_its_methods` may also fail once ROUTES changes, which is fine.

- [ ] **Step 3: Implement the routes**

In `router.rs`, add to `ROUTES`, keeping the listed order as the `Allow` order:

```rust
    ("GET", "/accounts/{id}"),
    ("DELETE", "/accounts/{id}"),
    …
    ("GET", "/tours"),
    ("GET", "/tours/{id}"),
    ("POST", "/tours/{id}/accounts"),
```

Import `axum::routing::delete`. Change `("/accounts/{id}", get(get_account))` to `("/accounts/{id}", get(get_account).delete(delete_account))` and add:

```rust
        ("/tours", get(list_tours)),
        ("/tours/{id}", get(get_tour)),
        ("/tours/{id}/accounts", post(open_tour_account)),
```

Handlers:

```rust
async fn delete_account(State(service): Shared, Path(id): Path<String>, headers: HeaderMap) -> Reply {
    let revision = expected_revision(&headers)?;
    service.delete_account(&id, revision).await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn list_tours(State(service): Shared) -> Reply {
    Ok(ok(service.list_tours()))
}

async fn get_tour(State(service): Shared, Path(id): Path<String>) -> Reply {
    Ok(ok(service.get_tour(&id)?))
}

async fn open_tour_account(State(service): Shared, Path(id): Path<String>) -> Reply {
    let account = service.open_tour_account(&id).await?;
    let location = format!("{BASE}/accounts/{}", encoded(text(&account["id"])));
    let headers = [(header::LOCATION, location), (header::ETAG, etag(&account))];
    Ok((headers, created(account)).into_response())
}
```

Check that `ok(...)` accepts a `Vec<Value>`, as other list handlers do. If it takes `Value`, wrap with `json!(…)`.

- [ ] **Step 4: Document them in `api/openapi.yaml`**

Under `/accounts/{id}`, add `delete`:

```yaml
    delete:
      operationId: deleteAccount
      summary: Delete an account and everything stored under it
      parameters:
        - { $ref: '#/components/parameters/IfMatch' }
      responses:
        '204':
          description: The account was deleted.
        '400': { $ref: '#/components/responses/BadRequest' }
        '404': { $ref: '#/components/responses/NotFound' }
        '412': { $ref: '#/components/responses/PreconditionFailed' }
        '428': { $ref: '#/components/responses/PreconditionRequired' }
```

Add the paths after `/workspace/import`:

```yaml
  /tours:
    get:
      operationId: listTours
      summary: List the guided tours
      responses:
        '200':
          description: The tours, in order.
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/TourSummary' } }
        '405': { $ref: '#/components/responses/MethodNotAllowed' }

  /tours/{id}:
    parameters:
      - { name: id, in: path, required: true, schema: { type: string } }
    get:
      operationId: getTour
      summary: Read a guided tour
      responses:
        '200':
          description: The tour.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Tour' }
        '404': { $ref: '#/components/responses/NotFound' }
        '405': { $ref: '#/components/responses/MethodNotAllowed' }

  /tours/{id}/accounts:
    parameters:
      - { name: id, in: path, required: true, schema: { type: string } }
    post:
      operationId: openTourAccount
      summary: Open a fresh account for a guided tour from its seed
      responses:
        '201':
          description: The new account.
          headers:
            Location: { schema: { type: string } }
            ETag: { $ref: '#/components/headers/ETag' }
          content:
            application/json:
              schema: { $ref: '#/components/schemas/AccountResource' }
        '404': { $ref: '#/components/responses/NotFound' }
        '405': { $ref: '#/components/responses/MethodNotAllowed' }
```

Copy the `Location` header form from `openAccount`'s 201 if it uses a shared `$ref`. Schemas under `components.schemas`:

```yaml
    TourSummary:
      type: object
      additionalProperties: false
      required: [id, title, summary, order, steps]
      properties:
        id: { type: string }
        title: { type: string }
        summary: { type: string }
        order: { type: integer }
        steps: { type: integer, description: Number of steps. }
    Tour:
      type: object
      additionalProperties: false
      required: [id, title, summary, order, seed, steps]
      properties:
        id: { type: string }
        title: { type: string }
        summary: { type: string }
        order: { type: integer }
        seed: { type: string, description: The bundled seed the tour account opens from. }
        steps: { type: array, items: { $ref: '#/components/schemas/TourStep' } }
    TourStep:
      type: object
      additionalProperties: false
      required: [id, screen, anchor, text]
      properties:
        id: { type: string }
        screen: { type: string, enum: [history, terms, compare] }
        anchor: { type: string, description: A data-tour key on that screen. }
        text: { type: string, description: 'Plain text; {name} placeholders take the step values.' }
        control: { type: string, description: The id of the display action the step uses. }
        values: { type: object, additionalProperties: { type: string } }
        action: { $ref: '#/components/schemas/AccountAction' }
        expect:
          type: object
          additionalProperties: false
          properties:
            positions: { type: object, additionalProperties: { type: string } }
            new_postings: { type: object, additionalProperties: { type: integer } }
```

Run: `bun run generate:api && bun run lint:api`
Expected: `api/openapi.json` and `src/api/schema.d.ts` are regenerated, and lint passes.

- [ ] **Step 5: Exercise every new response in the conformance test**

In `conformance.rs`, add the operation constants:

```rust
const DELETE_ACCOUNT: Operation = ("DELETE", "/accounts/{id}");
const TOURS: Operation = ("GET", "/tours");
const TOUR: Operation = ("GET", "/tours/{id}");
const OPEN_TOUR: Operation = ("POST", "/tours/{id}/accounts");
```

In `every_documented_response_conforms`, use the existing `api.call(operation, uri, headers, body, status)` form, which returns the reply:

```rust
    api.call(TOURS, "/tours", &[], "", 200);
    api.call(TOURS, "/tours", &[JSON], "{}", 405);
    api.call(TOUR, "/tours/tiered-savings-backdate", &[], "", 200);
    api.call(TOUR, "/tours/nope", &[], "", 404);
    api.call(TOUR, "/tours/tiered-savings-backdate", &[JSON], "{}", 405);
    let tour_account = api.call(OPEN_TOUR, "/tours/tiered-savings-backdate/accounts", &[], "", 201);
    api.call(OPEN_TOUR, "/tours/nope/accounts", &[], "", 404);
    api.call(OPEN_TOUR, "/tours/tiered-savings-backdate/accounts", &[], "", 405); // see note
    let tour_uri = format!("/accounts/{}", tour_account.body["id"].as_str().unwrap());
    api.call(DELETE_ACCOUNT, &tour_uri, &[], "", 428);
    api.call(DELETE_ACCOUNT, &tour_uri, &[("if-match", "x")], "", 400);
    api.call(DELETE_ACCOUNT, &tour_uri, &[("if-match", "\"9\"")], "", 412);
    api.call(DELETE_ACCOUNT, &tour_uri, &[("if-match", "\"1\"")], "", 204);
    api.call(DELETE_ACCOUNT, &tour_uri, &[("if-match", "\"1\"")], "", 404);
```

Note: a `405` must go through a method the path doesn't serve. Look at how existing 405 cases choose the method (`api.call` may take the method from the operation tuple). If it does, a 405 case for `POST /tours/{id}/accounts` needs a different form, so copy the pattern the file already uses for `/workspace/reset`'s 405. Each `(operation, status)` pair documented in the YAML must be called once, or `every_documented_response_conforms` reports it as uncovered.

- [ ] **Step 6: Add the client methods**

`src/account-api.ts`: export the three types and add to `AccountApi`:

```ts
  listTours(): Promise<TourSummary[]>;
  getTour(id: string): Promise<Tour>;
  /** Opens a fresh account from the tour's seed. */
  openTourAccount(id: string): Promise<AccountResource>;
  /** Deletes an account at its current revision. */
  deleteAccount(id: string, revision: number): Promise<void>;
```

`src/account-browser-api.ts`, in `createRestAccountApi`, follow the neighbouring methods:

```ts
    listTours: () => result(client.GET('/tours', {})),
    getTour: id => result(client.GET('/tours/{id}', { params: { path: { id } } })),
    openTourAccount: id => result(client.POST('/tours/{id}/accounts', { params: { path: { id } } })),
    deleteAccount: async (id, revision) => {
      await result(client.DELETE('/accounts/{id}', { params: { path: { id }, header: ifMatch(revision) } }));
    },
```

Any other `AccountApi` implementations, such as test doubles found with `grep -rn "AccountApi = {" src e2e`, need the four methods too. Stubs that throw `new Error('not used')` are enough.

- [ ] **Step 7: Run everything**

Run: `cargo test --manifest-path engine/Cargo.toml && bun test src && bun run build`
Expected: all pass, and `tsc` is clean.

- [ ] **Step 8: Commit**

```bash
git add engine/src/router.rs engine/src/tests api src/account-api.ts src/account-browser-api.ts src/api
git commit -m "Serve guided tours and account deletion over the REST API"
```

---

### Task 6: Tour logic in TypeScript

**Files:**
- Create: `src/lib/tour.ts`, `src/lib/tour.test.ts`

**Interfaces:**
- Consumes: `Tour`, `TourStep`, `AccountResource`, `AccountPosting` from `src/account-api.ts`.
- Produces:
  - `fillText(step: TourStep): string`
  - `meetsExpectation(step: TourStep, before: AccountResource, after: AccountResource): boolean`
  - `type TourProgress = { tourId: string; accountId: string; step: number }`
  - `readProgress(storage: Storage): TourProgress | undefined`
  - `writeProgress(storage: Storage, progress: TourProgress | undefined): void`
  - `const TOUR_KEY = 'tour'`

- [ ] **Step 1: Write the failing tests** (`src/lib/tour.test.ts`)

```ts
import { describe, expect, test } from 'bun:test';
import type { AccountResource, TourStep } from '../account-api';
import { fillText, meetsExpectation, readProgress, writeProgress, TOUR_KEY } from './tour';

const step: TourStep = {
  id: 'post', screen: 'history', anchor: 'action:deposit', text: 'Deposit {amount} on {value_date}.',
  control: 'deposit', values: { amount: '1000', value_date: '2026-12-18' },
  action: { kind: 'post', transaction_type: 'deposit', amount: '1000', value_date: '2026-12-18' },
  expect: { positions: { balance: '21034.5' }, new_postings: { deposit: 1, adjustment: 2 } },
};

const row = (type: string, adjustment = false) => ({
  sequence: '1', parent: null, type, valueDate: '2026-12-18', amount: '1', adjustment,
  systemGenerated: false, fullPrecision: false,
});
const account = (balance: string, postings: ReturnType<typeof row>[]) => ({
  id: 'a', label: 'A', revision: 1,
  snapshot: { mode: 'live', positions: [{ name: 'balance', amount: balance, fullPrecision: false }], postings },
}) as unknown as AccountResource;

describe('fillText', () => {
  test('fills placeholders from the values', () => expect(fillText(step)).toBe('Deposit 1000 on 2026-12-18.'));
  test('leaves unknown placeholders', () => expect(fillText({ ...step, text: '{nope}' })).toBe('{nope}'));
});

describe('meetsExpectation', () => {
  const before = account('20034.5', [row('daily_interest')]);
  test('holds when positions and new rows match', () => {
    const after = account('21034.50', [row('daily_interest'), row('deposit'), row('daily_interest', true), row('daily_interest', true)]);
    expect(meetsExpectation(step, before, after)).toBe(true);
  });
  test('fails on a different amount', () => {
    const after = account('20534.5', [row('daily_interest'), row('deposit'), row('daily_interest', true), row('daily_interest', true)]);
    expect(meetsExpectation(step, before, after)).toBe(false);
  });
  test('fails on a different row count', () => {
    const after = account('21034.5', [row('daily_interest'), row('deposit')]);
    expect(meetsExpectation(step, before, after)).toBe(false);
  });
  test('a step without expect always holds', () =>
    expect(meetsExpectation({ ...step, expect: undefined }, before, before)).toBe(true));
});

describe('progress', () => {
  const storage = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k) } as unknown as Storage;
  };
  test('round-trips', () => {
    const s = storage();
    writeProgress(s, { tourId: 't', accountId: 'a', step: 2 });
    expect(readProgress(s)).toEqual({ tourId: 't', accountId: 'a', step: 2 });
  });
  test('clears', () => {
    const s = storage();
    writeProgress(s, { tourId: 't', accountId: 'a', step: 2 });
    writeProgress(s, undefined);
    expect(readProgress(s)).toBeUndefined();
  });
  test('ignores malformed data', () => {
    const s = storage();
    s.setItem(TOUR_KEY, '{"tourId":1}');
    expect(readProgress(s)).toBeUndefined();
    s.setItem(TOUR_KEY, 'not json');
    expect(readProgress(s)).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run and see them fail**

Run: `bun test src/lib/tour.test.ts`
Expected: FAIL, `Cannot find module './tour'`.

- [ ] **Step 3: Implement** (`src/lib/tour.ts`)

```ts
import type { AccountResource, TourStep } from '../account-api';

export const TOUR_KEY = 'tour';
export type TourProgress = { tourId: string; accountId: string; step: number };

export function fillText(step: TourStep): string {
  const values = step.values ?? {};
  return step.text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}

const normal = (text: string) => {
  const [whole, fraction = ''] = text.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? whole + '.' + trimmed : whole;
};

export function meetsExpectation(step: TourStep, before: AccountResource, after: AccountResource): boolean {
  const expect = step.expect;
  if (!expect) return true;
  const positions = after.snapshot.positions;
  for (const [name, value] of Object.entries(expect.positions ?? {})) {
    const found = positions.find(position => position.name === name);
    if (!found || normal(found.amount) !== normal(value)) return false;
  }
  const rowsOf = (account: AccountResource) => account.snapshot.mode === 'live' ? account.snapshot.postings : [];
  const added = rowsOf(after).slice(rowsOf(before).length);
  for (const [name, count] of Object.entries(expect.new_postings ?? {})) {
    const actual = added.filter(row => name === 'adjustment' ? row.adjustment : row.type === name).length;
    if (actual !== count) return false;
  }
  return true;
}

export function readProgress(storage: Storage): TourProgress | undefined {
  try {
    const value = JSON.parse(storage.getItem(TOUR_KEY) ?? 'null') as Partial<TourProgress> | null;
    if (value && typeof value.tourId === 'string' && typeof value.accountId === 'string' && typeof value.step === 'number') {
      return { tourId: value.tourId, accountId: value.accountId, step: value.step };
    }
  } catch { /* malformed: treat as none */ }
  return undefined;
}

export function writeProgress(storage: Storage, progress: TourProgress | undefined) {
  if (progress) storage.setItem(TOUR_KEY, JSON.stringify(progress));
  else storage.removeItem(TOUR_KEY);
}
```

The `normal` helper assumes engine decimals without exponents, which is what the API returns. If `src/lib/position-amount.ts` already exports a decimal normaliser, use that instead.

- [ ] **Step 4: Run the tests**

Run: `bun test src/lib/tour.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tour.ts src/lib/tour.test.ts
git commit -m "Check tour steps against the account and keep tour progress in localStorage"
```

---

### Task 7: Anchors and a prefilled action dialog

**Files:**
- Modify: `src/components/account-actions.tsx`, `src/components/account-action-dialog.tsx`, `src/components/configured-accounts.tsx`, `src/components/posting-table.tsx`

**Interfaces:**
- Produces:
  - `ActionFields` gains `initial?: Record<string, string>`. A value given there wins over the input's default, and for `post` without a fixed type it also selects the `type`.
  - `AccountActionDialog` gains `initial?: Record<string, string>` and passes it to `ActionFields`.
  - The account screen accepts `tourInitial?: { control: string; values: Record<string, string> }` from the tour context (Task 8). When the opened editor's id equals `control`, it passes `values` as `initial`.
  - `data-tour` keys:
    - `positions` on the `PositionSummary` root
    - `position:<name>` on each position section
    - `action:<id>` on each action button
    - `nav:history`, `nav:terms` and `nav:compare` on the section links
    - `ledger` on the Posting history panel
    - `dialog` on the action dialog
    - `dialog:preview`, `dialog:apply` and `dialog:primary` on the dialog's Preview and primary buttons. `dialog:apply` is the primary button.

- [ ] **Step 1: Write the failing Playwright check**

Create `e2e/tour.spec.ts` with its first test. Anchors and prefill are only observable in the browser.

```ts
import { expect, resetWorkspace, test } from './fixtures';

test('the account screen carries tour anchors', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts/tiered-savings');
  for (const key of ['positions', 'position:balance', 'action:deposit', 'nav:terms', 'ledger']) {
    await expect(page.locator(`[data-tour="${key}"]`)).toBeVisible();
  }
  await page.locator('[data-tour="action:deposit"]').click();
  await expect(page.locator('[data-tour="dialog"]')).toBeVisible();
  await expect(page.locator('[data-tour="dialog:preview"]')).toBeVisible();
  await expect(page.locator('[data-tour="dialog:apply"]')).toBeVisible();
});
```

Check how existing specs import `resetWorkspace` and use `page.goto` (relative hash routes against `baseURL`), and match them.

Run: `bunx playwright test e2e/tour.spec.ts --project=chromium`
Expected: FAIL, locator `[data-tour="positions"]` not found.

- [ ] **Step 2: Add the anchors**

- In `posting-table.tsx`, `PositionSummary`: add `data-tour="positions"` to the root `<div className="metrics">`, and `data-tour={'position:' + position.name}` to each position `<section>`.
- In `configured-accounts.tsx`:
  - `actionButton`: `data-tour={'action:' + action.id}` on the `<Button>`. Check that `Button` spreads unknown props onto the `<button>`. If not, add `...props` to `src/components/ui/button.tsx`.
  - Section links: `data-tour="nav:history"`, `"nav:terms"`, `"nav:compare"`.
  - The Posting history panel: `data-tour="ledger"` on its `<section className="panel">`. Find it with `grep -n "Posting history" src/components/configured-accounts.tsx`.
- In `action-dialog.tsx`: `data-tour="dialog"` on the dialog root, `data-tour="dialog:preview"` on the secondary (Preview) button and `data-tour="dialog:apply"` on the primary button. The dialog already distinguishes them through `primaryButton`. Add the attributes where they render.

- [ ] **Step 3: Add prefill**

In `account-actions.tsx`:
- Add `initial?: Record<string, string>` to the props of `ActionInput` and `ActionFields`.
- In `ActionInput`, compute `defaultValue` as `initial?.[input.name] ?? <current expression>`.
- In `ActionFields`, give the `type`, `property` and `date` `<select>`s `defaultValue={initial?.type}`, `initial?.property` and `initial?.date`.
- Pass `initial` down from `ActionFields` to `ActionInput`.

In `account-action-dialog.tsx`, add the `initial?: Record<string, string>` prop and pass it to `<ActionFields … initial={initial} />`.

In `configured-accounts.tsx`, the screen reads the tour context with `useTour()` from Task 8. Until Task 8 lands, declare the prop locally: `const tourInitial: { control: string; values: Record<string, string> } | undefined = undefined;`. Pass `initial={tourInitial?.control === editor.id ? tourInitial.values : undefined}` to `AccountActionDialog`. Task 8 replaces the local constant with the context value.

Task 8's hand-walk test checks prefill end to end, once the tour context supplies the values.

- [ ] **Step 4: Run the browser test and the type check**

Run: `bun run build && bunx playwright test e2e/tour.spec.ts e2e/action-dialog.spec.ts --project=chromium`
Expected: PASS. The action dialog suite still passes, so defaults without `initial` are unchanged.

- [ ] **Step 5: Commit**

```bash
git add src/components e2e/tour.spec.ts
git commit -m "Mark tour anchors on the account screen and let the action dialog start prefilled"
```

---

### Task 8: Tour provider, list and overlay

**Files:**
- Create: `src/components/tour/tour-provider.tsx`, `src/components/tour/tour-overlay.tsx`, `src/components/tour/tour-list.tsx`
- Modify: `src/main.tsx`, `src/components/configured-accounts.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: `AccountApi` (`listTours`, `getTour`, `openTourAccount`, `deleteAccount`, `getAccount`), `fillText`, `meetsExpectation`, `readProgress`, `writeProgress`, and `configuredAccountPath(id)` (already used in `configured-accounts.tsx`; import it from where that file does).
- Produces: `useTour(): TourContext`, where:

```ts
export type ActiveTour = {
  tour: Tour; step: TourStep; index: number; accountId: string;
  next(): void; back(): void; exit(): void; reset(): Promise<void>;
  /** Called by the account screen after an action is applied to the tour account. */
  applied(before: AccountResource, after: AccountResource): void;
  mismatch: boolean; missing: boolean; continueAnyway(): void;
  prefill: { control: string; values: Record<string, string> } | undefined;
};
export type TourContext = { start(tourId: string): Promise<void>; active?: ActiveTour };
```

  Also `<TourProvider api={AccountApi}>`, `<TourOverlay />` and `<TourList api />`.

- [ ] **Step 1: Write the failing Playwright tests** (append to `e2e/tour.spec.ts`)

```ts
test('a visitor starts a tour and walks it by hand', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toContainText('1 of 6');
  await expect(page).toHaveURL(/#\/accounts\/detail\/[^/]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tour · Back-value a deposit · 1');
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('3 of 6');
  // By hand: the dialog opens prefilled.
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await expect(dialog.getByLabel('Amount')).toHaveValue('1000');
  await expect(dialog.getByLabel('Value date')).toHaveValue('2026-12-18');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('4 of 6');
});

test('a reload resumes the tour and exit keeps the account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await page.reload();
  await expect(card).toContainText('2 of 6');
  await card.getByRole('button', { name: 'Exit' }).click();
  await expect(card).toHaveCount(0);
  await page.goto('#/accounts');
  await expect(page.getByRole('link', { name: /Tour · Back-value a deposit · 1/ }).first()).toBeVisible();
});

test('different values bring up the mismatch notice and reset opens a fresh account', async ({ page }) => {
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await page.locator('[data-tour="action:deposit"]').click();
  const dialog = page.locator('[data-tour="dialog"]');
  await dialog.getByLabel('Amount').fill('5');
  await dialog.locator('[data-tour="dialog:preview"]').click();
  await dialog.locator('[data-tour="dialog:apply"]').click();
  await expect(card).toContainText('differs from the tour');
  await card.getByRole('button', { name: 'Reset scenario' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tour · Back-value a deposit · 2');
  await expect(card).toContainText('1 of 6');
});
```

How the Accounts list names its rows (`Open <label>`) is in `src/main.tsx` around line 148. Adjust the link query to it.

Run: `bunx playwright test e2e/tour.spec.ts --project=chromium`
Expected: the three new tests FAIL, with no `Start Back-value a deposit` button.

- [ ] **Step 2: Implement `tour-provider.tsx`**

```tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AccountApi, AccountResource, Tour } from '../../account-api';
import { meetsExpectation, readProgress, writeProgress, type TourProgress } from '../../lib/tour';
import { configuredAccountPath } from '../configured-accounts'; // use the module configured-accounts imports it from

const Context = createContext<TourContext>({ start: async () => { throw new Error('No TourProvider'); } });
export const useTour = () => useContext(Context);

const screenPath = (accountId: string, screen: string) =>
  configuredAccountPath(accountId) + (screen === 'history' ? '' : '/' + screen);

export function TourProvider({ api, children }: { api: AccountApi; children: ReactNode }) {
  const [progress, setProgress] = useState<TourProgress | undefined>(() => readProgress(localStorage));
  const [tour, setTour] = useState<Tour>();
  const [mismatch, setMismatch] = useState(false);
  const [missing, setMissing] = useState(false);

  const save = useCallback((next: TourProgress | undefined) => {
    writeProgress(localStorage, next);
    setProgress(next);
    setMismatch(false);
  }, []);

  useEffect(() => {
    if (!progress) { setTour(undefined); return; }
    let active = true;
    void api.getTour(progress.tourId).then(value => { if (active) setTour(value); })
      .catch(() => { if (active) save(undefined); });
    // A tour account that was deleted or reset elsewhere is offered a restart.
    void api.getAccount(progress.accountId).then(() => active && setMissing(false))
      .catch(() => { if (active) setMissing(true); });
    return () => { active = false; };
  }, [api, progress?.tourId, progress?.accountId, save]);

  const step = tour && progress ? tour.steps[progress.step] : undefined;

  // Each step routes to its screen.
  useEffect(() => {
    if (!step || !progress) return;
    const target = '#' + screenPath(progress.accountId, step.screen);
    if (location.hash !== target) location.hash = target;
  }, [step, progress]);

  const start = useCallback(async (tourId: string) => {
    const account = await api.openTourAccount(tourId);
    save({ tourId, accountId: account.id, step: 0 });
  }, [api, save]);

  const active = useMemo<ActiveTour | undefined>(() => {
    if (!tour || !progress || !step) return undefined;
    const go = (index: number) => {
      if (index >= tour.steps.length) { save(undefined); return; }
      save({ ...progress, step: Math.max(0, index) });
    };
    return {
      tour, step, index: progress.step, accountId: progress.accountId, mismatch, missing,
      next: () => go(progress.step + 1),
      back: () => go(progress.step - 1),
      exit: () => save(undefined),
      // Open the fresh account first, so a failure leaves the old one in place.
      reset: async () => {
        const previous = progress.accountId;
        const current = await api.getAccount(previous).catch(() => undefined);
        await start(tour.id);
        if (current) await api.deleteAccount(previous, current.record.revision).catch(() => undefined);
      },
      applied: (before, after) => {
        if (!step.action) return;
        if (meetsExpectation(step, before, after)) go(progress.step + 1);
        else setMismatch(true);
      },
      continueAnyway: () => go(progress.step + 1),
      prefill: step.control && step.values ? { control: step.control, values: step.values as Record<string, string> } : undefined,
    };
  }, [tour, progress, step, mismatch, missing, save, start, api]);

  const value = useMemo<TourContext>(() => ({ start, active }), [start, active]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
```

`TourList` uses `start` even when no tour is running. Everything else reads `useTour().active`.

- [ ] **Step 3: Implement `tour-overlay.tsx`**

```tsx
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fillText } from '../../lib/tour';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';
import { playStep } from './tour-driver';

function useAnchorRect(anchor: string | undefined) {
  const [rect, setRect] = useState<DOMRect>();
  useLayoutEffect(() => {
    if (!anchor) return;
    let frame = 0;
    const measure = () => {
      const element = document.querySelector(`[data-tour="${CSS.escape(anchor)}"]`);
      setRect(element?.getBoundingClientRect());
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [anchor]);
  return rect;
}

export function TourOverlay() {
  const active = useTour().active;
  const rect = useAnchorRect(active?.step.anchor);
  const card = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { card.current?.focus(); }, [active?.index]);
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') active.exit(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [active]);
  useEffect(() => {
    if (rect) document.querySelector(`[data-tour="${CSS.escape(active!.step.anchor)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active?.step.anchor, Boolean(rect)]);
  if (!active) return null;
  const { tour, step, index } = active;
  const onNext = async () => {
    if (!step.action) { active.next(); return; }
    setPlaying(true);
    try { await playStep(step); } finally { setPlaying(false); }
    // The account screen's onApplied calls active.applied, which advances or flags a mismatch.
  };
  const pad = 6;
  return <>
    {rect && <div className="tour-spotlight" aria-hidden="true" style={{
      top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2,
    }} />}
    <div ref={card} tabIndex={-1} role="dialog" aria-modal="false" aria-label="Guided tour" className="tour-card"
      style={rect && innerWidth >= 640 ? { top: Math.min(rect.bottom + 12, innerHeight - 220), left: Math.max(12, Math.min(rect.left, innerWidth - 372)) } : undefined}
      onKeyDown={event => { if (event.key === 'Enter' && event.target === card.current) void onNext(); }}>
      <p className="tour-progress">{tour.title} · {index + 1} of {tour.steps.length}</p>
      <p aria-live="polite">{fillText(step)}</p>
      {active.missing && <p role="alert">This tour's account is gone. Reset the scenario to start again.</p>}
      {active.mismatch && <p role="alert">The account now differs from the tour.
        <Button variant="outline" onClick={active.continueAnyway}>Continue anyway</Button></p>}
      <div className="tour-buttons">
        <Button variant="outline" onClick={active.back} disabled={index === 0 || playing}>Back</Button>
        <Button onClick={() => void onNext()} disabled={playing || active.missing}>{index + 1 === tour.steps.length ? 'Finish' : 'Next'}</Button>
        <Button variant="outline" onClick={() => void active.reset()} disabled={playing}>Reset scenario</Button>
        <Button variant="ghost" onClick={active.exit}>Exit</Button>
      </div>
    </div>
  </>;
}
```

`playStep` comes from Task 9. For this task, create `tour-driver.ts` exporting `export async function playStep(_step: TourStep): Promise<void> { throw new Error('Task 9'); }` so the build passes. The hand-walk test doesn't press Next on an action step.

`src/styles.css` (use the existing CSS variables; check their names at the top of the file):

```css
.tour-spotlight { position: fixed; z-index: 60; border-radius: 10px; pointer-events: none;
  box-shadow: 0 0 0 9999px rgb(15 23 42 / 0.45); transition: all 180ms ease; }
.tour-card { position: fixed; z-index: 61; width: 360px; max-width: calc(100vw - 24px); right: 24px; bottom: 24px;
  background: var(--panel, #fff); border-radius: 12px; padding: 16px; box-shadow: 0 12px 32px rgb(15 23 42 / 0.25); }
.tour-card[style*="top"] { right: auto; bottom: auto; }
.tour-progress { font-size: 0.8rem; color: var(--muted, #64748b); margin: 0 0 6px; }
.tour-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
@media (max-width: 639px) { .tour-card { left: 12px !important; right: 12px; bottom: 12px; top: auto !important; width: auto; } }
@media (prefers-reduced-motion: reduce) { .tour-spotlight { transition: none; } }
```

- [ ] **Step 4: Implement `tour-list.tsx` and wire them in**

```tsx
import { useEffect, useState } from 'react';
import type { AccountApi, TourSummary } from '../../account-api';
import { Button } from '../ui/button';
import { useTour } from './tour-provider';

export function TourList({ api }: { api: AccountApi }) {
  const tour = useTour();
  const [tours, setTours] = useState<TourSummary[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { void api.listTours().then(setTours).catch(failure => setError(String(failure))); }, [api]);
  if (!tours.length) return error ? <p role="alert">{error}</p> : null;
  return <section className="panel" id="guided-tour" aria-labelledby="guided-tour-title">
    <div className="panel-head"><h2 id="guided-tour-title">Guided tour</h2></div>
    <ul className="panel-body tour-list">{tours.map(item => <li key={item.id}>
      <strong>{item.title}</strong> <span>{item.steps} steps</span><p>{item.summary}</p>
      <Button aria-label={'Start ' + item.title} onClick={() => void tour.start(item.id).catch(failure => setError(String(failure)))}>Start</Button>
    </li>)}</ul>
  </section>;
}
```

In `src/main.tsx`:
- Wrap the app's root element in `<TourProvider api={browserAccountApi}>`, using the same `api` the pages get.
- Render `<TourOverlay />` once inside it, after the page content.
- Render `<TourList api={…} />` at the top of the Accounts page, above the accounts table.
- Add a `Tour` link to the top bar next to the existing nav links (`href="#/accounts"`, which scrolls to `#guided-tour`). A plain link to `#/accounts` followed by `document.getElementById('guided-tour')?.scrollIntoView()` in its `onClick` is enough.

In `configured-accounts.tsx`:
- Replace the Task 7 placeholder with `const tour = useTour().active; const tourInitial = tour?.accountId === id ? tour.prefill : undefined;`.
- In `onApplied`, call `if (tour?.accountId === id) tour.applied(loaded.record, updated);` before `setLoaded`, where `loaded.record` is the state before.

- [ ] **Step 5: Run the browser tests**

Run: `bun run build && bunx playwright test e2e/tour.spec.ts --project=chromium`
Expected: PASS for the anchor test and the three new tests.

- [ ] **Step 6: Commit**

```bash
git add src e2e/tour.spec.ts
git commit -m "Start, walk, resume, reset and exit a guided tour over the real account screen"
```

---

### Task 9: The animated Next

**Files:**
- Modify: `src/components/tour/tour-driver.ts`, `src/styles.css`
- Test: `e2e/tour.spec.ts`

**Interfaces:**
- Produces: `playStep(step: TourStep, options?: { reducedMotion?: boolean }): Promise<void>`. It clicks `[data-tour="action:<control>"]`, waits for `[data-tour="dialog"]`, types each `values` entry into the control named by that key, clicks `dialog:preview`, waits for the preview table, pauses, then clicks `dialog:apply`. It resolves when the dialog closes. It rejects with a message if an element doesn't appear within 5 s.

- [ ] **Step 1: Write the failing Playwright test**

```ts
test('Next plays an action step through the real dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 0; i < 2; i++) await card.getByRole('button', { name: 'Next' }).click();
  await card.getByRole('button', { name: 'Next' }).click();
  await expect(card).toContainText('4 of 6');
  await expect(page.locator('[data-tour="ledger"]')).toContainText('2026-12-18');
});

test('the whole tour plays with Next alone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  for (let i = 1; i < 6; i++) {
    await expect(card).toContainText(`${i} of 6`);
    await expect(page.locator('.tour-spotlight')).toBeVisible();
    await card.getByRole('button', { name: 'Next' }).click();
  }
  await card.getByRole('button', { name: 'Finish' }).click();
  await expect(card).toHaveCount(0);
});
```

Run: `bunx playwright test e2e/tour.spec.ts --project=chromium -g "Next"`
Expected: FAIL, "Task 9" error from the stub.

- [ ] **Step 2: Implement `tour-driver.ts`**

```ts
import type { TourStep } from '../../account-api';

const TIMEOUT = 5000;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function find(selector: string, within: ParentNode = document): Promise<HTMLElement> {
  const started = performance.now();
  while (performance.now() - started < TIMEOUT) {
    const element = within.querySelector<HTMLElement>(selector);
    if (element && !element.hasAttribute('disabled') && element.getAttribute('aria-disabled') !== 'true') return element;
    await sleep(50);
  }
  throw new Error('The tour could not find ' + selector + '. Reset the scenario to start again.');
}

function pointer(): HTMLElement {
  let element = document.querySelector<HTMLElement>('.tour-pointer');
  if (!element) {
    element = document.createElement('div');
    element.className = 'tour-pointer';
    element.setAttribute('aria-hidden', 'true');
    document.body.append(element);
  }
  return element;
}

async function moveTo(target: HTMLElement, still: boolean) {
  target.scrollIntoView({ block: 'nearest' });
  if (still) return;
  const rect = target.getBoundingClientRect();
  const hand = pointer();
  hand.style.transform = `translate(${rect.left + rect.width / 2}px, ${rect.top + rect.height / 2}px)`;
  await sleep(450);
}

async function click(target: HTMLElement, still: boolean) {
  await moveTo(target, still);
  target.focus();
  target.click();
}

/** Sets a value the way typing would, so React's onChange and FormData see it. */
function setValue(field: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

async function type(field: HTMLInputElement | HTMLSelectElement, value: string, still: boolean) {
  await moveTo(field, still);
  field.focus();
  // Date inputs and selects take whole values; text fields are typed character by character.
  if (still || field instanceof HTMLSelectElement || field.type === 'date') { setValue(field, value); return; }
  setValue(field, '');
  for (let i = 1; i <= value.length; i++) { setValue(field, value.slice(0, i)); await sleep(70); }
}

export async function playStep(step: TourStep, options: { reducedMotion?: boolean } = {}) {
  if (!step.control) return;
  const still = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    await click(await find(`[data-tour="action:${CSS.escape(step.control)}"]`), still);
    const dialog = await find('[data-tour="dialog"]');
    for (const [name, value] of Object.entries(step.values ?? {})) {
      const field = await find(`[name="${CSS.escape(name)}"]`, dialog) as HTMLInputElement | HTMLSelectElement;
      await type(field, String(value), still);
    }
    await click(await find('[data-tour="dialog:preview"]', dialog), still);
    await find('table', dialog);
    if (!still) await sleep(1200);
    await click(await find('[data-tour="dialog:apply"]', dialog), still);
    const started = performance.now();
    while (document.contains(dialog) && performance.now() - started < TIMEOUT) await sleep(50);
  } finally {
    document.querySelector('.tour-pointer')?.remove();
  }
}
```

If the preview of a `post` doesn't render a `<table>`, check `account-action-dialog.tsx` for what it renders. Wait for `[data-tour="dialog:preview-result"]` instead and add that attribute to the preview body.

Style:

```css
.tour-pointer { position: fixed; top: 0; left: 0; z-index: 62; width: 18px; height: 18px; margin: -9px 0 0 -9px;
  border-radius: 50%; background: rgb(37 99 235 / 0.85); box-shadow: 0 0 0 6px rgb(37 99 235 / 0.25);
  pointer-events: none; transition: transform 420ms cubic-bezier(.3,.7,.2,1); }
```

Errors from `playStep` must show in the card. In `TourOverlay.onNext`, catch the error and set a `failure` state rendered as `<p role="alert">{failure}</p>`.

- [ ] **Step 3: Run the tests**

Run: `bun run build && bunx playwright test e2e/tour.spec.ts --project=chromium`
Expected: PASS, every tour test.

- [ ] **Step 4: Watch it once with motion on**

Run `bun run dev`, open `http://127.0.0.1:5173/#/accounts` in the browser pane, start the tour and press Next through it. Check that the pointer glides, the amount is typed character by character, the preview stays visible for about a second, and the step then advances. Fix anything that looks broken before committing.

- [ ] **Step 5: Commit**

```bash
git add src/components/tour src/styles.css e2e/tour.spec.ts
git commit -m "Animate a tour step through the real action dialog when the visitor presses Next"
```

---

### Task 10: Keyboard, narrow screens, all browsers

**Files:**
- Modify: `e2e/tour.spec.ts`, and `src/components/tour/*` for whatever the tests find

- [ ] **Step 1: Write the tests**

```ts
test('the tour works from the keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  await expect(card).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toContainText('2 of 6');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});

test('at 375 px the card docks to the bottom and the anchor stays visible', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await resetWorkspace(page);
  await page.goto('#/accounts');
  await page.getByRole('button', { name: 'Start Back-value a deposit' }).click();
  const card = page.getByRole('dialog', { name: 'Guided tour' });
  const box = (await card.boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(812 - 24);
  await expect(page.locator('[data-tour="positions"]')).toBeInViewport();
});
```

- [ ] **Step 2: Run in all three engines**

Run: `bun run build && bunx playwright test e2e/tour.spec.ts`
Expected: PASS in Chromium, Firefox and WebKit. Fix what fails in the tour components, not in the tests. Firefox sometimes needs `requestSubmit` rather than `click()` on form buttons, so check the existing specs' comments for known engine quirks.

- [ ] **Step 3: Run the full suites**

Run: `cargo test --manifest-path engine/Cargo.toml && bun test src && bunx playwright test --project=chromium`
Expected: all pass. The new tour accounts don't disturb `catalog.spec.ts` or `seed-coverage.spec.ts`, because each test resets the workspace.

- [ ] **Step 4: Commit**

```bash
git add e2e/tour.spec.ts src/components/tour
git commit -m "Check the guided tour from the keyboard, at 375 px, and in every engine"
```

---

### Task 11: Record the slice and verify on Pages

**Files:**
- Modify: `PLAN.md`, `INFORMATION-ARCHITECTURE.md`, `docs/superpowers/specs/2026-12-15-guided-tour-design.md`

- [ ] **Step 1: Document**

- `INFORMATION-ARCHITECTURE.md`: after the line about optional walkthroughs (line 104), add a short **Guided tour** paragraph. Visitors start a tour from the Accounts page or the top bar. A tour opens its own account, highlights each control, prefills its dialog, and can play the step itself. Reset discards the tour account and Exit keeps it.
- `PLAN.md`, *Optional walkthroughs*: add a row note to Tiered savings, "**Shipped** as a guided tour (slice 1)" with the date, a link to the spec, and what was checked. Fill in the date and checks when Step 3 is done.

- [ ] **Step 2: Merge and push**

Run the full checks from Task 10 Step 3 once more on the rebased branch. Then fast-forward `main` and push, as autonomous delivery says. Wait for the Pages workflow to finish (`gh run watch` on the run the push started).

- [ ] **Step 3: Verify on the deployed site**

In the browser pane, open the Pages URL (from `gh api repos/FreeSideNomad/transaction-rules-demo/pages --jq .html_url`) on a returning profile. Check that:
- the tour list appears
- the tour plays through with Next, with motion on
- a reload mid-tour resumes
- Reset opens "· 2"

Record what was and wasn't checked in PLAN.md's row, commit and push.

```bash
git add PLAN.md INFORMATION-ARCHITECTURE.md docs/superpowers/specs/2026-12-15-guided-tour-design.md
git commit -m "Record the first guided tour as shipped"
```
