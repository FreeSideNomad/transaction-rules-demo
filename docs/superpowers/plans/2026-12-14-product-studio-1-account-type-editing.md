# Product Studio slice 1: Account Type and presentation editing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group Account Type revisions into numbered lineages, publish a revision from an edited base (with conflict detection), and give Product Studio list, revision and edit pages; account detail names the revision it is bound to.

**Architecture:** Migration `0003` adds `lineage`, `number`, `base_revision`, `note` to `account_types`. The SQLite repository assigns `number` inside the insert transaction and refuses a stale base. The service derives `lineage` from `configuration.name`, backfills old rows at startup, and returns the new fields in `PublishedAccountType`. React gets three Studio pages under `#/studio/account-types/…`.

**Tech Stack:** Rust 2024 (`axum`, `rusqlite`, `transaction-rules =0.3.1`), OpenAPI 3.1 (`api/openapi.yaml` → `bun run generate:api`), React 19 + TypeScript, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-product-studio-design.md` (slice 1). Calendar bindings (`calendars` on the resource, migration for `calendar_revisions`) are slice 3 and are **not** part of this plan.

## Global Constraints

- The schema uses only SQL that SQLite and PostgreSQL share (no `json_extract`, no `AUTOINCREMENT`).
- Revisions are immutable: no update of `configuration`, `descriptor` or `presentation` ever; the backfill only writes `lineage`/`number` where `lineage IS NULL`.
- Accounts stay bound to the `product_revision` they opened with.
- `api/openapi.yaml` is hand-written; after editing it run `bun run lint:api && bun run generate:api` and commit `api/openapi.json` and `src/api/schema.d.ts` with it (CI fails on a diff).
- Native tests: `cargo test --locked --manifest-path engine/Cargo.toml` (run from the repo root). They must all pass before each commit.
- Front end checks: `bun run build` (runs `tsc --noEmit`). E2E: `bun run build:engine` once, then `bunx playwright test --project chromium`.
- Commit messages: imperative sentence, no prefix, end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- UI copy: sentence case, "Account Type" capitalised as in existing screens, "revision N" lower-case in running text.

---

### Task 1: Lineage, numbering and stale-base refusal in the repository

**Files:**
- Create: `engine/migrations/0003_account_type_lineage.sql`
- Modify: `engine/src/repo/mod.rs` (records, `RepoError`, `AccountTypes` trait)
- Modify: `engine/src/repo/sqlite.rs` (migrations list, `ACCOUNT_TYPES` select, row mapping, insert, new `backfill_lineage`)
- Modify: `engine/src/repo/contract.rs` (`sample_type`, new contract cases, `run_all`)
- Modify: `engine/src/api_error.rs` (map `RepoError::Stale`)
- Modify: `engine/src/service.rs` (only to compile: fill the new `NewAccountType` fields; real logic is Task 2)

**Interfaces:**
- Produces:
  ```rust
  pub struct AccountTypeRecord { pub revision: String, pub configuration: Value, pub descriptor: Value,
      pub presentation: Option<Value>, pub lineage: String, pub number: i64,
      pub base_revision: Option<String>, pub note: Option<String> }
  pub struct NewAccountType { pub revision: Option<String>, pub configuration: Value, pub descriptor: Value,
      pub presentation: Option<Value>, pub lineage: String, pub base_revision: Option<String>, pub note: Option<String> }
  pub enum RepoError { NotFound(Missing), Conflict, Stale, Storage(String) }
  // AccountTypes gains:
  async fn backfill_lineage(&self) -> RepoResult<u64>; // rows changed
  async fn latest_in_lineage(&self, lineage: &str) -> RepoResult<Option<AccountTypeRecord>>;
  ```
  `insert_account_type` semantics: `number = 1 + max(number) in lineage` (1 for a new lineage). If `base_revision` is `Some(b)` and `b` is not the revision with the highest `number` in `lineage`, return `RepoError::Stale` and insert nothing. A duplicate `revision` id still returns `RepoError::Conflict`.
  `RepoError::Stale` maps to HTTP `409`, code `revision_conflict`, detail `"Another revision of this Account Type was published first. Start again from the latest revision."`.

- [ ] **Step 1: Write the migration**

`engine/migrations/0003_account_type_lineage.sql`:
```sql
ALTER TABLE account_types ADD COLUMN lineage TEXT;
ALTER TABLE account_types ADD COLUMN number INTEGER;
ALTER TABLE account_types ADD COLUMN base_revision TEXT;
ALTER TABLE account_types ADD COLUMN note TEXT;
CREATE UNIQUE INDEX account_types_lineage_number ON account_types (lineage, number);
```
Register it in `MIGRATIONS` in `engine/src/repo/sqlite.rs` as `(3, include_str!("../../migrations/0003_account_type_lineage.sql"))`.

- [ ] **Step 2: Write the failing contract tests**

In `engine/src/repo/contract.rs` change `sample_type` to take the lineage from the configuration name and add `lineage: "reserve".into(), base_revision: None, note: None`. Add a helper and three cases, and call them from `run_all`:

```rust
pub fn sample_in(lineage: &str, revision: Option<&str>, base: Option<&str>) -> NewAccountType {
    NewAccountType {
        revision: revision.map(str::to_owned),
        configuration: json!({ "name": lineage, "positions": ["cash"] }),
        descriptor: json!({ "name": lineage, "positions": ["cash"] }),
        presentation: None,
        lineage: lineage.into(),
        base_revision: base.map(str::to_owned),
        note: None,
    }
}

async fn lineages_are_numbered_in_publish_order(store: &dyn Store) {
    store.reset().await.unwrap();
    let a1 = store.insert_account_type(sample_in("alpha", Some("a1"), None)).await.unwrap();
    let b1 = store.insert_account_type(sample_in("beta", Some("b1"), None)).await.unwrap();
    let mut second = sample_in("alpha", Some("a2"), Some("a1"));
    second.note = Some("Rates: interest".into());
    let a2 = store.insert_account_type(second).await.unwrap();
    assert_eq!((a1.number, b1.number, a2.number), (1, 1, 2));
    assert_eq!(a2.base_revision.as_deref(), Some("a1"));
    let read = store.account_type("a2").await.unwrap().unwrap();
    assert_eq!((read.lineage.as_str(), read.number, read.note.as_deref()), ("alpha", 2, Some("Rates: interest")));
    assert_eq!(store.latest_in_lineage("alpha").await.unwrap().unwrap().revision, "a2");
    assert_eq!(store.latest_in_lineage("gamma").await.unwrap(), None);
    // Without a base a revision still goes on top of its lineage.
    let a3 = store.insert_account_type(sample_in("alpha", None, None)).await.unwrap();
    assert_eq!(a3.number, 3);
}

async fn a_stale_base_is_refused_and_changes_nothing(store: &dyn Store) {
    store.reset().await.unwrap();
    store.insert_account_type(sample_in("alpha", Some("a1"), None)).await.unwrap();
    store.insert_account_type(sample_in("alpha", Some("a2"), Some("a1"))).await.unwrap();
    let stale = store.insert_account_type(sample_in("alpha", Some("a3"), Some("a1"))).await;
    assert!(matches!(stale, Err(RepoError::Stale)));
    assert_eq!(store.account_type("a3").await.unwrap(), None);
    assert_eq!(store.account_types().await.unwrap().len(), 2);
}

async fn backfill_numbers_rows_without_a_lineage(store: &dyn Store) {
    store.reset().await.unwrap();
    store.insert_account_type(sample_in("alpha", Some("a1"), None)).await.unwrap();
    // Nothing to do when every row has a lineage.
    assert_eq!(store.backfill_lineage().await.unwrap(), 0);
}
```

Add a SQLite-only test of the backfill on rows written before migration 3 in `engine/src/repo/sqlite.rs`'s existing `#[cfg(test)]` module (or create `#[cfg(test)] mod tests` at the bottom if there is none). It uses `SqliteStore::connection()`:

```rust
#[test]
fn backfill_numbers_old_rows_by_name_in_publish_order() {
    let store = SqliteStore::in_memory().unwrap();
    {
        let db = store.connection();
        for (seq, revision, name) in [(1, "s1", "savings"), (2, "m1", "mortgage"), (3, "s2", "savings")] {
            db.execute(
                "INSERT INTO account_types (revision, configuration, descriptor, created_seq) VALUES (?1, ?2, '{}', ?3)",
                params![revision, format!(r#"{{"name":"{name}"}}"#), seq],
            ).unwrap();
        }
    }
    assert_eq!(futures::executor::block_on(store.backfill_lineage()).unwrap(), 3);
    let s2 = futures::executor::block_on(store.account_type("s2")).unwrap().unwrap();
    assert_eq!((s2.lineage.as_str(), s2.number), ("savings", 2));
    let m1 = futures::executor::block_on(store.account_type("m1")).unwrap().unwrap();
    assert_eq!((m1.lineage.as_str(), m1.number, m1.base_revision), ("mortgage", 1, None));
    assert_eq!(futures::executor::block_on(store.backfill_lineage()).unwrap(), 0);
}
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `cargo test --locked --manifest-path engine/Cargo.toml repo`
Expected: compile errors (`lineage` field missing, `backfill_lineage` not found).

- [ ] **Step 4: Implement**

`engine/src/repo/mod.rs`: add the fields and the variant shown under Interfaces, and the two trait methods with doc comments:
```rust
/// Gives rows written before lineages existed their lineage (`configuration.name`)
/// and number, in publish order. Returns how many rows changed.
async fn backfill_lineage(&self) -> RepoResult<u64>;
/// The revision with the highest number in a lineage.
async fn latest_in_lineage(&self, lineage: &str) -> RepoResult<Option<AccountTypeRecord>>;
```

`engine/src/repo/sqlite.rs`:
- `ACCOUNT_TYPES` becomes `"SELECT revision, configuration, descriptor, presentation, COALESCE(lineage, ''), COALESCE(number, 0), base_revision, note FROM account_types"`; extend `AccountTypeRow`, `account_type_row` and `to_account_type` accordingly.
- `account_types()` keeps `ORDER BY created_seq` (check the existing query and keep its order clause).
- In `insert_account_type`, inside the existing immediate transaction and before the insert:
  ```rust
  let latest: Option<String> = tx.query_row(
      "SELECT revision FROM account_types WHERE lineage = ?1 ORDER BY number DESC LIMIT 1",
      [&new.lineage], |r| r.get(0)).optional().map_err(storage)?;
  if let Some(base) = &new.base_revision && latest.as_deref() != Some(base.as_str()) {
      return Err(RepoError::Stale);
  }
  let number: i64 = tx.query_row(
      "SELECT COALESCE(MAX(number), 0) + 1 FROM account_types WHERE lineage = ?1",
      [&new.lineage], |r| r.get(0)).map_err(storage)?;
  ```
  and insert `lineage, number, base_revision, note` alongside the existing columns. Return them in the record.
- `latest_in_lineage`: `{ACCOUNT_TYPES} WHERE lineage = ?1 ORDER BY number DESC LIMIT 1`.
- `backfill_lineage`: in one immediate transaction, select `revision, configuration` `WHERE lineage IS NULL ORDER BY created_seq`; for each, `name = configuration["name"].as_str().unwrap_or("")`, compute `COALESCE(MAX(number),0)+1` for that lineage, `UPDATE account_types SET lineage = ?1, number = ?2 WHERE revision = ?3 AND lineage IS NULL`; count updates; commit.

`engine/src/api_error.rs`: add the `RepoError::Stale` arm (409 `revision_conflict`, detail as in Interfaces). `StatusCode::CONFLICT`.

`engine/src/service.rs`: wherever `NewAccountType { … }` is built (seed and `publish_type`), add `lineage: lineage_of(&configuration), base_revision: None, note: None` with
```rust
/// The lineage of a configuration is its engine name.
fn lineage_of(configuration: &Value) -> String {
    configuration["name"].as_str().unwrap_or_default().to_owned()
}
```
(compute before `configuration` is moved). Fix any other construction sites the compiler names (tests included).

- [ ] **Step 5: Run the tests**

Run: `cargo test --locked --manifest-path engine/Cargo.toml`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add engine/migrations/0003_account_type_lineage.sql engine/src
git commit -m "Number Account Type revisions within their lineage and refuse a stale base"
```

---

### Task 2: Publish from a base revision through the service, router and contract

**Files:**
- Modify: `engine/src/service.rs`
- Modify: `engine/src/router.rs` (`submitted_type` → also `base_revision`, `note`; `list_types` lineage query)
- Modify: `api/openapi.yaml`; regenerate `api/openapi.json`, `src/api/schema.d.ts`
- Test: `engine/src/tests/service.rs`, `engine/src/tests/router.rs`, `engine/src/tests/conformance.rs`

**Interfaces:**
- Consumes: Task 1 records, `RepoError::Stale`, `latest_in_lineage`, `backfill_lineage`.
- Produces (Rust):
  ```rust
  pub struct Publication { pub configuration: Value, pub presentation: Option<Value>,
      pub base_revision: Option<String>, pub note: Option<String> }
  impl Service {
      pub async fn publish_type(&self, publication: Publication) -> ApiResult<Value>;
      pub async fn list_types(&self, lineage: Option<&str>) -> ApiResult<Vec<Value>>;
  }
  ```
  `PublishedAccountType` JSON gains `lineage: string`, `number: integer`, `base_revision: string|null`, `note: string|null` (all required in the schema).
  Errors: unknown `base_revision` → 404 `account_type_not_found`; base in another lineage → 422 `lineage_mismatch` with diagnostic `{path: "/base_revision", code: "lineage_mismatch", message: "The base revision belongs to <lineage>, not <lineage>."}`; stale base → 409 `revision_conflict`; `note` longer than 200 characters → 422 `note_too_long` with diagnostic path `/note`. A blank note (after trim) is stored as `null`.
  `ensure_seeded` calls `self.store.backfill_lineage()` on the already-seeded path (alongside the presentation backfill).

- [ ] **Step 1: Write the failing service tests** (append to `engine/src/tests/service.rs`; update existing `publish_type(x, y)` calls to `publish_type(Publication { configuration: x, presentation: y, base_revision: None, note: None })` — add a local helper `fn publication(configuration: Value, presentation: Option<Value>) -> Publication` and use it everywhere)

```rust
#[test]
fn seeded_revisions_are_the_first_of_their_lineage() {
    let service = seeded();
    let savings = block_on(service.get_type("tiered-savings-v2")).unwrap();
    assert_eq!(savings["lineage"], "tiered_savings");
    assert_eq!(savings["number"], 1);
    assert_eq!(savings["base_revision"], Value::Null);
    assert_eq!(savings["note"], Value::Null);
}

#[test]
fn a_revision_published_from_the_latest_base_is_numbered_next() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let published = block_on(service.publish_type(Publication {
        configuration: base["configuration"].clone(),
        presentation: Some(base["presentation"].clone()),
        base_revision: Some("tiered-savings-v2".into()),
        note: Some("  Relabelled  ".into()),
    })).unwrap();
    assert_eq!(published["lineage"], "tiered_savings");
    assert_eq!(published["number"], 2);
    assert_eq!(published["base_revision"], "tiered-savings-v2");
    assert_eq!(published["note"], "Relabelled");
    let lineage = block_on(service.list_types(Some("tiered_savings"))).unwrap();
    assert_eq!(lineage.len(), 2);
    // The seeded account keeps its revision.
    let account = block_on(service.get_account("tiered-savings")).unwrap();
    assert_eq!(account["product"]["product_revision"], "tiered-savings-v2");
}

#[test]
fn a_stale_or_foreign_base_is_refused() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let from = |revision: &str| Publication {
        configuration: base["configuration"].clone(), presentation: None,
        base_revision: Some(revision.into()), note: None,
    };
    block_on(service.publish_type(from("tiered-savings-v2"))).unwrap();
    failure(block_on(service.publish_type(from("tiered-savings-v2"))), 409, "revision_conflict");
    let found = diagnostics(block_on(service.publish_type(from("fixed-mortgage-v1"))), "lineage_mismatch");
    assert_eq!(found[0].path, "/base_revision");
    failure(block_on(service.publish_type(from("missing"))), 404, "account_type_not_found");
    let long = Publication { note: Some("x".repeat(201)), base_revision: None, ..from("x") };
    assert_eq!(diagnostics(block_on(service.publish_type(long)), "note_too_long")[0].path, "/note");
}
```
(`failure` and `diagnostics` already exist in this file; check their signatures — `failure(result, status, code)` and `diagnostics(result, code)` — and adapt if they differ.)

Also add an upgrade test next to `upgrade_backfills_bundled_documents`, following how that test fakes an older workspace: seed, `UPDATE account_types SET lineage = NULL, number = NULL` through `store.connection()`, call `ensure_seeded` again, and assert `get_type("fixed-mortgage-v1")["number"] == 1`.

- [ ] **Step 2: Run them to see them fail**

Run: `cargo test --locked --manifest-path engine/Cargo.toml tests::service`
Expected: compile error (`Publication` not found).

- [ ] **Step 3: Implement the service**

In `engine/src/service.rs`:
- `published()` adds `"lineage": record.lineage, "number": record.number, "base_revision": record.base_revision, "note": record.note`.
- `publish_type(publication)`:
  1. `let note = publication.note.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());` if `note.chars().count() > 200` → `ApiError::invalid("note_too_long", "Keep the note to 200 characters.", vec![Diagnostic::new("/note", "too_long", "Keep the note to 200 characters.")])`.
  2. `checked(&configuration, presentation.as_ref())?` as today.
  3. `let lineage = lineage_of(&configuration);` If `base_revision` is `Some(b)`: `let base = self.account_type(b).await?;` (404 when missing); if `base.lineage != lineage` → `ApiError::invalid("lineage_mismatch", "The base revision belongs to another Account Type.", vec![Diagnostic::new("/base_revision", "lineage_mismatch", &format!("The base revision belongs to {}, not {}.", base.lineage, lineage))])`.
  4. Insert with `lineage`, `base_revision`, `note`. `RepoError::Stale` converts through `?`.
- `list_types(lineage)`: filter `account_types()` by lineage when given.
- `ensure_seeded`: on the seeded path run `self.store.backfill_lineage().await?;` before `self.backfill()`.
- Check `Diagnostic::new`'s real signature in `engine/src/presentation/mod.rs` and match it.

- [ ] **Step 4: Router**

`submitted_type` returns a `Publication`-shaped tuple: read optional `base_revision` and `note` as strings (`400 invalid_body` naming the field when present but not a string, using the existing `invalid_field` helper). `validate_type` ignores them. `publish_type` handler builds `Publication`. `list_types` takes `Query<Vec<(String,String)>>` (the `Parameters` alias) and passes the `lineage` value if present.

Router test in `engine/src/tests/router.rs`:
```rust
#[test]
fn publishing_from_a_stale_base_is_a_conflict() {
    let app = app();
    let base = get(&app, "/api/v1/account-type-revisions/tiered-savings-v2").body;
    let body = json!({ "configuration": base["configuration"], "base_revision": "tiered-savings-v2" });
    assert_eq!(post(&app, "/api/v1/account-type-revisions", body.clone()).status, 201);
    failed(post(&app, "/api/v1/account-type-revisions", body), 409, "revision_conflict");
    let listed = get(&app, "/api/v1/account-type-revisions?lineage=tiered_savings").body;
    assert_eq!(listed.as_array().unwrap().len(), 2);
}
```
(Adapt field names `status`/`body` to the `Reply` struct in that file.)

- [ ] **Step 5: OpenAPI**

In `api/openapi.yaml`:
- `PublishedAccountType.required` adds `lineage, number, base_revision, note`; properties:
  ```yaml
  lineage: { type: string, description: The configuration name. Revisions with the same lineage are versions of one Account Type. }
  number: { type: integer, minimum: 1, description: Position of the revision in its lineage, in publish order. }
  base_revision: { type: ['string', 'null'], description: The revision this one was edited from. }
  note: { type: ['string', 'null'], maxLength: 200 }
  ```
- `requestBodies.AccountTypeConfiguration.schema.properties` adds `base_revision: { type: string }` and `note: { type: string, description: Up to 200 characters. }`.
- `POST /account-type-revisions` adds `'404': { $ref: '#/components/responses/NotFound' }` and a `'409'` response: `description: Another revision of this lineage was published after base_revision.` with the `Error` schema (copy the shape of an existing error response in `components/responses`, e.g. add `Conflict` there and reference it).
- `GET /account-type-revisions` adds `parameters: [{ name: lineage, in: query, required: false, schema: { type: string } }]`.

Run: `bun run lint:api && bun run generate:api`
Expected: lint passes, `api/openapi.json` and `src/api/schema.d.ts` change.

- [ ] **Step 6: Conformance**

In `engine/src/tests/conformance.rs`, find where `PUBLISH` cases are listed and add cases for `409` (publish twice from `tiered-savings-v2`) and `404` (base `missing`), so every documented status of the operation is covered (the suite checks coverage — read how `covered` is asserted and follow it). If the suite requires every documented status to be exercised, the 404 case is required.

- [ ] **Step 7: Run everything**

Run: `cargo test --locked --manifest-path engine/Cargo.toml && bun run build`
Expected: all pass; TypeScript may fail where `publishType` is called — that is fixed in Task 3, so if `bun run build` fails only on the new required fields of `PublishedAccountType` in test fixtures, fix those inline now.

- [ ] **Step 8: Commit**

```bash
git add engine api src/api
git commit -m "Publish Account Type revisions from a base revision with a note"
```

---

### Task 3: Account API client for revisions

**Files:**
- Modify: `src/account-api.ts`, `src/account-browser-api.ts`
- Modify: callers of `publishType` / `describeType` / `listTypes` (search with `grep -rn "publishType\|describeType\|listTypes" src`)

**Interfaces:**
- Produces:
  ```ts
  export interface TypePublication { presentation?: Record<string, unknown>; base_revision?: string; note?: string }
  export class LineageConflict extends Error {} // thrown on 409 revision_conflict from publishType
  interface AccountApi {
    describeType(configuration: Record<string, unknown>, presentation?: Record<string, unknown>): Promise<AccountTypeValidation>;
    publishType(configuration: Record<string, unknown>, publication?: TypePublication): Promise<PublishedAccountType>;
    listTypes(lineage?: string): Promise<PublishedAccountType[]>;
    // others unchanged
  }
  ```
  `LineageConflict` message: `'Another revision of this Account Type was published first. Start again from the latest revision.'`. Validation errors stay `AccountHttpError` with `diagnostics`.

- [ ] **Step 1: Implement** — in `account-browser-api.ts`:
  ```ts
  describeType: (configuration, presentation) => result(client.POST('/account-type-validations', { body: { configuration, ...(presentation && { presentation }) } })),
  publishType: (configuration, publication = {}) => result(client.POST('/account-type-revisions', { body: { configuration, ...publication } })),
  listTypes: lineage => result(client.GET('/account-type-revisions', { params: { query: lineage ? { lineage } : {} } })),
  ```
  and in `result()` add before the generic throw: `if (response.status === 409 && code === 'revision_conflict') throw new LineageConflict();`.
- [ ] **Step 2: Run** `bun run build` — expected: passes.
- [ ] **Step 3: Commit** `git commit -am "Send base revisions and notes from the account API client"`

---

### Task 4: Product Studio pages for Account Types

**Files:**
- Create: `src/components/studio/account-type-list.tsx` — lineage table
- Create: `src/components/studio/account-type-revision.tsx` — one revision, its facts and the lineage history
- Create: `src/components/studio/account-type-editor.tsx` — JSON editors, diagnostics, publish
- Create: `src/components/studio/studio-paths.ts` — route helpers
- Modify: `src/main.tsx` — routes, remove the old `AccountType` component (and the `mortgage` import if unused)
- Modify: `src/components/configured-accounts.tsx` — revision line in the account header

**Interfaces:**
- Consumes: Task 3 `AccountApi`, `LineageConflict`, `AccountHttpError`.
- Produces:
  ```ts
  // studio-paths.ts
  export const studioTypesPath = '#/studio/account-types';
  export const studioRevisionPath = (revision: string) => '#/studio/account-types/' + encodeURIComponent(revision);
  export const studioEditPath = (revision: string) => studioRevisionPath(revision) + '/edit';
  export const studioNewTypePath = '#/studio/account-types/new';
  ```
  Routes parsed in `currentRoute()` of `main.tsx`: `studio/account-types` → page `account-type`; `studio/account-types/new` → page `account-type-edit` with no id; `studio/account-types/<rev>` → page `account-type-revision`, id; `studio/account-types/<rev>/edit` → page `account-type-edit`, id. Decode the id with `decodeURIComponent`. Add the new pages to `pages` with labels `Account type revision` and `Edit Account Type`, and treat them as studio pages for the breadcrumb and keep `Account types` nav item `aria-current` for all three (use `data-section-active` like the accounts group does).

Behaviour:

1. **List** (`AccountTypeList`, heading "Account types", description "Each Account Type is a lineage of immutable revisions. Accounts stay on the revision they opened with."): load `listTypes()` and `listAccounts()`. Group by `lineage` in first-publish order. Columns: Account Type (`display.account_type.label` of the latest revision, linking to `studioRevisionPath(latest)`), Latest (`revision N`), Revisions (count), Accounts (count of accounts whose `snapshot.productRevision` is any revision of the lineage). Page action: link-button "New Account Type" → `studioNewTypePath`.
2. **Revision** (`AccountTypeRevision`): `getType(id)` and `listTypes(lineage)`. Title `"<label> · revision N"`. A facts list (`<dl>`): Lineage, Revision id (monospace), Edited from (link to base revision page, or "—"), Note (or "—"). Actions: link-button "Edit as new revision" → `studioEditPath(id)`; link "Open account" → `configuredOpeningPath(id)` (already exported from `configured-accounts.tsx`). A notice when this is not the latest: "Revision M is the latest. Edit it instead to keep the lineage linear." with a link to it. Two read-only `<pre>` panels "Configuration" and "Presentation document" (pretty JSON; "No presentation document. Screens use engine names." when null). A "History" table: revision N (link), note, edited from (revision number).
3. **Editor** (`AccountTypeEditor`, props `{ base?: string }`): when `base` is set, load it and prefill two textareas (`aria-label` "Account Type configuration JSON" and "Presentation document JSON", pretty-printed, empty when null) and keep `base_revision = base`; with no base, prefill the configuration with `{}`-like minimal template `{"name": "", "positions": [], "properties": [], "dates": [], "rates": [], "transaction_types": [], "schedule_types": [], "scheduled_transactions": [], "triggered_transactions": [], "instalment": null}` and an empty presentation. A "Note" text input (maxLength 200). Buttons "Validate" and "Publish revision". Parse errors of either textarea show "Configuration is not valid JSON: <message>" / same for presentation, without calling the API. An empty presentation textarea means no document. Validate calls `describeType(config, presentation)` and shows "Valid. <label> has N positions." (label from `display.account_type.label`). Publish calls `publishType(config, { presentation, base_revision, note })`, then navigates to `studioRevisionPath(published.product_revision)`. `AccountHttpError` with diagnostics renders a list `role="alert"`: each item `<code>{path}</code> {message}`. `LineageConflict` renders its message with a link "Open the latest revision" to the lineage's latest (from `listTypes(lineage)`).
4. **Account header**: in `ConfiguredAccountDetail`, under the title, render `<p className="revision-line"><a href={studioRevisionPath(product.product_revision)}>{product.display.account_type.label} · revision {product.number}</a></p>` (find where the account title `<h1>` / `PageTitle` is rendered and add it there).

Use the existing building blocks: `PageTitle`, `Notice`, `Badge` are local to `main.tsx` — move `PageTitle`, `Notice` and `Badge` into `src/components/page-chrome.tsx` and import them from both `main.tsx` and the studio components. Reuse CSS classes already in `src/styles.css` (`panel`, `panel-head`, `table-scroll`, `code-field`, `row-link`, `notice`, `date-text`); add only `.revision-line { margin-top: .25rem; color: var(--muted-foreground, #64748b); }` and `.facts { display: grid; grid-template-columns: max-content 1fr; gap: .35rem 1.25rem; }` (check the real CSS variable names in `src/styles.css`).

- [ ] **Step 1:** Create `studio-paths.ts` and `page-chrome.tsx`, move the chrome components, run `bun run build` (expected: passes).
- [ ] **Step 2:** Implement the three studio components and routes; delete the old `AccountType` function from `main.tsx`.
- [ ] **Step 3:** Add the account header revision line.
- [ ] **Step 4:** Run `bun run build`. Expected: passes. Start `bun run dev` only if you need to look; do not leave it running.
- [ ] **Step 5:** Commit `git add src && git commit -m "Edit Account Type revisions in Product Studio"`

---

### Task 5: End-to-end acceptance for slice 1

**Files:**
- Create: `e2e/studio.spec.ts`
- Modify: `e2e/presentation.spec.ts` / `e2e/smoke.spec.ts` only if they used the removed Account Type page (search for `studio/account-types` and `Publish revision`)

**Interfaces:** consumes the pages from Task 4 (labels and headings exactly as written there).

- [ ] **Step 1: Write the test**

```ts
import { expect, resetWorkspace, savingsLink, test } from './fixtures';

test.beforeEach(({ page }) => resetWorkspace(page));

test('a relabelled savings revision opens new accounts while the seeded one stays on revision 1', async ({ page }) => {
  await page.goto('#/studio/account-types');
  await page.getByRole('link', { name: 'Tiered savings' }).click(); // the seeded label; check tiered-savings.presentation.json
  await expect(page.getByRole('heading', { level: 1 })).toContainText('revision 1');
  await page.getByRole('link', { name: 'Edit as new revision' }).click();
  const presentation = page.getByLabel('Presentation document JSON');
  const text = await presentation.inputValue();
  const document = JSON.parse(text);
  document.account_type.label = 'Tiered savings plus';
  await presentation.fill(JSON.stringify(document, null, 2));
  await page.getByLabel('Note').fill('Relabelled');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings plus · revision 2');

  await page.getByRole('link', { name: 'Open account' }).click();
  await page.getByLabel('Account name').fill('Second savings');
  await page.getByRole('button', { name: 'Review opening' }).click();
  await page.getByRole('button', { name: /Open account/ }).click(); // match the real confirm button label in configured-accounts.tsx
  await expect(page.getByText('Tiered savings plus · revision 2')).toBeVisible();

  await page.goto('#/accounts');
  await savingsLink(page).click();
  await page.reload();
  await expect(page.getByText(/· revision 1$/)).toBeVisible();
});

test('publishing from a stale base explains the conflict', async ({ page }) => {
  await page.goto('#/studio/account-types/fixed-mortgage-v1/edit');
  const field = page.getByLabel('Account Type configuration JSON');
  await expect(field).not.toHaveValue('');
  const configuration = JSON.parse(await field.inputValue());
  // Another tab publishes first.
  const other = await page.evaluate(body => window.__postApi!('account-type-revisions', body),
    { configuration, base_revision: 'fixed-mortgage-v1' });
  expect(other.status).toBe(201);
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('alert')).toContainText('Another revision of this Account Type was published first.');
  await expect(page.getByRole('link', { name: 'Open the latest revision' })).toBeVisible();
});
```

`window.__postApi` is defined in `main.tsx` for localhost only and POSTs through the app's own transport.

Before running, verify every label used against the implemented components and the existing opening form (`src/components/opening-form.tsx`) and fix the test (not the UI copy from Task 4) where the opening flow's labels differ.

- [ ] **Step 2: Build the engine and run**

Run: `bun run build:engine && bunx playwright test --project chromium`
Expected: all specs pass (existing ones included).

- [ ] **Step 3: Commit** `git add e2e && git commit -m "Check Account Type revision editing end to end"`
