# Product Studio slice 3: Persisted calendars — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calendars become persisted, immutable, numbered revisions. Each Account Type revision records which calendar revisions it binds. The Studio edits holidays on a month control, publishes a calendar revision, and rebinds it in a new Account Type revision. Existing accounts keep the calendars their revision bound.

**Architecture:** Migration `0004` creates `calendar_revisions` and adds `account_types.calendar_bindings` (JSON array of calendar revision ids). The repository resolves an Account Type's calendars, by id or by matching an embedded body, in the same transaction as the Account Type insert. The service copies bound bodies into `configuration.calendars` so the engine path is unchanged, and backfills old workspaces at startup. React gets calendar list and calendar revision pages, binding selects in the Account Type editor, and a calendars line on account detail.

**Tech Stack:** Rust (`axum`, `rusqlite`, `transaction-rules =0.3.1` `Calendar`), OpenAPI 3.1, React 19 + `react-day-picker` (`src/components/ui/calendar.tsx`), Playwright.

Spec: `docs/superpowers/specs/2026-12-14-product-studio-design.md` (Calendars, Rebinding, Calendar revision, Publishing with calendars, REST additions, `calendars` screen). Deviation from the spec: the calendar table comes in migration `0004` rather than `0003`, because slice 1 already shipped `0003`.

## Global Constraints

- The schema uses only SQL that SQLite and PostgreSQL share. Bindings are a JSON text column parsed in Rust (no `json_extract`).
- Revisions are immutable. `calendar_bindings` is written once: at insert, or by the backfill when it is `NULL`.
- A calendar body is stored **normalised**: deserialize into `transaction_rules::Calendar`, then `serde_json::to_value` it. Body equality means equality of normalised values.
- Calendar lineage = calendar `name`; numbers 1, 2, 3… per lineage, in publish order; `(lineage, number)` unique. Revision ids are random 32-hex (`lower(hex(randomblob(16)))`), seeded ones included.
- The engine path is unchanged: the engine still reads `configuration.calendars`.
- A failed publish writes nothing (calendar inserts and the Account Type insert share one transaction).
- API changes go to `api/openapi.yaml`, then `bun run lint:api && bun run generate:api`; commit the generated files.
- Checks: `cargo test --locked --manifest-path engine/Cargo.toml`, `cargo fmt`, `bun test src`, `bun run build`, `bun run build:engine && bunx playwright test --project chromium`.
- Commit messages: imperative sentence, end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Calendar revisions and bindings in the repository

**Files:**
- Create: `engine/migrations/0004_calendar_revisions.sql`
- Modify: `engine/src/repo/mod.rs`, `engine/src/repo/sqlite.rs`, `engine/src/repo/contract.rs`
- Modify: `engine/src/service.rs`, `engine/src/tests/*.rs` (only to fill new fields so it compiles: `calendars: vec![]`)

**Interfaces:**
- Produces:
  ```rust
  #[derive(Debug, Clone, PartialEq)]
  pub struct CalendarRecord { pub revision: String, pub lineage: String, pub number: i64,
      pub base_revision: Option<String>, pub body: Value }
  #[derive(Debug, Clone)]
  pub struct NewCalendar { pub lineage: String, pub base_revision: Option<String>, pub body: Value }
  /// How an Account Type revision names one of its calendars.
  #[derive(Debug, Clone)]
  pub enum CalendarRef { Revision(String), Body(Value) }
  // NewAccountType gains: pub calendars: Vec<CalendarRef>   (configuration order)
  // AccountTypeRecord gains: pub calendar_bindings: Vec<String> (revision ids, configuration order)
  // Missing gains: Calendar
  #[async_trait]
  pub trait Calendars: Send + Sync {
      async fn insert_calendar(&self, new: NewCalendar) -> RepoResult<CalendarRecord>; // Stale like Account Types
      async fn calendar(&self, revision: &str) -> RepoResult<Option<CalendarRecord>>;
      async fn calendars(&self) -> RepoResult<Vec<CalendarRecord>>; // publish order
      /// Binds the calendars of rows whose bindings are NULL, from `configuration.calendars`.
      async fn backfill_calendar_bindings(&self) -> RepoResult<u64>;
  }
  pub trait Store: AccountTypes + Accounts + Previews + Workspace + Calendars {}
  ```
  Resolution inside `insert_account_type` (same immediate transaction, before inserting the type):
  - `CalendarRef::Revision(id)` → must exist, else `RepoError::NotFound(Missing::Calendar)`; bind `id`.
  - `CalendarRef::Body(body)` → lineage = `body["name"]`; among that lineage's revisions pick the **highest number** whose body equals `body`; if none, insert a new calendar revision (base = latest in lineage or `None`) and bind it.
  `reset()` also deletes `calendar_revisions` (delete `account_types` first or order deletes to satisfy nothing — there are no FKs between them; keep it simple).
  `backfill_calendar_bindings`: for each `account_types` row with `calendar_bindings IS NULL`, in `created_seq` order, resolve each `configuration.calendars[i]` as `CalendarRef::Body` (normalisation is the service's job; the repository compares values as given) and set the column; one transaction; returns rows changed.

- [ ] **Step 1: Migration** `engine/migrations/0004_calendar_revisions.sql`:
  ```sql
  CREATE TABLE calendar_revisions (
    revision TEXT PRIMARY KEY,
    lineage TEXT NOT NULL,
    number INTEGER NOT NULL,
    base_revision TEXT,
    body TEXT NOT NULL,
    created_seq INTEGER NOT NULL UNIQUE,
    UNIQUE (lineage, number)
  );
  ALTER TABLE account_types ADD COLUMN calendar_bindings TEXT;
  ```
  Register as migration 4; update the existing test that asserts the applied migration list (it expects `1,2,3` today).

- [ ] **Step 2: Failing contract tests** (add to `run_all`):
  ```rust
  fn calendar(name: &str, holidays: &[&str]) -> Value {
      json!({ "name": name, "is_default": true,
              "holidays": holidays.iter().map(|d| json!({ "description": "Holiday", "value": d })).collect::<Vec<_>>() })
  }

  async fn calendars_are_numbered_and_refuse_a_stale_base(store: &dyn Store) {
      store.reset().await.unwrap();
      let c1 = store.insert_calendar(NewCalendar { lineage: "bank".into(), base_revision: None, body: calendar("bank", &["2027-01-01"]) }).await.unwrap();
      let c2 = store.insert_calendar(NewCalendar { lineage: "bank".into(), base_revision: Some(c1.revision.clone()), body: calendar("bank", &["2027-01-01", "2027-12-25"]) }).await.unwrap();
      assert_eq!((c1.number, c2.number), (1, 2));
      assert_eq!(c1.revision.len(), 32);
      let stale = store.insert_calendar(NewCalendar { lineage: "bank".into(), base_revision: Some(c1.revision.clone()), body: calendar("bank", &[]) }).await;
      assert!(matches!(stale, Err(RepoError::Stale)));
      assert_eq!(store.calendar(&c2.revision).await.unwrap(), Some(c2.clone()));
      assert_eq!(store.calendars().await.unwrap().len(), 2);
      assert_eq!(store.calendar("missing").await.unwrap(), None);
  }

  async fn account_types_bind_calendars_by_revision_or_body(store: &dyn Store) {
      store.reset().await.unwrap();
      let mut first = sample_in("alpha", Some("a1"), None);
      first.calendars = vec![CalendarRef::Body(calendar("bank", &["2027-01-01"])), CalendarRef::Body(calendar("branch", &[]))];
      let a1 = store.insert_account_type(first).await.unwrap();
      assert_eq!(a1.calendar_bindings.len(), 2);
      assert_eq!(store.calendars().await.unwrap().len(), 2);
      // An equal body binds the existing revision.
      let mut again = sample_in("beta", Some("b1"), None);
      again.calendars = vec![CalendarRef::Body(calendar("bank", &["2027-01-01"]))];
      let b1 = store.insert_account_type(again).await.unwrap();
      assert_eq!(b1.calendar_bindings[0], a1.calendar_bindings[0]);
      assert_eq!(store.calendars().await.unwrap().len(), 2);
      // An explicit revision binds that revision.
      let bank2 = store.insert_calendar(NewCalendar { lineage: "bank".into(), base_revision: None, body: calendar("bank", &["2027-12-25"]) }).await.unwrap();
      let mut rebound = sample_in("alpha", Some("a2"), Some("a1"));
      rebound.calendars = vec![CalendarRef::Revision(bank2.revision.clone()), CalendarRef::Revision(a1.calendar_bindings[1].clone())];
      let a2 = store.insert_account_type(rebound).await.unwrap();
      assert_eq!(a2.calendar_bindings, vec![bank2.revision.clone(), a1.calendar_bindings[1].clone()]);
      assert_eq!(store.account_type("a1").await.unwrap().unwrap().calendar_bindings, a1.calendar_bindings);
      // An unknown revision fails and writes nothing.
      let mut unknown = sample_in("gamma", Some("g1"), None);
      unknown.calendars = vec![CalendarRef::Body(calendar("other", &[])), CalendarRef::Revision("missing".into())];
      assert!(matches!(store.insert_account_type(unknown).await, Err(RepoError::NotFound(Missing::Calendar))));
      assert_eq!(store.account_type("g1").await.unwrap(), None);
      assert_eq!(store.calendars().await.unwrap().len(), 3);
  }
  ```
  `sample_in` (from slice 1) gets `calendars: vec![]`. Add a SQLite-only backfill test next to the slice 1 backfill test: insert two `account_types` rows by SQL (lineage/number set, `calendar_bindings` NULL), one whose configuration embeds `[calendar("bank", ["2027-01-01"])]` and one with no `calendars` key; `backfill_calendar_bindings()` returns 2; the first row's bindings has one id whose calendar body equals the embedded one; the second has `[]`; a second call returns 0.

- [ ] **Step 3: Run** `cargo test --locked --manifest-path engine/Cargo.toml repo` — expected: compile errors.
- [ ] **Step 4: Implement** the types, the trait, SQLite methods (`calendar_bindings` read with `COALESCE(calendar_bindings, '[]')` and parsed as `Vec<String>`; written as JSON text), `insert_calendar` mirroring the Account Type numbering and stale logic, resolution inside `insert_account_type`, backfill, `reset`. Add `Missing::Calendar` to `api_error.rs` as 404 `calendar_not_found`, detail "This calendar revision is unavailable.". The service passes `calendars: vec![]` for now (Task 2 fills it).
- [ ] **Step 5: Run** the full native suite — expected: pass. `cargo fmt`.
- [ ] **Step 6: Commit** `git commit -m "Store calendar revisions and bind them to Account Type revisions"`

---

### Task 2: Calendar API and binding at publish

**Files:**
- Modify: `engine/src/service.rs`, `engine/src/router.rs`, `api/openapi.yaml` (+ generated), `engine/src/tests/service.rs`, `engine/src/tests/router.rs`, `engine/src/tests/conformance.rs`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  ```rust
  // Publication (slice 1) gains: pub calendars: Option<Vec<String>>
  impl Service {
      pub async fn publish_calendar(&self, calendar: Value, base_revision: Option<String>) -> ApiResult<Value>;
      pub async fn list_calendars(&self, lineage: Option<&str>) -> ApiResult<Vec<Value>>;
      pub async fn get_calendar(&self, revision: &str) -> ApiResult<Value>;
  }
  ```
  Calendar resource JSON: `{ "revision", "lineage", "number", "base_revision", "calendar": <normalised body> }`.
  `PublishedAccountType` gains `calendars: [{ "name", "revision", "number" }]` (configuration order; read each bound calendar record).
  Normalisation helper in service.rs:
  ```rust
  /// The engine's form of a calendar, or why it is not one.
  fn normalised(body: &Value) -> Result<Value, String> {
      let calendar: transaction_rules::Calendar = serde_json::from_value(body.clone()).map_err(|e| e.to_string())?;
      serde_json::to_value(calendar).map_err(|e| e.to_string())
  }
  ```
  (`Calendar` is the type `engine/src/accounts.rs` imports from `transaction_rules`.)
  Rules:
  - `publish_calendar`: invalid body → 422 `calendar_invalid` with diagnostic `/calendar` and the serde message; blank name → 422 `calendar_invalid` diagnostic `/calendar/name` "Give the calendar a name."; unknown base → 404 `calendar_not_found`; base in another lineage → 422 `lineage_mismatch` diagnostic `/base_revision`; stale → 409 `revision_conflict`.
  - `publish_type` with `calendars: None`: each `configuration.calendars[i]` that normalises becomes `CalendarRef::Body(normalised)`; one that does not is left to the engine (`checked()` runs first and rejects it as `engine_rejected`).
  - `publish_type` with `calendars: Some(ids)`: duplicate ids or duplicate names → 422 `calendar_duplicate` diagnostic `/calendars/<i>`; unknown id → 422 `calendar_unknown` diagnostic `/calendars/<i>`; otherwise replace `configuration["calendars"]` with the bound bodies in the given order **before** `checked()`, and pass `CalendarRef::Revision(id)`s. `Some(vec![])` removes all calendars.
  - Seeding goes through the same body path, so seeded calendars get revisions 1.
  - `ensure_seeded` on the seeded path runs `backfill_calendar_bindings()` after `backfill_lineage()`. The backfill must normalise: implement it in the service as "for each type with NULL bindings, compute normalised bodies, then call the repository" **or** make the repository method take a normaliser closure `fn(&Value) -> Option<Value>`. Choose the closure; bodies that fail to normalise are skipped (not bound).
- Routes (add to `ROUTES` and `router()`): `GET /calendar-revisions` (`?lineage=`), `POST /calendar-revisions` (body `{calendar: object, base_revision?: string}`, 201 + `Location: /api/v1/calendar-revisions/<id>`), `GET /calendar-revisions/{revision}`. `submitted_type` reads optional `calendars` (array of strings; 400 `invalid_body` naming `calendars` otherwise).

- [ ] **Step 1: Failing service tests**
  ```rust
  #[test]
  fn seeded_calendars_are_revision_one_and_bound() {
      let service = seeded();
      let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
      let names: Vec<_> = kind["calendars"].as_array().unwrap().iter().map(|c| (c["name"].clone(), c["number"].clone())).collect();
      assert_eq!(names, vec![(json!("bank_fixture"), json!(1)), (json!("branch_fixture"), json!(1)), (json!("settlement_fixture"), json!(1))]);
      assert_eq!(block_on(service.list_calendars(None)).unwrap().len(), 3);
      assert_eq!(block_on(service.get_type("tiered-savings-v2")).unwrap()["calendars"], json!([]));
  }

  #[test]
  fn a_new_calendar_revision_is_bound_only_by_a_new_account_type_revision() {
      let service = seeded();
      let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
      let bank1 = kind["calendars"][0]["revision"].as_str().unwrap().to_owned();
      let mut body = block_on(service.get_calendar(&bank1)).unwrap()["calendar"].clone();
      body["holidays"].as_array_mut().unwrap().push(json!({ "description": "Studio holiday", "value": "2026-06-15" }));
      let bank2 = block_on(service.publish_calendar(body, Some(bank1.clone()))).unwrap();
      assert_eq!(bank2["number"], 2);
      // The published Account Type is unchanged.
      assert_eq!(block_on(service.get_type("calendar-mortgage-v1")).unwrap()["calendars"][0]["revision"], bank1);
      let ids: Vec<String> = kind["calendars"].as_array().unwrap().iter().map(|c| c["revision"].as_str().unwrap().to_owned()).collect();
      let rebound = block_on(service.publish_type(Publication {
          configuration: kind["configuration"].clone(), presentation: Some(kind["presentation"].clone()),
          base_revision: Some("calendar-mortgage-v1".into()), note: None,
          calendars: Some(vec![bank2["revision"].as_str().unwrap().into(), ids[1].clone(), ids[2].clone()]),
      })).unwrap();
      assert_eq!(rebound["calendars"][0]["number"], 2);
      let holidays = rebound["configuration"]["calendars"][0]["holidays"].as_array().unwrap();
      assert!(holidays.iter().any(|h| h["value"] == "2026-06-15"));
      // The seeded account still runs on revision 1 of the type, and so on bank_fixture revision 1.
      let account = block_on(service.get_account("calendar-mortgage")).unwrap();
      assert_eq!(account["product"]["calendars"][0]["revision"], bank1);
  }

  #[test]
  fn calendar_publishing_errors() {
      let service = seeded();
      let bank1 = block_on(service.list_calendars(Some("bank_fixture"))).unwrap()[0]["revision"].as_str().unwrap().to_owned();
      let body = block_on(service.get_calendar(&bank1)).unwrap()["calendar"].clone();
      diagnostics(block_on(service.publish_calendar(json!({ "name": "x", "holidays": 3 }), None)), "calendar_invalid");
      block_on(service.publish_calendar(body.clone(), Some(bank1.clone()))).unwrap();
      failure(block_on(service.publish_calendar(body.clone(), Some(bank1.clone()))), 409, "revision_conflict");
      failure(block_on(service.publish_calendar(body, Some("missing".into()))), 404, "calendar_not_found");
      let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
      let with = |ids: Vec<String>| Publication { configuration: kind["configuration"].clone(), presentation: None, base_revision: None, note: None, calendars: Some(ids) };
      assert_eq!(diagnostics(block_on(service.publish_type(with(vec!["missing".into()]))), "calendar_unknown")[0].path, "/calendars/0");
      assert_eq!(diagnostics(block_on(service.publish_type(with(vec![bank1.clone(), bank1]))), "calendar_duplicate")[0].path, "/calendars/1");
  }
  ```
  Plus an upgrade test (like slice 1's): seed, `UPDATE account_types SET calendar_bindings = NULL` and `DELETE FROM calendar_revisions` through `store.connection()`, run `ensure_seeded` again, and assert `calendar-mortgage-v1` binds three revision-1 calendars and the seeded calendar mortgage still opens (`get_account("calendar-mortgage")` succeeds).
  Note: the presentation document of `calendar-mortgage` may reference calendar names; if passing `presentation: None` in `calendar_publishing_errors` matters, keep it `None` (the errors fire before validation of names).
- [ ] **Step 2: Run** — expected: compile failures.
- [ ] **Step 3: Implement** service, router, conformance cases for every new route and status (201, 200, 404, 409, 422, 400), and router tests for `Location`.
- [ ] **Step 4: OpenAPI.** New schemas `CalendarRevision` (`revision`, `lineage`, `number`, `base_revision: string|null`, `calendar: object additionalProperties true`), `CalendarBinding` (`name`, `revision`, `number`); `PublishedAccountType.calendars` (required, array of `CalendarBinding`); request body property `calendars: { type: array, items: { type: string } }` with description "Calendar revision ids to bind, in order. Omit to bind the configuration's embedded calendars."; the three paths with their responses (reuse `NotFound`, `Conflict`, `BadRequest`, `MethodNotAllowed`, `UnsupportedMediaType`; add `UnprocessableCalendar` or reuse `UnprocessableType` with an updated description listing `calendar_invalid`, `calendar_unknown`, `calendar_duplicate`). `bun run lint:api && bun run generate:api`.
- [ ] **Step 5: Run** native suite and `bun run build` — expected: pass.
- [ ] **Step 6: Commit** `git commit -m "Publish calendar revisions and bind them when publishing an Account Type"`

---

### Task 3: Calendar Studio pages

**Files:**
- Create: `src/components/studio/calendar-list.tsx`, `src/components/studio/calendar-revision.tsx`, `src/lib/calendar-days.ts`, `src/lib/calendar-days.test.ts`
- Modify: `src/account-api.ts`, `src/account-browser-api.ts` (calendar calls), `src/components/studio/studio-paths.ts`, `src/main.tsx` (routes; remove the static `CalendarStudio`)

**Interfaces:**
- Produces:
  ```ts
  // account-api.ts
  export type CalendarRevision = Schemas['CalendarRevision'];
  export type CalendarBinding = Schemas['CalendarBinding'];
  interface AccountApi {
    listCalendars(lineage?: string): Promise<CalendarRevision[]>;
    getCalendar(revision: string): Promise<CalendarRevision>;
    publishCalendar(calendar: Record<string, unknown>, base_revision?: string): Promise<CalendarRevision>;
    // publishType's TypePublication gains: calendars?: string[]
  }
  // studio-paths.ts
  export const studioCalendarsPath = '#/studio/calendars';
  export const studioCalendarPath = (revision: string) => '#/studio/calendars/' + encodeURIComponent(revision);
  export const studioEditPath = (revision: string, bind?: string) => …  // appends '?bind=' + encodeURIComponent(bind) when given
  // calendar-days.ts — pure, tested with bun:test
  export type Holiday = { description: string; value: string };     // value YYYY-MM-DD
  export function isoDay(date: Date): string;                       // local calendar date, no UTC shift
  export function dayOf(iso: string): Date;                         // local midnight
  export function toggleHoliday(holidays: Holiday[], iso: string): Holiday[]; // adds {description: 'Holiday', value} sorted by value, or removes
  export function weekendDays(calendar: Record<string, unknown>): number[];   // JS day numbers; [0, 6] when `weekends` absent
  ```
  `weekendDays`: inspect how `business_calendar` serialises `WeekendMask` (see `~/.cargo/registry/src/*/business-calendar-0.1.1/src/` — find `WeekendMask` and its serde form) and map it; when the key is absent return `[0, 6]`.
- Routes: `studio/calendars` → page `calendar` (list); `studio/calendars/<rev>` → page `calendar-revision`; both highlight the "Calendars" nav item. Guard `decodeURIComponent` as slice 1 does.

Behaviour:
1. **List** (h1 "Calendars", description "Holiday calendars are shared, versioned, and bound into Account Type revisions."): rows per lineage (name via `displayModelName`, linking to the latest revision; Latest `revision N`; Revisions count; "Used by" = labels of the latest revision of each Account Type lineage whose `calendars` bind any revision of this calendar lineage).
2. **Revision** (h1 `"<Display name> · revision N"`): a month control (`Calendar` from `src/components/ui/calendar.tsx`, `mode="single"`, `weekStartsOn={1}`, `fixedWeeks`, `showOutsideDays`, `defaultMonth` = month of the first holiday or today) with modifiers `holiday` (dates from the working holiday list) and `weekend` (`{ dayOfWeek: weekendDays(body) }`), class names `calendar-holiday` / `calendar-weekend` as the old static page used. Clicking a day toggles it as a holiday in the working copy (`onDayClick`, using `isoDay`). Beside it: "Holidays" table with a description input per row (`aria-label={'Description for ' + value}`), the date, and a remove button (`aria-label={'Remove ' + value}`); a "Default calendar" fact (Yes/No, read-only). "Publish revision" (disabled until the working copy differs from the stored body) posts `{ ...body, holidays }` with `base_revision`, then navigates to the new revision. A not-latest notice like the Account Type page. A `LineageConflict` shows its message with "Open the latest revision".
3. On a revision page, a panel "Account Types on an older revision" lists the latest revision of each Account Type lineage that binds a different revision of this calendar's lineage, each with a link "Use in a new Account Type revision" → `studioEditPath(typeRevision, thisCalendarRevision)`. Show the panel only on the latest calendar revision; when the list is empty, say "Every Account Type that uses this calendar binds this revision."

- [ ] **Step 1:** Write `calendar-days.test.ts` (isoDay/dayOf round-trip for `2026-06-15`; toggle adds sorted then removes; weekendDays default `[0, 6]` and one non-default case from the real serde form) — run `bun test src` (FAIL), implement, run (PASS).
- [ ] **Step 2:** API client methods; `bun run build`.
- [ ] **Step 3:** Pages and routes; delete the old static `CalendarStudio` and its `holiday` constant.
- [ ] **Step 4:** `bun run build`, `bun test src` — pass.
- [ ] **Step 5: Commit** `git commit -m "Edit and publish calendar revisions in Product Studio"`

---

### Task 4: Calendar bindings in the Account Type editor and on accounts

**Files:**
- Modify: `src/components/studio/account-type-editor.tsx`, `src/components/studio/account-type-revision.tsx`, `src/main.tsx` (parse `?bind=` on the edit route), `src/components/configured-accounts.tsx`

Behaviour:
1. The edit route accepts `#/studio/account-types/<rev>/edit?bind=<calendarRevision>`; pass `bind` to `AccountTypeEditor`.
2. When the base revision binds calendars, the editor shows a "Calendars" panel with one `<select>` per bound calendar, labelled `Calendar <Display name>` (e.g. "Calendar Bank fixture"), whose options are every revision of that calendar's lineage (`revision N`, latest first), defaulting to the base's binding, or to `bind` when `bind` is a revision of that lineage. Publish sends `calendars: [selected ids in the base's order]`. A note is prefilled `Calendars: <name> revision N` for each changed binding, joined by `, `, until the user edits the note (only when a binding changed).
3. The configuration textarea still shows the base configuration; the hint under the panel says "Publishing copies the selected calendar revisions into the configuration."
4. The revision page's facts list adds "Calendars": each binding as a link `"<Display name> · revision N"` to `studioCalendarPath(revision)`, or "—".
5. Account detail: under the slice 1 revision line, when `product.calendars` is non-empty, a line `Calendars: <Display name> · revision N, …` with each item linking to its calendar revision page.

- [ ] **Step 1:** Implement 1–5.
- [ ] **Step 2:** `bun run build` — pass.
- [ ] **Step 3: Commit** `git commit -m "Choose calendar revisions when publishing an Account Type"`

---

### Task 5: End-to-end calendar revision

**Files:**
- Modify: `e2e/studio.spec.ts`

- [ ] **Step 1: Write the test**

```ts
test('a new calendar revision reaches a new Account Type revision and leaves the seeded account alone', async ({ page }) => {
  await page.goto('#/studio/calendars');
  await page.getByRole('link', { name: 'Bank fixture' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 1');
  // Go to June 2026 and mark the 15th.
  const next = page.getByRole('button', { name: /next month/i });
  for (let i = 0; i < 17; i++) await next.click(); // January 2025 → June 2026; adjust to the real defaultMonth
  await page.getByRole('button', { name: /June 15(th)?, 2026/ }).click();
  await expect(page.getByLabel('Description for 2026-06-15')).toBeVisible();
  await page.getByLabel('Description for 2026-06-15').fill('Studio holiday');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank fixture · revision 2');

  await page.getByRole('link', { name: 'Use in a new Account Type revision' }).first().click();
  await expect(page.getByLabel('Calendar Bank fixture')).toHaveValue(/.+/);
  await expect(page.getByLabel('Calendar Bank fixture').locator('option:checked')).toHaveText('revision 2');
  await page.getByRole('button', { name: 'Publish revision' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar mortgage · revision 2');
  await expect(page.getByRole('link', { name: 'Bank fixture · revision 2' })).toBeVisible();

  await page.goto('#/accounts');
  await page.getByRole('link', { name: 'Open Calendar Mortgage' }).click();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Bank fixture · revision 1' })).toBeVisible();
});
```
Read the day-picker's real accessible names for the navigation button and day buttons (react-day-picker v9 labels days like "Monday, June 15th, 2026") and the real `defaultMonth` before running; fix selectors in the test, not the UI copy listed in Tasks 3–4. If the account list link name differs ("Open Calendar Mortgage"), use the real one.

- [ ] **Step 2: Run** `bun run build:engine && bunx playwright test --project chromium` — all pass.
- [ ] **Step 3: Commit** `git commit -m "Check calendar revisions end to end"`
