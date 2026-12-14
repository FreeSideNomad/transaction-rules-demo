# Product Studio slice 4: Version comparison — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run two Account Type revisions on the same opening inputs and show what changed: the outcome (positions, instalments) and the configuration diff. Then mark the Product Studio release shipped in PLAN.md.

**Architecture:** A stateless `POST /account-type-comparisons` opens both revisions in memory through the existing recipe path (`candidate`). It advances live sides to `through`, computes exact decimal differences in Rust, and diffs `{configuration, presentation, calendars}` as JSON Pointer changes. Nothing is stored. A Studio page reuses `OpeningForm` for the inputs and renders the two sides, the differences and the diff.

**Tech Stack:** Rust (`rust_decimal`, `serde_json`, axum), OpenAPI 3.1, React 19, Playwright.

Spec: `docs/superpowers/specs/2026-12-14-product-studio-design.md` (Comparison, Diff, REST `POST /account-type-comparisons`, `compare` screen).

## Global Constraints

- Nothing is stored by a comparison: no preview rows, no accounts.
- Amount arithmetic only in Rust with `rust_decimal::Decimal` (amounts are decimal strings); React never subtracts amounts.
- A side the engine or the recipe rejects is reported in that side (`error: {code, detail, diagnostics}`), and the other side is still returned; the HTTP status is 200 when both revisions exist.
- JSON Pointer paths follow RFC 6901 (`~` → `~0`, `/` → `~1`).
- API changes go to `api/openapi.yaml`, then `bun run lint:api && bun run generate:api`; commit the generated files.
- Checks: `cargo test --locked --manifest-path engine/Cargo.toml`, `cargo fmt`, `bun test src`, `bun run build`, `bun run build:engine && bunx playwright test --project chromium`.
- Commit messages: imperative sentence, end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: JSON diff

**Files:**
- Create: `engine/src/diff.rs` (with `#[cfg(test)] mod tests` inside)
- Modify: `engine/src/lib.rs` (`mod diff;`)

**Interfaces:**
- Produces:
  ```rust
  #[derive(Debug, Clone, PartialEq, serde::Serialize)]
  pub struct Change { pub path: String, pub left: Option<Value>, pub right: Option<Value> }
  /// Differences between two documents: objects by key (sorted), arrays by index, other values by equality.
  /// A key or index present on one side only is one change with the other side `None`.
  pub fn changes(left: &Value, right: &Value) -> Vec<Change>;
  ```
  Serialised `left`/`right` are `null` when absent (`#[serde(serialize_with = …)]` not needed: `Option<Value>` serialises `None` as `null`; an explicit JSON `null` value on a side is `Some(Value::Null)` — the API documents that `null` means "absent or null").

- [ ] **Step 1: Tests**
  ```rust
  #[test]
  fn reports_changed_added_and_removed_leaves_with_pointers() {
      let left = json!({ "rates": [{ "name": "interest", "tiers": { "2027-01-01": [{ "rate": "0.0365" }] } }], "a/b": 1, "gone": true });
      let right = json!({ "rates": [{ "name": "interest", "tiers": { "2027-01-01": [{ "rate": "0.04" }] } }], "a/b": 2, "new~": [1] });
      assert_eq!(changes(&left, &right), vec![
          Change { path: "/a~1b".into(), left: Some(json!(1)), right: Some(json!(2)) },
          Change { path: "/gone".into(), left: Some(json!(true)), right: None },
          Change { path: "/new~0".into(), left: None, right: Some(json!([1])) },
          Change { path: "/rates/0/tiers/2027-01-01/0/rate".into(), left: Some(json!("0.0365")), right: Some(json!("0.04")) },
      ]);
  }
  #[test]
  fn equal_documents_have_no_changes_and_arrays_compare_by_index() {
      assert!(changes(&json!({ "x": [1, 2] }), &json!({ "x": [1, 2] })).is_empty());
      assert_eq!(changes(&json!([1]), &json!([1, 2])), vec![Change { path: "/1".into(), left: None, right: Some(json!(2)) }]);
      assert_eq!(changes(&json!(1), &json!("1")), vec![Change { path: "".into(), left: Some(json!(1)), right: Some(json!("1")) }]);
  }
  ```
  Ordering: depth-first, object keys in sorted order (the union of both sides' keys), array indices ascending.
- [ ] **Step 2:** `cargo test --locked --manifest-path engine/Cargo.toml diff` — FAIL.
- [ ] **Step 3:** Implement recursively.
- [ ] **Step 4:** Tests pass; `cargo fmt`.
- [ ] **Step 5: Commit** `git commit -m "Diff JSON documents as JSON Pointer changes"`

---

### Task 2: Comparison service, route and contract

**Files:**
- Modify: `engine/src/service.rs`, `engine/src/router.rs`, `api/openapi.yaml` (+ generated), `engine/src/tests/service.rs`, `engine/src/tests/router.rs`, `engine/src/tests/conformance.rs`

**Interfaces:**
- Consumes: `diff::changes`; existing `candidate(kind, OpeningRequest::Form(form))`, `act(kind, state, action)`, `without(view, keys)`, `published(record)`.
- Produces:
  ```rust
  impl Service {
      pub async fn compare(&self, left: &str, right: &str, form: OpeningForm, through: Option<String>) -> ApiResult<Value>;
  }
  ```
  Response:
  ```json
  {
    "left":  { "product_revision": "…", "number": 1, "snapshot": { …AccountPreviewView without state… } },
    "right": { "product_revision": "…", "number": 2, "error": { "code": "engine_rejected", "detail": "…", "diagnostics": [] } },
    "outcomes": [ { "kind": "position", "name": "balance", "left": "10000.00", "right": "10000.00", "difference": "0.00" },
                  { "kind": "first_payment", "name": "payment", "left": "…", "right": "…", "difference": "…" },
                  { "kind": "total_payments", "name": "payment", "left": "…", "right": "…", "difference": "…" } ],
    "changes": [ { "path": "/configuration/rates/0/…", "left": "0.0365", "right": "0.04" } ]
  }
  ```
  Rules:
  - Unknown `left` or `right` → 404 `account_type_not_found` (whole request).
  - `through` present: must be a valid date on or after `form.opened_on`, else 422 `through_invalid` with diagnostic `/through` "Run through a date on or after the opening date.". Live sides then run `{"kind": "advance", "to": through}` after opening; forecast sides ignore `through`.
  - Each side: `candidate(&kind, OpeningRequest::Form(form.clone()))`, then the advance; an `ApiError` becomes that side's `error` object `{code, detail, diagnostics}` (expose `ApiError`'s fields as needed — add `pub` getters if they are private). `snapshot` = the view without `state` (keep `projection`).
  - `outcomes` only when both sides have a snapshot: one `position` row per position name present on either side, in left-then-right order of first appearance (missing amount → `null`, difference `null`); difference = `right − left` as `Decimal`, rendered with `Decimal::to_string()` after `normalize()`? **No** — keep the scale of the larger operand: compute `right - left` with `rust_decimal` (its scale is the max of the operands' scales) and `to_string()` it. When both sides are forecast and have instalments: `first_payment` (first instalment amount) and `total_payments` (sum of instalment amounts), `name` = `"payment"`.
  - `changes` = `diff::changes` of `{configuration, presentation, calendars}` built from each revision's `published()` resource (use the `calendars` binding list if slice 3 added it to the resource; otherwise omit that key).
- Route: `("POST", "/account-type-comparisons")`; body `{ left: string, right: string, form: OpeningForm, through?: string }` (400 `invalid_body` naming the field for wrong types, like `opening_request`'s form parsing); 200 with the JSON above.

- [ ] **Step 1: Failing service tests**
  ```rust
  fn savings_form() -> OpeningForm { /* use the existing `form(...)` helper's OpeningForm: mode live, opened_on 2027-01-01, values initial_deposit 20000, margin_percent 0 */ }

  #[test]
  fn comparing_two_savings_rates_shows_the_interest_difference() {
      let service = seeded();
      let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
      let mut configuration = base["configuration"].clone();
      configuration["rates"][0]["tiers"]["2027-01-01"][1]["rate"] = json!("0.0465");
      let right = block_on(service.publish_type(Publication { configuration, presentation: Some(base["presentation"].clone()),
          base_revision: Some("tiered-savings-v2".into()), note: None, ..Default::default() })).unwrap();
      let right = right["product_revision"].as_str().unwrap();
      let result = block_on(service.compare("tiered-savings-v2", right, savings_form(), Some("2027-01-31".into()))).unwrap();
      assert_eq!(result["left"]["number"], 1);
      assert_eq!(result["right"]["number"], 2);
      assert_eq!(result["left"]["snapshot"]["businessDate"], "2027-01-31");
      let accrued = result["outcomes"].as_array().unwrap().iter().find(|o| o["name"] == "accrued").unwrap();
      assert!(decimal(&accrued["difference"]) > Decimal::ZERO);
      assert_eq!(decimal(&accrued["right"]) - decimal(&accrued["left"]), decimal(&accrued["difference"]));
      let paths: Vec<_> = result["changes"].as_array().unwrap().iter().map(|c| c["path"].as_str().unwrap().to_owned()).collect();
      assert_eq!(paths, vec!["/configuration/rates/0/tiers/2027-01-01/1/rate"]);
  }

  #[test]
  fn comparing_mortgages_reports_payments_and_a_rejected_side() {
      let service = seeded();
      let form = /* forecast form: opened_on 2025-01-15, values loan_amount 500000, term_years 30 */;
      let same = block_on(service.compare("fixed-mortgage-v1", "fixed-mortgage-v1", form.clone(), None)).unwrap();
      let kinds: Vec<_> = same["outcomes"].as_array().unwrap().iter().map(|o| o["kind"].as_str().unwrap().to_owned()).collect();
      assert!(kinds.contains(&"first_payment".to_owned()) && kinds.contains(&"total_payments".to_owned()));
      assert!(same["changes"].as_array().unwrap().is_empty());
      // Savings' recipe does not know the mortgage fields: that side is rejected, the other still opens.
      let mixed = block_on(service.compare("fixed-mortgage-v1", "tiered-savings-v2", form, None)).unwrap();
      assert!(mixed["left"]["snapshot"].is_object());
      assert_eq!(mixed["right"]["error"]["code"], "opening_invalid");
      assert!(mixed.get("outcomes").map_or(true, |o| o.as_array().unwrap().is_empty()));
  }

  #[test]
  fn comparison_errors_and_nothing_is_stored() {
      let (store, service) = stored();
      block_on(service.ensure_seeded()).unwrap();
      let before = count_previews(&store);
      failure(block_on(service.compare("missing", "tiered-savings-v2", savings_form(), None)), 404, "account_type_not_found");
      assert_eq!(diagnostics(block_on(service.compare("tiered-savings-v2", "tiered-savings-v2", savings_form(), Some("2026-12-31".into()))), "through_invalid")[0].path, "/through");
      block_on(service.compare("tiered-savings-v2", "tiered-savings-v2", savings_form(), Some("2027-01-10".into()))).unwrap();
      assert_eq!(count_previews(&store), before);
  }
  ```
  Replace the `/* … */` placeholders with the file's real helpers (`form(mode, opened_on, values)` returns an `OpeningRequest`; add a sibling that returns the bare `OpeningForm`). If `Publication` has no `Default`, derive it (`#[derive(Default)]`) or spell all fields. Decide which outcomes to omit on a rejected side by the "outcomes only when both sides have a snapshot" rule: emit `"outcomes": []`.
- [ ] **Step 2:** Run — FAIL (no `compare`).
- [ ] **Step 3:** Implement the service, route, router test (`POST` returns 200 and a body with `left`, `right`, `outcomes`, `changes`), conformance cases (200, 400, 404, 422) and OpenAPI:
  - `ComparisonRequest` (`left`, `right`, `form: OpeningForm`, `through: date`), `ComparisonSide` (`product_revision`, `number`, `snapshot: AccountPreviewView` | `error: Error`; `oneOf` two shapes or both optional — keep `additionalProperties: false`), `ComparisonOutcome` (`kind: enum [position, first_payment, total_payments]`, `name`, `left: string|null`, `right: string|null`, `difference: string|null`), `ConfigurationChange` (`path`, `left`, `right` — any JSON), `Comparison` (`left`, `right`, `outcomes`, `changes`).
  - Path `/account-type-comparisons` `post` with 200, 400, 404, 405, 415, 422.
- [ ] **Step 4:** Native suite, `cargo fmt`, `bun run lint:api && bun run generate:api`, `bun run build` — pass.
- [ ] **Step 5: Commit** `git commit -m "Compare two Account Type revisions on the same opening inputs"`

---

### Task 3: Comparison page

**Files:**
- Create: `src/components/studio/revision-comparison.tsx`
- Modify: `src/account-api.ts`, `src/account-browser-api.ts` (`compareTypes(left, right, form, through?)`), `src/components/opening-form.tsx` (optional props to hide the account name and rename the submit button), `src/components/studio/studio-paths.ts` (`studioComparePath(left, right)` → `'#/studio/compare?left=' + encodeURIComponent(left) + '&right=' + encodeURIComponent(right)`), `src/components/studio/account-type-revision.tsx` ("Compare with previous" link when `base_revision` is set: `studioComparePath(base, id)`), `src/main.tsx` (route `studio/compare` with query parsing; page label "Compare revisions"; highlights "Account types")

**Interfaces:**
- `OpeningForm` gains `{ nameless?: boolean; submitLabel?: string }`; with `nameless` the "Account name" field is not rendered and `onSubmit` receives `''` as the label. Default behaviour unchanged.
- `AccountApi.compareTypes(left: string, right: string, form: OpeningForm, through?: string): Promise<Comparison>` with `export type Comparison = Schemas['Comparison']`.

Behaviour:
1. h1 "Compare revisions". Two selects labelled "Left revision" and "Right revision", listing every revision of the left revision's lineage as `revision N` (changing one updates the hash).
2. The left revision's `display` drives `OpeningForm` (`nameless`, `submitLabel="Run comparison"`). For live-capable types (`display.opening.modes` includes `live`) a date input "Run through" (default: 30 days after the form's opening date is not knowable before submit — default empty; when empty, send no `through`).
3. Results, after Run: a table "Outcome" with columns Measure, `revision L`, `revision R`, Difference. Measure labels: positions via `positionLabel(display, name)`; `first_payment` → "First payment"; `total_payments` → "Total of payments". Amounts through `formatAccountAmount(amount, currency, fullPrecision)` from `src/lib/account-money.ts` (currency from the left snapshot); difference prefixed `+` when positive; `null` → "—". A side with `error` shows "Revision N could not open: <detail>" (`role="alert"`) and its diagnostics.
4. "Configuration changes" table: Path (`<code>`), revision L, revision R (compact JSON, "—" for null); "No configuration changes." when empty.
5. Each side has a link "Open account on revision N" → `configuredOpeningPath(revision)`.
7. Label collisions: on the Account Types list (`src/components/studio/account-type-list.tsx`), when two lineages resolve to the same label, show the lineage name as secondary text under the label (`<small className="lineage-name">{lineage}</small>`) for those rows. The comparison page's description line names the lineage ("Lineage <name>") so a reused label is still unambiguous.
6. A 404 shows "That revision is unavailable." Form diagnostics returned as a whole-request 422 (`through_invalid`) appear under the Run through field.

- [ ] **Step 1:** API client + types + path helper + route; `bun run build`.
- [ ] **Step 2:** `OpeningForm` props; page.
- [ ] **Step 3:** `bun run build`, `bun test src` — pass.
- [ ] **Step 4: Commit** `git commit -m "Compare Account Type revisions in Product Studio"`

---

### Task 4: Release acceptance end to end, and PLAN.md

**Files:**
- Modify: `e2e/studio.spec.ts`, `PLAN.md`, `README.md` (only if it lists Studio routes)

- [ ] **Step 1: The acceptance test**
  ```ts
  test('a rate revision is compared on the same inputs and opens a new account while the old one keeps its bindings', async ({ page }) => {
    // Publish revision 2 with a higher top tier.
    await page.goto('#/studio/account-types/tiered-savings-v2/rates');
    await page.getByLabel('Rate (%) tier 2, 2027-01-01, interest').fill('4.65');
    await page.getByRole('button', { name: 'Publish revision' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiered savings · revision 2');

    await page.getByRole('link', { name: 'Compare with previous' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Compare revisions');
    await page.getByLabel('Opening date').fill('2027-01-01');
    await page.getByLabel('Initial deposit').fill('20000');
    await page.getByLabel('Run through').fill('2027-01-31');
    await page.getByRole('button', { name: 'Run comparison' }).click();
    const outcome = page.getByRole('table', { name: 'Outcome' });
    await expect(outcome.getByRole('row', { name: /Interest earned/ })).toContainText('+');
    await expect(page.getByRole('table', { name: 'Configuration changes' })).toContainText('/configuration/rates/0/tiers/2027-01-01/1/rate');

    await page.getByRole('link', { name: 'Open account on revision 2' }).click();
    await page.getByLabel('Account name').fill('Higher rate savings');
    await page.getByLabel('Opening date').fill('2027-01-01');
    await page.getByLabel('Initial deposit').fill('20000');
    await page.getByRole('button', { name: 'Review opening' }).click();
    await page.getByRole('button', { name: 'Open account' }).click();
    await expect(page.getByRole('link', { name: 'Tiered savings · revision 2' })).toBeVisible();

    await page.goto('#/accounts');
    await page.getByRole('link', { name: 'Open Tiered Savings' }).click();
    await page.reload();
    await expect(page.getByRole('link', { name: 'Tiered savings · revision 1' })).toBeVisible();
  });
  ```
  Give the two result tables accessible names (`<table aria-label="Outcome">`, `aria-label="Configuration changes"`) in Task 3 if they lack them; adjust only selectors that differ from the implemented UI.
- [ ] **Step 2:** `bun run build:engine && bunx playwright test --project chromium` — all pass.
- [ ] **Step 3: PLAN.md.** Change the status line to say everything through *Product Studio* is shipped and *Revolving credit card* is next. In the Product Studio row append: `**Shipped** 2026-12-14: Account Type revisions numbered per lineage with base-revision conflicts, JSON editing of configuration and presentation, a rate grid that publishes rate revisions, calendar revisions bound into Account Type revisions, and a comparison of two revisions on the same opening inputs with outcome and configuration differences. Checked with the Playwright suite and on the deployed site.` (the controller edits the "Checked …" wording after the live check). Link the spec in the sentence that lists the designs, after the Account Type presentation design: `Product Studio has its own [design](docs/superpowers/specs/2026-12-14-product-studio-design.md).`
- [ ] **Step 4: Commit** `git commit -m "Check the Product Studio acceptance end to end and mark it shipped"`
