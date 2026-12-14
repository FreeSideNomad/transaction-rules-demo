# SQLite REST backend design

Date: 2026-12-14
Status: approved in brainstorming, pending written review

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

- `api/openapi.yaml` (OpenAPI 3.1) is the source of truth. It covers the current routes under `api/v1/` unchanged. That is `POST account-type-validations`; `GET|POST account-type-revisions` and `GET account-type-revisions/{rev}`; `POST account-opening-previews`; `GET|POST accounts` (POST opens from an opening preview id) and `GET accounts/{id}`; `GET accounts/{id}/terms?date=`; `GET accounts/{id}/postings?offset=&limit=`; `POST accounts/{id}/previews` and `POST accounts/{id}/previews/{pid}/apply`. It also adds `POST workspace/reset`.
- One `Error` schema `{ code, message, details? }`. Decimals and ISO dates are strings.
- Each route lists every status it can return. See *Errors*.
- Rust request and response types are generated from the spec's schemas with `typify`. The `axum` handlers are hand-written.
- TypeScript types come from `openapi-typescript` and the client is `openapi-fetch`. The hand-written types in `src/account-api.ts` are removed.
- CI validates the spec, regenerates the Rust and TypeScript types, and fails if the generated files differ from the committed ones.

### Rust crate modules

`api` (generated types), `router` (`axum`), `service`, `repo` (traits and domain types), `repo_sqlite`, `engine` (`transaction-rules` 0.3.1; its role is unchanged), and `wasm` (exports `handle`). A later project adds a native `server` binary and `repo_postgres`.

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
- **Posting.** Keyed by account and engine sequence. Holds the parent sequence, type, value date, action date, amount, flags (adjustment, system-generated, full precision), and position amounts as JSON.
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
trait Workspace    { async fn is_empty(&self) -> Result<bool>;
                     async fn reset(&self) -> Result<()>; }
```

- The repositories expose atomic, aggregate-level methods, and each implementation owns its transactions. There is no general unit-of-work object.
- `Previews::commit` checks the expected revision, then writes the account state, postings, operations, and receipt in one transaction. Committing an already-applied preview returns the same account.
- Every method is `async`, which keeps PostgreSQL possible. On WASM the futures complete synchronously and do not require `Send`.
- The error type is `RepoError { NotFound, Conflict, Locked, Storage }`.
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

An empty database is seeded in one transaction from `engine/fixtures`: the two Account Type revisions, then the savings and mortgage demo accounts built by running their seed actions through the engine. Demo account ids stay stable, so existing demo links keep working. `POST workspace/reset` clears all tables and seeds again.

## Data flow

1. React calls `openapi-fetch`, which calls `workerFetch`, which posts the request to the worker. The worker calls Rust `handle`, which routes the request through `axum`.
2. The handler parses the body into the generated type and calls the service. The service loads records through the repositories, runs the engine, and persists through the repositories.
3. **Preview:** `POST accounts/{id}/previews` with `{ revision, action }` checks the revision and runs the engine on a copy of the state. It stores the candidate and returns `201` with the preview id and view.
4. **Apply:** `POST accounts/{id}/previews/{pid}/apply` with `{ revision }` calls `Previews::commit`. It is idempotent and returns `409` on a stale revision.
5. Opening an account uses the same two steps: `POST account-opening-previews`, then `POST accounts` with the preview id and a label.

## Errors

| Source | Status | `code` |
|---|---|---|
| Malformed path or body, schema mismatch | 400 | `invalid_request` |
| Unknown account, Account Type, or preview | 404 | `account_not_found`, `account_type_not_found`, `preview_not_found` |
| Stale revision, or a preview from an older revision | 409 | `revision_conflict` |
| Engine rejection | 422 | `engine_rejected`, with the engine message in `details` |
| Workspace open in another tab | 423 | `workspace_locked` |
| SQLite or OPFS failure, Rust panic | 500 | `internal` |

- `handle` catches panics and returns `500`, so the worker keeps serving requests.
- If startup fails (OPFS unavailable, quota exceeded, lock held), the handshake reports the cause. The UI shows a blocking state that names it.
- A failed commit rolls back its transaction, and the preview can be retried.

## Testing

- **Rust unit tests (native):** cover the service against in-memory SQLite, including preview, apply, conflict, idempotent apply, seeding, and reset.
- **Repository contract suite:** one generic test module that runs natively against in-memory SQLite and in a headless browser against OPFS (`wasm-bindgen-test`). PostgreSQL is added later.
- **OpenAPI conformance:** drives the `axum` router natively and validates every response against the spec with the `jsonschema` crate, for every route and every documented status. The suite fails when the router has an undocumented route or status, and when the spec documents one the router does not implement.
- **Engine regression:** the cases in `scripts/check-wasm.mjs` (savings backdate, mortgage solve, overrides, replay balance checks, period validation) are ported to native Rust tests that go through the router and persistence.
- **Browser end-to-end:** runs against a production build under the Pages base path. It opens both demos, posts a backdated entry, runs a day end, saves a forecast, applies an override, reloads and checks that state persisted, then opens a second tab and expects `423`.

## Build and toolchain

- CI on Ubuntu adds `clang` with the wasm32 target, `typify` and `openapi-typescript` generation, and the check that generated files are committed.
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
