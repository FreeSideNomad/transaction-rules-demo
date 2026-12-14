# SQLite REST backend design

Date: 2026-12-14
Status: approved; amended during planning (Rust request types, error body, revision headers, panic handling, seeding marker)

## Goal

Replace the IndexedDB storage and the TypeScript service-worker backend with a Rust backend. The backend serves a hand-written OpenAPI contract and persists to SQLite in OPFS, behind repository traits that a PostgreSQL implementation can satisfy later. React stays a REST client and never touches storage.

## Decisions

| Topic | Decision | Rejected alternatives |
|---|---|---|
| Backend host | Dedicated Web Worker | Service worker: OPFS sync access handles are unavailable there. Split service worker + dedicated worker: two hops, fragile. |
| Storage | SQLite on OPFS. No IndexedDB fallback, and only current browsers are supported. | SQLite persisted through IndexedDB |
| Backend language | Rust, in the same WASM module as the engine | TypeScript repositories |
| SQLite binding | `rusqlite` 0.44, which pulls in `sqlite-wasm-rs` 0.7 on `wasm32-unknown-unknown`, with its `sahpool` OPFS VFS | Official `@sqlite.org/sqlite-wasm` called from Rust; Turso (beta) |
| API contract | Hand-written OpenAPI 3.1 spec, spec-first | Code-first spec generated with `utoipa` |
| Rust request types | The engine's existing serde types, with drift caught by conformance tests (amended during planning) | `typify`-generated types: they duplicate the engine's `AccountAction` and `OpenInputs`, so each request would need a JSON round-trip to convert |
| Existing data | Not migrated. Old IndexedDB stores are left untouched. | — |

## Architecture

```
React ─ openapi-fetch ─ workerFetch ─► Dedicated Worker shim (Web Lock, OPFS setup, request log)
                                         ▼ handle(request) → response
                                       Rust WASM: axum router → service → engine
                                                                └► repository traits → rusqlite + OPFS
Future: same crate, native binary, axum over HTTP, Postgres repositories, React uses real fetch
```

### Contract

- `api/openapi.yaml` (OpenAPI 3.1) is the source of truth. It covers the current routes under `api/v1/` unchanged. That is `POST account-type-validations`; `GET|POST account-type-revisions` and `GET account-type-revisions/{rev}`; `POST account-opening-previews`; `GET|POST accounts` (GET returns summaries without postings; POST opens from an opening preview id) and `GET accounts/{id}`; `GET accounts/{id}/terms?asOf=`; `GET accounts/{id}/postings?offset=&limit=`; `POST accounts/{id}/previews` and `POST accounts/{id}/previews/{pid}/apply`. It also adds `POST workspace/reset`.
- One `Error` schema `{ code, detail }`, the shape the current API already returns. Decimals and ISO dates are strings. Writes carry the account revision in `If-Match: "<n>"`, and responses carry `ETag: "<n>"`, as now.
- Each route lists every status it can return. See *Errors*.
- Rust handlers are hand-written in `axum`. They deserialize request bodies into the engine's own serde types. The OpenAPI conformance tests validate every request fixture and response against the spec.
- TypeScript types come from `openapi-typescript` and the client is `openapi-fetch`. The hand-written types in `src/account-api.ts` are removed.
- `scripts/generate-api.ts` converts `api/openapi.yaml` to `api/openapi.json` (read by the Rust tests) and generates `src/api/schema.d.ts`. CI regenerates both and fails if they differ from the committed files.

### Rust crate modules

`router` (`axum`), `service`, `repo` (traits and domain types), `repo_sqlite`, `engine` (`transaction-rules` 0.3.1; its role is unchanged), and `wasm` (exports `handle`). A later project adds a native `server` binary and `repo_postgres`.

### Worker shim and transport

- The worker shim is under 50 lines of JavaScript. It takes a Web Lock, initialises the WASM module, installs the `sahpool` VFS, and opens the database. It runs migrations, seeds if the database is empty, and posts `ready`.
- Requests are processed one at a time in arrival order.
- `workerFetch` is a fetch-compatible function. It posts `{ id, method, url, headers, body }` and resolves a standard `Response` from `{ id, status, headers, body }`. A future server swaps it for the global `fetch`.
- If a second tab cannot take the lock, it receives `423 workspace_locked`. The UI shows that the workspace is open in another tab.
- The shim keeps a ring buffer of the last 200 requests and responses, shown in a dev-only panel, because worker requests do not appear in the Network tab.
- Removed: `account-api-worker.ts` (service worker), `src/persistence.ts`, `src/account-rest-storage.ts`, `src/account-rest-backend.ts`, the TypeScript router in `src/account-rest.ts`, and the service-worker registration in `src/account-browser-api.ts`.

## Persistence

### Domain records

- **Account Type revision.** Immutable. Holds the revision id, the `AccountType` configuration JSON, and the descriptor. Bundled revisions are inserted at seed time.
- **Account.** Holds the id, label, revision (optimistic counter), product revision, mode, currency, opening date, business date, and the opaque engine state. Forecast instalments live in the engine state.
- **Posting.** A read model of the engine journal, keyed by account and engine sequence, with an ordinal for engine order. Holds the type and value date as columns and the full posting row as JSON. The engine state still holds the journal that replay needs. Moving it out of the engine state is a later optimisation.
- **Operation.** One replay or adjustment record per backdated action.
- **Preview.** Holds the token, kind (opening or action), account, base revision, candidate state, new postings and operations, and a receipt once applied.

Calendars are not persisted in this project.

### Repository traits

```rust
trait AccountTypes { async fn publish(&self, rev: NewAccountType) -> Result<AccountType>;
                     async fn get(&self, id: &RevisionId) -> Result<Option<AccountType>>;
                     async fn list(&self) -> Result<Vec<AccountType>>; }
trait Accounts     { async fn get(&self, id: &AccountId) -> Result<Option<Account>>;
                     async fn list(&self) -> Result<Vec<AccountSummary>>;
                     async fn postings(&self, id: &AccountId, page: Page) -> Result<Paged<Posting>>;
                     async fn operations(&self, id: &AccountId) -> Result<Vec<Operation>>; }
trait Previews     { async fn store(&self, p: NewPreview) -> Result<PreviewId>;
                     async fn commit(&self, id: &PreviewId, expected: Commit) -> Result<Account>; }
trait Workspace    { async fn is_seeded(&self) -> Result<bool>;
                     async fn mark_seeded(&self) -> Result<()>;
                     async fn reset(&self) -> Result<()>; }
```

- The repositories expose atomic, aggregate-level methods, and each implementation owns its transactions. There is no general unit-of-work object.
- `Previews::commit` checks the expected revision, then writes the account state, postings, operations, and receipt in one transaction. Committing an already-applied preview returns the same account.
- Every method is `async`, which keeps PostgreSQL possible. On WASM the futures complete synchronously and do not require `Send`.
- The error type is `RepoError { NotFound, Conflict, Storage }`. A `423` comes from the worker shim, which owns the lock.
- SQLite runs each write in a `BEGIN IMMEDIATE` transaction. The revision check is `UPDATE … WHERE id = ? AND revision = ?`.

### Schema

- `migrations/0001_init.sql` creates `account_types`, `accounts`, `postings`, `operations`, `previews`, and `schema_migrations`.
- It uses only syntax that SQLite and PostgreSQL share:
  - `TEXT` UUID primary keys
  - `TEXT` decimals and ISO dates
  - `INTEGER` revisions and sequences
  - JSON stored as `TEXT`
  - foreign keys enabled
- It uses no `AUTOINCREMENT`, no `WITHOUT ROWID`, and no JSON1 functions in queries. A PostgreSQL-specific override file is added only where a type must differ, for example `JSONB`.
- A migration runner in `repo_sqlite` applies the pending migrations in order.

### Seeding and reset

A database without a seeded marker is reset and seeded from `engine/fixtures`, and the marker is written last, so a failed seed is retried on the next start: the two Account Type revisions, then the savings and mortgage demo accounts built by running their seed actions through the engine. Demo account ids stay stable, so existing demo links keep working. `POST workspace/reset` clears all tables and seeds again.

## Data flow

1. React calls `openapi-fetch`, which calls `workerFetch`, which posts the request to the worker. The worker calls Rust `handle`, which routes the request through `axum`.
2. The handler parses the body into the generated type and calls the service. The service loads records through the repositories, runs the engine, and persists through the repositories.
3. **Preview:** `POST accounts/{id}/previews` with `If-Match` and `{ action }` checks the revision and runs the engine on a copy of the state. It stores the candidate and returns `201` with the preview id and view.
4. **Apply:** `POST accounts/{id}/previews/{pid}/apply` with `If-Match` calls `Previews::commit`. It is idempotent and returns `412` on a stale revision.
5. Opening an account uses the same two steps: `POST account-opening-previews`, then `POST accounts` with the preview id and a label.

## Errors

| Source | Status | `code` |
|---|---|---|
| Malformed path or body, schema mismatch | 400 | `invalid_request` |
| Unknown account, Account Type, or preview | 404 | `account_not_found`, `account_type_not_found`, `preview_not_found` |
| Missing `If-Match` | 428 | `revision_required` |
| Stale revision, or a preview from an older revision | 412 | `revision_conflict` |
| Wrong method | 405 | `method_not_allowed` (+ `Allow`) |
| Body not JSON | 415 | `unsupported_media_type` |
| Engine rejection | 422 | `engine_rejected`, with the engine message in `details` |
| Workspace open in another tab | 423 | `workspace_locked` |
| SQLite or OPFS failure, Rust panic | 500 | `internal_error` |

- A Rust panic traps the WASM instance, because `wasm32-unknown-unknown` aborts on panic. The worker shim catches the trap, replies `500 internal`, and marks the workspace failed. The UI then asks the user to reload.
- If startup fails (OPFS unavailable, quota exceeded, lock held), the handshake reports the cause. The UI shows a blocking state that names it.
- A failed commit rolls back its transaction, and the preview can be retried.

## Testing

- **Rust unit tests (native):** cover the service against in-memory SQLite, including preview, apply, conflict, idempotent apply, seeding, and reset.
- **Repository contract suite:** one generic test module that runs natively against in-memory SQLite and in a headless browser against OPFS (`wasm-bindgen-test`). PostgreSQL is added later.
- **OpenAPI conformance:** drives the `axum` router natively and validates every response against the spec with the `jsonschema` crate, for every route and every documented status. The suite fails when the router has an undocumented route or status, and when the spec documents one the router does not implement.
- **Engine regression:** the cases in `scripts/check-wasm.mjs` (savings backdate, mortgage solve, overrides, replay balance checks, period validation) are ported to native Rust tests against the engine module. The router and persistence paths have their own service and conformance tests.
- **Browser end-to-end:** runs against a production build under the Pages base path. It opens both demos, posts a backdated entry, runs a day end, saves a forecast, applies an override, reloads and checks that state persisted, then opens a second tab and expects `423`.

## Build and toolchain

- CI on Ubuntu adds `clang` with the wasm32 target, the `generate-api.ts` step, and the check that generated files are committed.
- Locally, run `brew install llvm` once. The engine build script sets `CC_wasm32_unknown_unknown` to Homebrew's clang. The README documents this.
- GitHub Pages needs no COOP/COEP headers, because `sahpool` does not require cross-origin isolation.

## Scope

**In:** the OpenAPI spec for current routes plus reset, the Rust router, service, repositories, and SQLite implementation, the worker shim and transport, the React client on generated types, removal of the service worker and IndexedDB code, seeding and reset, the tests above, and a deployed check in Chrome and Safari.

**Out (separate projects):**
- PostgreSQL repositories and the native server
- Account Type presentation document (its own spec)
- Calendar persistence
- The remaining override work: Add actions, calendar bindings in Terms, `check_rules_with_calendars`

## Rollout

The work lands on one branch and merges to `main` once the browser end-to-end suite passes. Pages then deploys it, and the deployed site is checked in Chrome and Safari.
