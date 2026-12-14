# Catalog and polish 4: workspace export and import — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The workspace can be downloaded as one JSON file and restored from one, through the REST API and the Workspace page.

**Architecture:** There are two repository methods:

- `Store::export_workspace()` dumps the persistent tables as rows of JSON objects;
- `Store::import_workspace(dump)` replaces them in one transaction.

The service wraps them in a versioned document, which it validates. After an import it checks that every stored configuration still describes. `GET /api/v1/workspace/export` and `POST /api/v1/workspace/import` expose them, and the Workspace page gets Export and Import sections.

**Tech Stack:** Rust (rusqlite, axum), OpenAPI 3.1 (`api/openapi.yaml` → `bun run generate:api`), React + TypeScript, Playwright.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-14-catalog-and-polish-design.md`, decision D7.
- The document is `{ "format": "transaction-rules-demo.workspace", "version": 1, "schema": <highest applied migration number>, "exported_at": "<RFC 3339 UTC>", "tables": { "<table>": [ {column: value, ...}, ... ] } }`.
- The exported tables, in insert order, are `account_types`, `calendar_revisions`, `accounts`, `postings`, `operations` and `workspace`. `previews` is never exported, and an import clears it.
- SQL values map to JSON as follows: TEXT to a string, INTEGER to a number, NULL to null. Table names are constants. Column names in an import are accepted only if `PRAGMA table_info` lists them for that table. Anything else is rejected, never interpolated.
- An import that fails for any reason leaves the workspace unchanged and returns `422`. The response uses the API's existing problem shape, with a `code` (`invalid_workspace`) and a `detail`. Unknown `format`, an unknown `version`, or a `schema` that differs from the current one are each rejected.
- Download file name: `transaction-rules-workspace-YYYY-MM-DD.json`.
- Commit messages are imperative, plain English, and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.superpowers/`.
- After editing `api/openapi.yaml`, run `bun run lint:api && bun run generate:api` and commit `api/openapi.json` and `src/api/schema.d.ts`.

---

### Task 1: Repository export and import

**Files:**
- Modify: `engine/src/repo/mod.rs` (`WorkspaceDump` type, two trait methods)
- Modify: `engine/src/repo/sqlite.rs` (implementation)
- Modify: `engine/src/repo/contract.rs` (round-trip contract test, called from the contract entry point like `workspace_seed_marker_and_reset`)

**Interfaces:**
- Produces:

```rust
/// Rows of the persistent tables, by table name, in insert order.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct WorkspaceDump {
    pub schema: i64,
    pub tables: serde_json::Map<String, serde_json::Value>, // each value: array of row objects
}

    async fn export_workspace(&self) -> RepoResult<WorkspaceDump>;
    /// Replaces every exported table and clears previews, atomically.
    async fn import_workspace(&self, dump: WorkspaceDump) -> RepoResult<()>;
```

`RepoError` gets a new `Invalid(String)` variant for a dump that cannot load, if no suitable variant exists. Map it in `api_error.rs` to 422 with code `invalid_workspace`.

- [ ] **Step 1: Write the contract test** in `contract.rs`:

```rust
async fn workspace_export_round_trips(store: &dyn Store) {
    store.reset().await.unwrap();
    store.insert_account_type(sample_type(Some("reserve-v1"))).await.unwrap();
    store.mark_seeded().await.unwrap();
    let dump = store.export_workspace().await.unwrap();
    assert!(dump.tables["account_types"].as_array().unwrap().len() == 1);
    assert!(!dump.tables.contains_key("previews"));

    store.reset().await.unwrap();
    store.import_workspace(dump.clone()).await.unwrap();
    assert!(store.is_seeded().await.unwrap());
    assert_eq!(store.export_workspace().await.unwrap(), dump);

    // A bad dump changes nothing.
    let mut bad = dump.clone();
    bad.tables["account_types"].as_array_mut().unwrap()[0]
        .as_object_mut().unwrap().insert("nope".into(), serde_json::json!(1));
    assert!(store.import_workspace(bad).await.is_err());
    assert_eq!(store.export_workspace().await.unwrap(), dump);
}
```

Extend it with an account and its postings: use `live_view` + `store_preview` + `commit_preview`, the way the other contract tests open an account. Assert that `account(id)` and `postings(id, ...)` return equal values after the round trip.

- [ ] **Step 2: Run.** Run `cargo test --locked --manifest-path engine/Cargo.toml contract`. Expected: compile failure or FAIL.

- [ ] **Step 3: Implement** in `sqlite.rs`. Keep the `const EXPORTED: [&str; 6] = ["account_types", "calendar_revisions", "accounts", "postings", "operations", "workspace"];` order.

  Export: in one read transaction, take `schema = SELECT MAX(version) FROM schema_migrations`. For each table, run `SELECT * FROM {table} ORDER BY rowid`, mapping each column via `ValueRef`: `Null` to null, `Integer` to a number, `Text` to a string. `Real` and `Blob` give `RepoError::Invalid`, because the schema has none.

  Import: in one IMMEDIATE transaction:
  1. Check that `schema` equals the current max version.
  2. Delete `previews`, then the exported tables in reverse order.
  3. For each table in order and each row object, check every key against `PRAGMA table_info({table})`, then `INSERT INTO {table} (cols...) VALUES (?1, ...)`, binding the JSON values: a string to TEXT, an integer number to INTEGER, null to NULL. Anything else is Invalid.
  4. Commit.

  An unknown table key in `tables`, or a missing one, is Invalid. Any SQLite constraint error becomes Invalid with the SQLite message.

- [ ] **Step 4: Run** the whole native suite. Expected: PASS. Also run `cargo test --locked --manifest-path engine/Cargo.toml --target wasm32-unknown-unknown --lib repository_contract` if a local chromedriver is available. If it is not, note that CI covers OPFS.

- [ ] **Step 5: Commit** with the message "Export and import the workspace tables in the repository".

### Task 2: Service and REST endpoints

**Files:**
- Modify: `engine/src/service.rs` (`export_workspace() -> ApiResult<Value>`, `import_workspace(Value) -> ApiResult<()>`)
- Modify: `engine/src/router.rs` (routes and the route list at the top of the file, which conformance checks)
- Modify: `api/openapi.yaml`, regenerate
- Test: `engine/src/tests/service.rs`, `engine/src/tests/router.rs`, conformance (automatic once the routes are in the spec)

**Interfaces:**
- Produces:
  - `GET /api/v1/workspace/export` returns 200 with the workspace document (schema `WorkspaceDocument`);
  - `POST /api/v1/workspace/import` takes a `WorkspaceDocument` body and returns 204, or 422 with the problem body.

- [ ] **Step 1: Write failing tests.** These are service tests:
  - Seed a workspace, post a deposit to `tiered-savings` the way existing tests do, then export, reset, import, and read `tiered-savings`. It equals the account before the reset, revision included.
  - Each of these is a 422 with code `invalid_workspace`, and an `account("tiered-savings")` read afterwards still succeeds:
    - an import with `format` "other";
    - an import with `version` 2;
    - an import with `schema` + 1;
    - an import whose account_types row has a configuration the engine cannot describe (`"{}"`).

  The router tests are `GET /api/v1/workspace/export` returning 200 with `format`, and `POST /api/v1/workspace/import` of that body returning 204.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement.**

```rust
    pub async fn export_workspace(&self) -> ApiResult<Value> {
        let dump = self.store.export_workspace().await?;
        Ok(json!({
            "format": "transaction-rules-demo.workspace",
            "version": 1,
            "schema": dump.schema,
            "exported_at": jiff::Timestamp::now().to_string(),
            "tables": dump.tables,
        }))
    }

    pub async fn import_workspace(&self, document: Value) -> ApiResult<()> {
        let invalid = |detail: &str| ApiError::unprocessable("invalid_workspace", detail);
        if document["format"] != "transaction-rules-demo.workspace" { return Err(invalid("This file is not a workspace export.")); }
        if document["version"] != 1 { return Err(invalid("This workspace export has an unsupported version.")); }
        let schema = document["schema"].as_i64().ok_or_else(|| invalid("The export has no schema number."))?;
        let tables = document["tables"].as_object().cloned().ok_or_else(|| invalid("The export has no tables."))?;
        let before = self.store.export_workspace().await?;
        self.store.import_workspace(WorkspaceDump { schema, tables }).await?;
        // Every stored configuration must still describe; otherwise put the old workspace back.
        for kind in self.store.account_types().await? {
            if describe(&kind.configuration).is_err() {
                self.store.import_workspace(before).await?;
                return Err(invalid("A configuration in the file cannot be read by the engine."));
            }
        }
        Ok(())
    }
```

Match the constructor names `api_error.rs` actually provides. `ApiError::unprocessable` is a placeholder name, so use the existing 422 helper. Check whether `jiff::Timestamp::now()` works on wasm32 in this crate. If it does not, take `exported_at` from the request handler: the browser side can pass `Date` through a query parameter, or the field can be omitted from the document and set by the front end. Choose the simplest option that compiles for both targets, and say which one you chose in the report.

Router: `.route("/workspace/export", get(export))` and `.route("/workspace/import", post(import))`, with handlers mirroring `reset`. Add both to the route list used by conformance.

OpenAPI: add the two paths and a `WorkspaceDocument` schema (`format` const, `version` const 1, `schema` integer, `exported_at` string date-time, `tables` an object of arrays of objects). Use the existing `UnprocessableEntity`-style response component for 422, and `MethodNotAllowed`.

- [ ] **Step 4: Run** the native suite, `bun run lint:api && bun run generate:api`, `bun test src` and `bun run build`. All must pass.

- [ ] **Step 5: Commit** with the message "Serve workspace export and import over the REST API".

### Task 3: Export and import on the Workspace page

**Files:**
- Modify: `src/account-api.ts` (`exportWorkspace(): Promise<WorkspaceDocument>`, `importWorkspace(document: unknown): Promise<void>`)
- Modify: `src/account-browser-api.ts`
- Modify: `src/components/workspace-page.tsx`
- Test: `e2e/workspace.spec.ts`

- [ ] **Step 1: Write failing e2e tests:**

```ts
test('exporting and importing restores the workspace', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'Workspace' }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export workspace' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^transaction-rules-workspace-\d{4}-\d{2}-\d{2}\.json$/);
  const file = await download.path();

  // Change the workspace, then import the export and check the change is gone.
  // (Reuse the deposit steps from e2e/smoke.spec.ts on Tiered Savings and capture the balance before.)

  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByLabel('Workspace file').setInputFiles(file!);
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('status')).toContainText('Workspace imported');
  // Open Tiered Savings and assert the balance equals the captured one.
});

test('importing a file that is not a workspace changes nothing', async ({ page }) => {
  await resetWorkspace(page);
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByLabel('Workspace file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"other"}') });
  await page.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByRole('alert')).toContainText('not a workspace export');
});
```

Fill in the deposit and balance steps using `e2e/smoke.spec.ts`'s selectors. The `Notice` with `error` likely renders `role="alert"`; check `page-chrome.tsx`.

- [ ] **Step 2: Run.** Run `bunx playwright test e2e/workspace.spec.ts --project chromium`. Expected: FAIL.

- [ ] **Step 3: Implement.** Add an "Export" section to the page with an "Export workspace" button. It calls `api.exportWorkspace()`, wraps the result in `new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' })`, and clicks a temporary `<a download="transaction-rules-workspace-YYYY-MM-DD.json">` built from `URL.createObjectURL`. Revoke the URL afterwards. Use today's local date.

Add an "Import" section with:
- a file input labelled "Workspace file" (`accept="application/json,.json"`);
- text saying the import replaces everything in this browser;
- the Confirm import / Cancel pair, shown once a file is chosen.

On confirm, read the file text and run `JSON.parse`. Bad JSON shows the error "This file is not a workspace export." Then call `api.importWorkspace(parsed)` and set the status "Workspace imported." On `AccountHttpError`, show its detail in the error notice.

Implement the API methods with `client.GET('/workspace/export')` and `client.POST('/workspace/import', { body })` through `result()`.

- [ ] **Step 4: Run** `bun test src && bun run build && bunx playwright test --project chromium`. All must pass.

- [ ] **Step 5: Commit** with the message "Export and import the workspace from the Workspace page".
