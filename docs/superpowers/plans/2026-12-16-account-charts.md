# Account Overview Charts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every seeded account's overview shows a configuration-driven chart of cumulative flows and balances. Term products show the posted past plus a projection to maturity; open-ended products show the past. Hovering shows a tooltip, and a click jumps to the ledger or the Schedule.

**Architecture:**
- Each Account Type's presentation document declares `overview.chart`, with areas, lines, a limit, scales and a future date. Publishing validates it.
- A new engine module, `engine/src/chart.rs`, turns stored posting rows and, for term products, a projection run on a copy into bucketed points.
- `Service::account_chart` serves them at `GET /accounts/{id}/chart`.
- React draws them with a hand-written SVG component, `AccountChart`. There is no chart library.

**Tech Stack:** Rust (axum, rusqlite, serde_json, rust_decimal), `transaction-rules` 0.4.0, React 19, TypeScript, openapi-fetch, Bun tests, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-15-account-charts-design.md](../specs/2026-12-15-account-charts-design.md).

## Global Constraints

- **Starts only after the live switch is on `main`** ([plan](2026-12-15-live-instalment-accounts.md)). Task 0 checks this. It is built one after the other with [guided tour slice 2](2026-12-15-guided-tour-slice-2.md), never at the same time, because both edit `src/components/configured-accounts.tsx` and `src/main.tsx`.
- **Engine:** `transaction-rules = "=0.4.0"`. Call only APIs listed at `https://docs.rs/transaction-rules/0.4.0`.
- **Rust:**
  - Run tests with `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`. `cargo test` takes one name filter.
  - Run `rustfmt` only on the Rust files you touch, never a repo-wide `cargo fmt`.
- **API:**
  - `api/openapi.yaml` is the source of truth. After editing it, run `bun run generate:api`, which rewrites `api/openapi.json` and `src/api/schema.d.ts`, then `bun run lint:api`.
  - `engine/src/tests/conformance.rs` exercises every documented status.
- **`GET /accounts/{id}/chart` responses:**
  - `200`.
  - `404` with code `account_not_found` for an unknown account. This is the existing code; the spec's `not_found` means this.
  - `404` with code `no_chart` when the account's Account Type declares no chart.
- **Chart configuration** (`overview.chart`):
  - Fields: `future?: { until: <date name> }`, `areas: [{ id, label, add: [types], subtract?: [types], below?: bool }]`, `lines: [{ id, label, positions: [names] }]`, `limit?: <property name>` and `scales: "shared" | "separate"`.
  - Ids are unique within the chart, and a chart has at least one area or line.
  - The old `{ "series": [...] }` shape is no longer accepted.
- **Diagnostics** follow the existing style `Diagnostic::new(path, code, message)`. The codes are:
  - `unknown_transaction_type`
  - `unknown_position`
  - `unknown_property`
  - `unknown_date`
  - `duplicate_series`
  - `empty_chart`
- **Points:**
  - The first point is the opening date. The last point is the `future.until` date, or for open-ended accounts the business date.
  - Month ends in between. If that gives more than 60 points, year ends instead.
  - A point always falls on the business date.
  - `projected` is true for points after the business date. For a forecast-mode account, every point after opening is projected.
- **Values:**
  - **Areas:** the running sum of `amount` over posting rows whose `type` is in `add`, minus those in `subtract`, with `valueDate` on or before the point.
  - **Lines:** the sum of their positions' last known values on or before the point. Each posting row's `reportedPositions` is read first, then its `positions`, and the value carries forward.
  - **Limit:** the property's value, as a series with `"kind": "limit"`.
  - All values are exact decimal strings.
- **Charts never write the account.** A chart request leaves its revision, snapshot and postings unchanged.
- **Money:** tooltip and table figures use `formatMoney` (`USD 1,000.00`). Axis ticks are compact (`120k`, `1.2m`).
- **Accessibility:**
  - The chart's accessible name is a text summary.
  - A "Show as table" toggle lists every point.
  - Arrow keys move the crosshair and Enter jumps.
  - Reduced motion means no easing.
  - Series differ by pattern as well as colour.
- **Click targets:**
  - **Posted point:** `#/accounts/detail/{id}?from=<period start>&to=<point date>`, the History ledger filtered to that period.
  - **Projected point:** `#/accounts/detail/{id}/schedule?at=<period start>`. On a type with no schedule, a projected point has the tooltip only.
- **Playwright:** copy `playwright.config.ts` to an untracked `playwright.local.config.ts` with `const port = 4377;`, then run `bunx playwright test -c playwright.local.config.ts --project chromium <spec>`. Never commit it. Run `bun run build:engine` before any Playwright run that needs engine changes.
- **Commits** end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Before the push to `main`:** a Claude whole-branch review and a Codex review, at most two Codex passes (the whole branch, then the fix commits). Run Codex in its own worktree copy. `--base` and a prompt cannot be combined. Verify each finding, fix the real ones, and log the rest with a reason. If `codex` cannot run, stop and report.
- **WebKit:** while local WebKit cannot open OPFS on this machine (disk nearly full), run Chromium and Firefox locally, and run WebKit with `gh workflow run browsers.yml --ref <pushed branch>`. It must be green before `main`.

## Files

| File | Responsibility |
|---|---|
| `engine/src/presentation/model.rs` | `Chart`, `ChartArea`, `ChartLine`, `ChartFuture`, `Scales` |
| `engine/src/presentation/validate.rs` | Chart validation |
| `engine/src/chart.rs` (new) | `points`, `build`: rows and projection to the chart body |
| `engine/src/service.rs` | `Service::account_chart` |
| `engine/src/router.rs` | `GET /accounts/{id}/chart` |
| `engine/src/tests/chart.rs` (new) | Shape, identity, no-write and timing tests |
| `engine/fixtures/**/*.presentation.json` | One chart per Account Type (20 documents) |
| `api/openapi.yaml` (+ generated) | `Chart` presentation schema, `AccountChart` response |
| `src/account-api.ts` | `getChart(id)` |
| `src/lib/chart.ts` (+ test) | Ticks, scales, snapping, click targets, summary |
| `src/components/account-chart.tsx` (new) | The SVG chart, tooltip, keyboard and table |
| `src/components/configured-accounts.tsx` | The chart on the overview; ledger period filter; Schedule `at` |
| `src/components/posting-table.tsx` | `PagedRows` opens on the page holding a given row |
| `src/main.tsx` | Parse `from`, `to`, `at` |
| `src/styles.css` | Chart styles |
| `e2e/account-chart.spec.ts` (new) | Browser checks |

---

### Task 0: Preconditions (controller)

- [ ] **Step 1: Check the live switch is on `main`.** On a branch rebased on `origin/main`, run each command:

```bash
grep -n 'transaction-rules = "=0.4.0"' engine/Cargo.toml
grep -n "'schedule'" src/main.tsx
grep -rn '"projection"' engine/src/accounts.rs | head -3
```

Each command must print at least one line. If any prints nothing, stop: this plan waits.

- [ ] **Step 2: Check that guided tour slice 2 isn't building.** Run `git log origin/main --oneline -20`. Also check that no running session's branch edits `configured-accounts.tsx` for slice 2. If slice 2 is mid-build, wait for it to land and rebase.

- [ ] **Step 3: Record the base.** Run `git rev-parse HEAD` and write the result to `.superpowers/sdd/progress.md` as the plan's base.

---

### Task 1: Chart configuration and its validation

**Files:**
- Modify: `engine/src/presentation/model.rs`
- Modify: `engine/src/presentation/validate.rs`
- Modify: `engine/src/presentation/tests.rs`
- Modify: the nine presentation fixtures that have `overview.chart` today (`mortgage`, `calendar-mortgage`, `catalog/06` to `catalog/12`)
- Modify: `engine/src/tests/conformance.rs` (the presentation body at about line 1027 that uses `series`)
- Modify: `api/openapi.yaml` (`Chart` schema at about line 2049 and 2231), then regenerate

**Interfaces:**
- Produces:

```rust
pub struct Chart { pub future: Option<ChartFuture>, pub areas: Vec<ChartArea>, pub lines: Vec<ChartLine>, pub limit: Option<String>, pub scales: Scales }
pub struct ChartFuture { pub until: String }
pub struct ChartArea { pub id: String, pub label: String, pub add: Vec<String>, pub subtract: Vec<String>, pub below: bool }
pub struct ChartLine { pub id: String, pub label: String, pub positions: Vec<String> }
pub enum Scales { Shared, Separate }
```

  - `subtract` and `below` default to empty and false. `areas` and `lines` default to empty.
  - `Scales` serialises in lowercase. Every struct keeps `deny_unknown_fields`.

- [ ] **Step 1: Write the failing tests.** In `engine/src/presentation/tests.rs`, next to the existing `"/overview/chart/series/0/position"` test at about line 638, replace that test with:

```rust
#[test]
fn chart_names_must_exist_in_the_account_type() {
    let diagnostics = validate_overview(json!({ "chart": {
        "future": { "until": "nope_date" },
        "areas": [ { "id": "a", "label": "A", "add": ["nope_type"], "subtract": ["redemption"] } ],
        "lines": [ { "id": "a", "label": "B", "positions": ["nope_position"] } ],
        "limit": "nope_property",
        "scales": "shared"
    } }));
    assert_eq!(diagnostics, vec![
        pair("/overview/chart/future/until", "unknown_date"),
        pair("/overview/chart/areas/0/add/0", "unknown_transaction_type"),
        pair("/overview/chart/lines/0/id", "duplicate_series"),
        pair("/overview/chart/lines/0/positions/0", "unknown_position"),
        pair("/overview/chart/limit", "unknown_property"),
    ]);
}

#[test]
fn a_chart_needs_a_series() {
    let diagnostics = validate_overview(json!({ "chart": { "scales": "shared" } }));
    assert_eq!(diagnostics, vec![pair("/overview/chart", "empty_chart")]);
}

#[test]
fn the_old_series_shape_is_refused() {
    let parsed: Result<Overview, _> = serde_json::from_value(json!({ "chart": { "series": [{ "position": "principal" }] } }));
    assert!(parsed.is_err());
}
```

  - **`validate_overview`:** this is the helper the existing chart test uses, built on the mortgage configuration. If it has another name, use that helper and keep the assertions. The mortgage has `end_date`, `redemption` and `principal`, and no property named `nope_property`.
  - **`pair`:** this is the existing `(path, code)` helper. If the file compares diagnostics another way, keep the expected paths and codes exactly as written.
  - **Diagnostic order:** future, then each area in order (`add` before `subtract`), then each line in order (`id` before `positions`), then the limit, then empty.

- [ ] **Step 2: Run the tests and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml presentation -- --test-threads 4`. Expected: compile errors on `future` and `areas`, or failing assertions.

- [ ] **Step 3: Replace the model.** In `engine/src/presentation/model.rs`, replace `struct Chart` and `struct Series` (at about lines 367 to 377) with:

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Chart {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub future: Option<ChartFuture>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub areas: Vec<ChartArea>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<ChartLine>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<String>,
    pub scales: Scales,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartFuture {
    pub until: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartArea {
    pub id: String,
    pub label: String,
    pub add: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub subtract: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub below: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartLine {
    pub id: String,
    pub label: String,
    pub positions: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scales {
    Shared,
    Separate,
}
```

  Fix every other use of `Series` or `chart.series` that `cargo check` reports. In `resolve.rs` at about line 305, `chart` passes through unchanged.

- [ ] **Step 4: Validate.** In `validate.rs` `overview()`, replace the `series` loop (at about line 736) with:

```rust
        if let Some(chart) = &overview.chart {
            let names = self.names;
            if let Some(future) = &chart.future {
                self.known(&names.dates, &future.until, "date", "unknown_date", "/overview/chart/future/until".into());
            }
            let mut ids = std::collections::HashSet::new();
            for (i, area) in chart.areas.iter().enumerate() {
                let path = format!("/overview/chart/areas/{i}");
                if !ids.insert(area.id.as_str()) {
                    self.push(format!("{path}/id"), "duplicate_series", format!("Another series is already called {}.", area.id));
                }
                for (key, list) in [("add", &area.add), ("subtract", &area.subtract)] {
                    for (j, name) in list.iter().enumerate() {
                        self.known(&names.transaction_types, name, "transaction type", "unknown_transaction_type", format!("{path}/{key}/{j}"));
                    }
                }
            }
            for (i, line) in chart.lines.iter().enumerate() {
                let path = format!("/overview/chart/lines/{i}");
                if !ids.insert(line.id.as_str()) {
                    self.push(format!("{path}/id"), "duplicate_series", format!("Another series is already called {}.", line.id));
                }
                for (j, name) in line.positions.iter().enumerate() {
                    self.position(name, format!("{path}/positions/{j}"));
                }
            }
            if let Some(limit) = &chart.limit {
                self.known(&names.properties, limit, "property", "unknown_property", "/overview/chart/limit".into());
            }
            if chart.areas.is_empty() && chart.lines.is_empty() {
                self.push("/overview/chart", "empty_chart", "Give the chart at least one area or line.");
            }
        }
```

  If `known`'s message wording ("is not a {noun} of …") reads oddly for a noun, leave it as it is. The tests check paths and codes only.

- [ ] **Step 5: Rewrite the nine fixtures.** In each of the nine presentation documents with `"chart": { "series": … }`, replace the chart with its row from spec section 4, written in the new shape. For example, `mortgage.presentation.json` and `calendar-mortgage.presentation.json` get:

```json
"chart": {
  "future": { "until": "end_date" },
  "areas": [
    { "id": "principal", "label": "Principal repaid", "add": ["redemption"], "subtract": ["interestCapitalized"] },
    { "id": "interest", "label": "Interest paid", "add": ["interestCapitalized"] }
  ],
  "lines": [ { "id": "balance", "label": "Balance", "positions": ["principal"] } ],
  "scales": "shared"
}
```

  Task 4 adds charts to the other eleven types and checks every list against identities, so at this point the nine only have to publish. In `conformance.rs` at about line 1027, change the inline `series` chart to `{ "lines": [{ "id": "balance", "label": "Balance", "positions": ["balance"] }], "scales": "shared" }`.

- [ ] **Step 6: Change the API schema.** In `api/openapi.yaml`, replace `components.schemas.Chart` with an object that has:
  - `future` (an object with a required `until` string);
  - `areas` (an array of objects with required `id`, `label` and `add`, plus `subtract` and `below`);
  - `lines` (an array of objects with required `id`, `label` and `positions`);
  - `limit` (a string);
  - `scales` (the enum `shared`, `separate`; required).

  Use `additionalProperties: false` throughout. Then run `bun run generate:api && bun run lint:api`. Expected: lint passes. Fix any TypeScript that read `chart.series`, which `bun run build` reports. The Studio's presentation summary may show the series count: show areas plus lines instead.

- [ ] **Step 7: Run everything.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`, `bun test src` and `bun run build`. Expected: all pass. The seeded workspace still publishes, because the bundled documents are refreshed on open.

- [ ] **Step 8: Commit.** Message: "Declare account charts as cumulative areas and balance lines, and validate their names".

---

### Task 2: Calculate chart points

**Files:**
- Create: `engine/src/chart.rs`
- Modify: `engine/src/lib.rs` (`mod chart;`)
- Create: `engine/src/tests/chart.rs`
- Modify: `engine/src/tests/mod.rs` (`mod chart;`)

**Interfaces:**
- Consumes: `presentation::model::{Chart, Scales}`.
- Produces: `pub(crate) fn points(opened: Date, business: Option<Date>, last: Date) -> (Vec<Date>, &'static str)`. It returns the point dates and `"month"` or `"year"`.
- Produces: `pub(crate) struct Inputs<'a> { pub chart: &'a Chart, pub posted: &'a [Value], pub projected: &'a [Value], pub opened: Date, pub business: Option<Date>, pub last: Date, pub limit: Option<String> }`.
  - `posted` are posting rows with `type`, `valueDate`, `amount`, `positions` and `reportedPositions`.
  - `projected` are the projection's rows.
  - `business` is `None` for a forecast-mode account.
- Produces: `pub(crate) fn build(inputs: Inputs) -> Value`, which is the response body in spec section 2.

- [ ] **Step 1: Write the failing tests** in `engine/src/tests/chart.rs`:

```rust
use crate::chart::{build, points, Inputs};
use crate::presentation::model::Chart;
use serde_json::{json, Value};
use transaction_rules::Date;

fn d(text: &str) -> Date { text.parse().unwrap() }

#[test]
fn points_run_from_opening_through_month_ends_and_the_business_date() {
    let (dates, granularity) = points(d("2026-01-15"), Some(d("2026-03-10")), d("2026-03-10"));
    assert_eq!(granularity, "month");
    assert_eq!(dates, vec![d("2026-01-15"), d("2026-01-31"), d("2026-02-28"), d("2026-03-10")]);
}

#[test]
fn more_than_sixty_month_ends_become_year_ends() {
    let (dates, granularity) = points(d("2026-01-15"), Some(d("2026-12-31")), d("2056-01-15"));
    assert_eq!(granularity, "year");
    assert_eq!(dates.first(), Some(&d("2026-01-15")));
    assert!(dates.contains(&d("2026-12-31")));
    assert_eq!(dates.last(), Some(&d("2056-01-15")));
    assert!(dates.len() <= 61);
}

fn row(kind: &str, date: &str, amount: &str, principal: &str) -> Value {
    json!({ "type": kind, "valueDate": date, "amount": amount, "positions": {}, "reportedPositions": { "principal": principal } })
}

fn mortgage_chart() -> Chart {
    serde_json::from_value(json!({
        "future": { "until": "end_date" },
        "areas": [
            { "id": "principal", "label": "Principal repaid", "add": ["redemption"], "subtract": ["interestCapitalized"] },
            { "id": "interest", "label": "Interest paid", "add": ["interestCapitalized"] }
        ],
        "lines": [ { "id": "balance", "label": "Balance", "positions": ["principal"] } ],
        "scales": "shared"
    })).unwrap()
}

#[test]
fn areas_accumulate_and_lines_carry_forward_across_posted_and_projected_rows() {
    let chart = mortgage_chart();
    let posted = vec![
        row("advance", "2026-01-15", "1000", "1000"),
        row("interestCapitalized", "2026-02-15", "5", "1005"),
        row("redemption", "2026-02-15", "105", "900"),
    ];
    let projected = vec![
        row("interestCapitalized", "2026-03-15", "4.5", "904.5"),
        row("redemption", "2026-03-15", "105", "799.5"),
    ];
    let body = build(Inputs { chart: &chart, posted: &posted, projected: &projected,
        opened: d("2026-01-15"), business: Some(d("2026-02-20")), last: d("2026-03-31"), limit: None });
    let values = |date: &str| body["points"].as_array().unwrap().iter()
        .find(|p| p["date"] == date).unwrap_or_else(|| panic!("no point {date}")).clone();
    assert_eq!(values("2026-01-15")["values"], json!({ "principal": "0", "interest": "0", "balance": "1000" }));
    assert_eq!(values("2026-02-20")["values"], json!({ "principal": "100", "interest": "5", "balance": "900" }));
    assert_eq!(values("2026-02-20")["projected"], false);
    assert_eq!(values("2026-03-31")["values"], json!({ "principal": "200.5", "interest": "9.5", "balance": "799.5" }));
    assert_eq!(values("2026-03-31")["projected"], true);
    assert_eq!(body["granularity"], "month");
    assert_eq!(body["businessDate"], "2026-02-20");
    assert_eq!(body["series"][0], json!({ "id": "principal", "label": "Principal repaid", "kind": "area", "below": false }));
    assert_eq!(body["series"][2], json!({ "id": "balance", "label": "Balance", "kind": "line" }));
}

#[test]
fn a_projected_row_on_or_before_the_business_date_is_not_counted_twice() {
    let chart = mortgage_chart();
    let posted = vec![row("redemption", "2026-02-15", "100", "900")];
    let projected = vec![row("redemption", "2026-02-15", "100", "900")];
    let body = build(Inputs { chart: &chart, posted: &posted, projected: &projected,
        opened: d("2026-01-15"), business: Some(d("2026-02-20")), last: d("2026-02-28"), limit: None });
    let last = body["points"].as_array().unwrap().last().unwrap();
    assert_eq!(last["values"]["principal"], "100");
}

#[test]
fn a_forecast_account_is_projected_after_opening() {
    let chart = mortgage_chart();
    let projected = vec![row("redemption", "2026-02-15", "100", "900")];
    let body = build(Inputs { chart: &chart, posted: &[], projected: &projected,
        opened: d("2026-01-15"), business: None, last: d("2026-02-28"), limit: None });
    let flags: Vec<bool> = body["points"].as_array().unwrap().iter().map(|p| p["projected"].as_bool().unwrap()).collect();
    assert_eq!(flags, vec![false, true, true]);
    assert!(body["businessDate"].is_null());
}

#[test]
fn a_limit_is_a_flat_series() {
    let chart: Chart = serde_json::from_value(json!({ "lines": [ { "id": "balance", "label": "Balance", "positions": ["principal"] } ], "limit": "credit_limit", "scales": "shared" })).unwrap();
    let body = build(Inputs { chart: &chart, posted: &[], projected: &[],
        opened: d("2026-01-01"), business: Some(d("2026-01-31")), last: d("2026-01-31"), limit: Some("5000".into()) });
    assert_eq!(body["series"][1], json!({ "id": "limit", "label": "Limit", "kind": "limit" }));
    assert!(body["points"].as_array().unwrap().iter().all(|p| p["values"]["limit"] == "5000"));
}
```

  - **Opening value of a line:** the opening date has no rows on or before it except the opening transaction. The first test's `2026-01-15` balance is `1000` because the advance is dated that day.
  - **Before any row:** a line with no known value reads `"0"`.
  - **Date parsing:** if `Date` doesn't implement `FromStr`, add `fn d` with the parser the engine already uses for ISO dates. Find it with `grep -n "fn parse_date\|Date::parse" engine/src`.

- [ ] **Step 2: Run the tests and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml chart -- --test-threads 4`. Expected: compile errors, because `crate::chart` doesn't exist yet.

- [ ] **Step 3: Implement** `engine/src/chart.rs`:

```rust
//! Account chart points: cumulative flows and balances by date, from posting rows.

use crate::presentation::model::{Chart, Scales};
use rust_decimal::Decimal;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::str::FromStr;
use transaction_rules::Date;

const MAX_MONTHS: usize = 60;

pub(crate) struct Inputs<'a> {
    pub chart: &'a Chart,
    pub posted: &'a [Value],
    pub projected: &'a [Value],
    pub opened: Date,
    pub business: Option<Date>,
    pub last: Date,
    pub limit: Option<String>,
}

/// Point dates from `opened` to `last`: month ends, or year ends past sixty months,
/// always including the business date.
pub(crate) fn points(opened: Date, business: Option<Date>, last: Date) -> (Vec<Date>, &'static str) {
    let months = month_ends(opened, last);
    let (mut dates, granularity) = if months.len() > MAX_MONTHS {
        (months.into_iter().filter(|date| is_year_end(*date)).collect::<Vec<_>>(), "year")
    } else {
        (months, "month")
    };
    dates.push(opened);
    dates.push(last);
    if let Some(business) = business.filter(|b| *b > opened && *b < last) {
        dates.push(business);
    }
    dates.sort();
    dates.dedup();
    (dates, granularity)
}

fn decimal(value: &Value) -> Decimal {
    value.as_str().and_then(|text| Decimal::from_str(text).ok()).unwrap_or_default()
}

fn text(value: Decimal) -> String {
    value.normalize().to_string()
}

pub(crate) fn build(inputs: Inputs) -> Value {
    let Inputs { chart, posted, projected, opened, business, last, limit } = inputs;
    let (dates, granularity) = points(opened, business, last);
    // Posted rows up to the business date, then projected rows after it.
    let mut rows: Vec<&Value> = posted
        .iter()
        .filter(|row| business.is_some_and(|b| date_of(row) <= b))
        .collect();
    rows.extend(projected.iter().filter(|row| business.map_or(true, |b| date_of(row) > b)));
    rows.sort_by_key(|row| date_of(row));

    let mut sums: BTreeMap<&str, Decimal> = chart.areas.iter().map(|a| (a.id.as_str(), Decimal::ZERO)).collect();
    let mut known: BTreeMap<String, Decimal> = BTreeMap::new();
    let mut next = 0;
    let mut out = Vec::new();
    for date in &dates {
        while next < rows.len() && date_of(rows[next]) <= *date {
            let row = rows[next];
            let kind = row["type"].as_str().unwrap_or_default();
            let amount = decimal(&row["amount"]);
            for area in &chart.areas {
                if area.add.iter().any(|t| t == kind) {
                    *sums.get_mut(area.id.as_str()).unwrap() += amount;
                }
                if area.subtract.iter().any(|t| t == kind) {
                    *sums.get_mut(area.id.as_str()).unwrap() -= amount;
                }
            }
            for source in [&row["positions"], &row["reportedPositions"]] {
                if let Some(map) = source.as_object() {
                    for (name, value) in map {
                        known.insert(name.clone(), decimal(value));
                    }
                }
            }
            next += 1;
        }
        let mut values = Map::new();
        for area in &chart.areas {
            values.insert(area.id.clone(), text(sums[area.id.as_str()]).into());
        }
        for line in &chart.lines {
            let total: Decimal = line.positions.iter().map(|p| known.get(p).copied().unwrap_or_default()).sum();
            values.insert(line.id.clone(), text(total).into());
        }
        if let Some(limit) = &limit {
            values.insert("limit".into(), limit.clone().into());
        }
        let projected = match business {
            Some(b) => *date > b,
            None => *date > opened,
        };
        out.push(json!({ "date": date.to_string(), "projected": projected, "values": values }));
    }

    let mut series: Vec<Value> = chart.areas.iter()
        .map(|a| json!({ "id": a.id, "label": a.label, "kind": "area", "below": a.below }))
        .collect();
    series.extend(chart.lines.iter().map(|l| json!({ "id": l.id, "label": l.label, "kind": "line" })));
    if limit.is_some() {
        series.push(json!({ "id": "limit", "label": "Limit", "kind": "limit" }));
    }
    json!({
        "businessDate": business.map(|b| b.to_string()),
        "granularity": granularity,
        "scales": match chart.scales { Scales::Shared => "shared", Scales::Separate => "separate" },
        "series": series,
        "points": out,
    })
}
```

  - **Missing helpers.** Add `date_of(row: &Value) -> Date`, which parses `row["valueDate"]` with the same parser as the tests. Add `month_ends(opened, last) -> Vec<Date>`, the last day of every month whose end is after `opened` and on or before `last`, and `is_year_end(date) -> bool`. Write `month_ends` with the `transaction_rules::Date` API: check docs.rs 0.4.0 for its year, month and days-in-month accessors. If there are none, use `chrono::NaiveDate`, which the engine already depends on if `grep -n chrono engine/Cargo.toml` prints a line.
  - **Positions versus reported positions.** Reading `positions` before `reportedPositions` lets the engine-reported value win when both are present. The test rows have empty `positions`.

- [ ] **Step 4: Run the tests.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml chart -- --test-threads 4`. Expected: PASS.

- [ ] **Step 5: Commit.** Message: "Turn posting rows into chart points of cumulative flows and balances".

---

### Task 3: Serve `GET /accounts/{id}/chart`

**Files:**
- Modify: `engine/src/service.rs` (`account_chart`)
- Modify: `engine/src/router.rs` (route list at about line 35, route table at about line 73, handler)
- Modify: `engine/src/tests/chart.rs`, `engine/src/tests/conformance.rs`
- Modify: `api/openapi.yaml`, then regenerate; `src/account-api.ts` (`getChart`) and its implementation

**Interfaces:**
- Consumes: Task 2's `chart::build` and `Inputs`.
- Produces:
  - `pub async fn account_chart(&self, id: &str) -> ApiResult<Value>`;
  - the route `GET /accounts/{id}/chart`;
  - TS `getChart(id: string): Promise<AccountChart>`, where `AccountChart = components['schemas']['AccountChart']`.

- [ ] **Step 1: Find the projection and dates in the account view.** Add a temporary test that does three things:
  - prints the keys of `get_account("fixed-mortgage")["record"]["snapshot"]`;
  - prints one row of `postings("fixed-mortgage", 0, 3)["items"]`;
  - prints `preview_action("fixed-mortgage", rev, {"kind":"forecast","to":"2027-12-31"})["snapshot"]["projection"]["postings"][0]`.

  Run it with `--nocapture` and record three things:
  - the path of the maturity date value (for example `snapshot.dates.end_date`), and of the opening date (`openedOn`);
  - that stored rows carry `reportedPositions`;
  - whether projection rows carry `reportedPositions` or `positions`.

  If projection rows carry neither, stop and report: lines can't be projected from rows. The fallback is to read `projection.positions` at each projected point through one forecast per point, which is too slow for 30 years. Delete the temporary test afterwards.

- [ ] **Step 2: Write the failing service tests.** Append to `engine/src/tests/chart.rs`:

```rust
use crate::service::Service;
use futures::executor::block_on;
use std::sync::{Arc, OnceLock};

fn service() -> &'static Service {
    static SERVICE: OnceLock<Service> = OnceLock::new();
    SERVICE.get_or_init(|| {
        let service = Service::new(Arc::new(crate::tests::seeded_store()));
        block_on(service.ensure_seeded()).unwrap();
        service
    })
}

#[test]
fn a_live_mortgage_chart_runs_from_opening_to_maturity_with_today_between() {
    let body = block_on(service().account_chart("fixed-mortgage")).unwrap();
    let points = body["points"].as_array().unwrap();
    assert_eq!(points.first().unwrap()["date"], "2026-01-15");
    assert_eq!(points.last().unwrap()["date"], "2056-01-15");
    assert!(points.iter().any(|p| p["date"] == "2026-12-31" && p["projected"] == false));
    assert_eq!(body["granularity"], "year");
    let first_projected = points.iter().position(|p| p["projected"] == true).unwrap();
    assert!(points[first_projected..].iter().all(|p| p["projected"] == true));
}

#[test]
fn an_open_ended_chart_stops_at_the_business_date() {
    let body = block_on(service().account_chart("credit-card")).unwrap();
    let points = body["points"].as_array().unwrap();
    assert_eq!(points.last().unwrap()["date"], body["businessDate"]);
    assert!(points.iter().all(|p| p["projected"] == false));
}

#[test]
fn a_chart_request_leaves_the_account_unchanged() {
    let before = block_on(service().get_account("calendar-mortgage")).unwrap();
    let postings = block_on(service().postings("calendar-mortgage", 0, u64::MAX)).unwrap()["total"].clone();
    block_on(service().account_chart("calendar-mortgage")).unwrap();
    let after = block_on(service().get_account("calendar-mortgage")).unwrap();
    assert_eq!(before["record"]["revision"], after["record"]["revision"]);
    assert_eq!(before["record"]["snapshot"], after["record"]["snapshot"]);
    assert_eq!(postings, block_on(service().postings("calendar-mortgage", 0, u64::MAX)).unwrap()["total"]);
}

#[test]
fn unknown_accounts_and_types_without_a_chart_are_not_found() {
    let missing = block_on(service().account_chart("nope")).unwrap_err();
    assert_eq!((missing.status.as_u16(), missing.code), (404, "account_not_found"));
}
```

  - **Maturity date:** use the maturity Step 1 found. If the seed's `end_date` isn't `2056-01-15`, use the printed value.
  - **The `no_chart` case:** this is tested in Task 4, once every type has a chart. Here it is covered in conformance, with an account type published without one.
  - **Imports:** if `ApiError` fields have other names, adapt the last assertion.

- [ ] **Step 3: Implement the service method.** In `service.rs`, beside `compare_accounts`:

```rust
    pub async fn account_chart(&self, id: &str) -> ApiResult<Value> {
        let account = self.account(id).await?;
        let kind = self.account_type(&account.product_revision).await?;
        let display = self.presentation(&account.product_revision).await?;
        let Some(chart) = display.overview.chart.clone() else {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "no_chart", "This account type has no chart."));
        };
        let view = self.get_account(id).await?;
        let snapshot = &view["record"]["snapshot"];
        let opened = parse_date(&snapshot["openedOn"])?;
        let live = snapshot["mode"] == "live";
        let business = if live { Some(parse_date(&snapshot["businessDate"])?) } else { None };
        let posted = if live {
            self.store.postings(id, Page { offset: 0, limit: u64::MAX }).await?.items
        } else {
            Vec::new()
        };
        let (last, projected) = match &chart.future {
            Some(future) => {
                let until = parse_date(&snapshot["dates"][&future.until])?;
                let forecast = act(&kind, &json!(account.state), &json!({ "kind": "forecast", "to": until.to_string() }))
                    .map_err(rejected)?;
                let rows = forecast["projection"]["postings"].as_array().cloned().unwrap_or_default();
                (until, rows)
            }
            None => (business.unwrap_or(opened), Vec::new()),
        };
        let limit = chart.limit.as_ref().map(|name| snapshot["properties"][name].as_str().unwrap_or("0").to_owned());
        Ok(chart::build(chart::Inputs { chart: &chart, posted: &posted, projected: &projected, opened, business, last, limit }))
    }
```

  - **Real names.** Replace `self.presentation(…)`, `parse_date`, `snapshot["dates"]`, `snapshot["properties"]` and the forecast view path with what the code base actually has, as Step 1 found them. Copy how `preview_action` calls `act`.
  - **Only one `act` call.** Do not store a preview: `act` returns a view and nothing is written.
  - **Forecast-mode accounts.** `act` with `forecast` also works on them. `posted` stays empty and `business` is `None`.

- [ ] **Step 4: Add the route.** Add `("GET", "/accounts/{id}/chart")` to the documented route list and `("/accounts/{id}/chart", get(account_chart))` to the router table, with the handler:

```rust
async fn account_chart(State(service): Shared, Path(id): Path<String>) -> Reply {
    Ok(Json(service.account_chart(&id).await?))
}
```

  Match the shape of the neighbouring handlers. If `Reply` wraps differently, copy `get_account`'s handler.

- [ ] **Step 5: Add it to the API.** In `api/openapi.yaml`, add `/accounts/{id}/chart` (`get`, operationId `getAccountChart`) with three responses:
  - `200` with schema `AccountChart`: required `granularity` (enum `month`, `year`), `scales` (enum `shared`, `separate`), `series` and `points`, plus a nullable `businessDate`. `series` items have `id`, `label`, `kind` (enum `area`, `line`, `limit`) and an optional `below`. `points` items have `date`, `projected` and `values` (an object with string values).
  - `404` with the existing `Problem` schema, describing both `account_not_found` and `no_chart`.

  Run `bun run generate:api && bun run lint:api`. In `src/account-api.ts`, add `getChart(id: string): Promise<AccountChart>` to the interface and its implementation, copying `compareAccounts`.

- [ ] **Step 6: Conformance.** In `conformance.rs`, cover three cases:
  - `GET /accounts/fixed-mortgage/chart` returns `200` and validates against `AccountChart`;
  - `GET /accounts/nope/chart` returns `404` `account_not_found`;
  - an account opened on a published type without `overview.chart` returns `404` `no_chart`. Reuse the conformance test that already publishes a minimal type and opens an account on it, and drop its `chart`.

- [ ] **Step 7: Time it.** Add an ignored test `time_the_longest_chart` that calls `account_chart("fixed-mortgage")` ten times and prints the mean. Run it with `cargo test --release -j 4 --manifest-path engine/Cargo.toml time_the_longest_chart -- --ignored --nocapture`. Record the native mean in the report. The WASM time comes from Task 6's browser check.

- [ ] **Step 8: Run everything.** Run the full cargo suite, `bun test src`, `bun run build` and `bun run lint:api`. Expected: PASS.

- [ ] **Step 9: Commit.** Message: "Serve each account's chart from its postings and a projection run on a copy".

---

### Task 4: A chart for every Account Type, proven by identities

**Files:**
- Modify: the eleven presentation fixtures without a chart:
  - `tiered-savings`
  - `credit-card`
  - catalog `01`, `03`, `04`, `13`, `15`, `16`, `17`, `18`, `19` and `20`
- Modify: the nine fixtures from Task 1, if an identity fails
- Modify: `engine/src/tests/chart.rs`

**Interfaces:**
- Consumes: Task 3's `Service::account_chart`.
- Produces: every bundled presentation document has a chart.

- [ ] **Step 1: Write the failing tests.** Append to `engine/src/tests/chart.rs`:

```rust
use crate::seed::BUNDLES;
use rust_decimal::Decimal;
use std::str::FromStr;

fn dec(value: &serde_json::Value) -> Decimal { Decimal::from_str(value.as_str().unwrap()).unwrap() }

fn seed_ids() -> Vec<String> {
    BUNDLES.iter().flat_map(|bundle| bundle.seeds().unwrap()).map(|seed| seed.id).collect()
}

#[test]
fn every_seeded_account_has_a_chart() {
    for id in seed_ids() {
        let body = block_on(service().account_chart(&id)).unwrap_or_else(|e| panic!("{id}: {e:?}"));
        assert!(!body["points"].as_array().unwrap().is_empty(), "{id}");
    }
}

/// At maturity a loan's principal repaid plus its balance is the amount lent.
#[test]
fn loans_repay_what_they_lent() {
    for (id, lent) in [
        ("fixed-mortgage", "500000"), ("calendar-mortgage", "500000"), ("fixed-mortgage-forecast", "500000"),
        ("tracker-mortgage", LENT_TRACKER), ("interest-only-mortgage", LENT_IO), ("balloon-mortgage", LENT_BALLOON),
        ("personal-loan", LENT_PERSONAL), ("student-loan", LENT_STUDENT), ("equipment-lease", LENT_LEASE),
        ("deferred-interest-financing", LENT_DEFERRED), ("deferred-interest-financing-carried", LENT_DEFERRED),
    ] {
        let body = block_on(service().account_chart(id)).unwrap();
        let last = body["points"].as_array().unwrap().last().unwrap()["values"].clone();
        let repaid = dec(&last["principal"]);
        let balance = dec(&last["balance"]);
        let lent = Decimal::from_str(lent).unwrap();
        assert!((repaid + balance - lent).abs() <= Decimal::new(1, 2), "{id}: repaid {repaid} + balance {balance} != {lent}");
    }
}

/// An open-ended account's last point equals its current positions.
#[test]
fn open_ended_charts_end_on_the_current_positions() {
    for id in seed_ids() {
        let body = block_on(service().account_chart(&id)).unwrap();
        let points = body["points"].as_array().unwrap();
        if points.iter().any(|p| p["projected"] == true) { continue; }
        let view = block_on(service().get_account(&id)).unwrap();
        let positions = view["record"]["snapshot"]["positions"].as_array().unwrap();
        for series in body["series"].as_array().unwrap().iter().filter(|s| s["kind"] == "line") {
            let line = series["id"].as_str().unwrap();
            let expected: Decimal = line_positions(&id, line).iter()
                .map(|name| positions.iter().find(|p| p["name"] == name.as_str()).map(|p| dec(&p["value"])).unwrap_or_default())
                .sum();
            assert_eq!(dec(&points.last().unwrap()["values"][line]).normalize(), expected.normalize(), "{id} {line}");
        }
    }
}
```

  - **The `LENT_*` constants.** Read each from the seed's opening form (`engine/fixtures/catalog/*.seed.json` `form.values`) and declare them as `const`s, with a comment naming each seed field. For the lease, "lent" is `capex` minus `down_payment`. For deferred interest, it is `purchase_amount`.
  - **The `line_positions(id, line)` helper.** It returns the `positions` of the line with that id from the account's resolved presentation. Read it from the same `presentation` lookup that `account_chart` uses.
  - **The positions path.** If positions in the view are a map rather than an array, adapt the lookup.
  - **Loans whose area isn't called `principal`.** Name the lease's balance line `balance` too, so one identity covers every loan.

- [ ] **Step 2: Run the tests and see them fail.** Run `cargo test -j 4 --manifest-path engine/Cargo.toml chart -- --test-threads 4`. Expected: FAIL, because eleven types have no chart (`no_chart`).

- [ ] **Step 3: Write the eleven charts.** Copy each row of spec section 4 into its presentation document's `overview` as `chart`. For example, `credit-card.presentation.json`:

```json
"chart": {
  "areas": [
    { "id": "spend", "label": "Purchases, cash and transfers", "add": ["purchase", "cash_advance", "balance_transfer"] },
    { "id": "interest", "label": "Interest", "add": ["cap_purch_int", "cap_cash_int", "cap_bt_int"] },
    { "id": "fees", "label": "Fees", "add": ["cash_adv_fee", "late_fee"] },
    { "id": "payments", "label": "Payments", "add": ["payment"], "below": true }
  ],
  "lines": [ { "id": "balance", "label": "Balance", "positions": ["purchases", "cash_advances", "balance_transfers", "billed_interest", "fees"] } ],
  "limit": "credit_limit",
  "scales": "shared"
}
```

  - **Tiered savings:** interest is `daily_interest` and the balance is `balance`.
  - **Term types** add `future`, using the date named in the spec: CD `maturity`, bond `maturity`, escrow `release_date`, factoring `settlement_date`.
  - **Separate scales:** types marked `separate` in the spec use `"scales": "separate"`.

- [ ] **Step 4: Make the identities pass.** Run the chart tests. For each failure, read the account's posting types and amounts:
  - Use the ignored `print_tour_figures` pattern: print the first ten non-accrual rows of the account.
  - Correct the chart's `add` and `subtract` lists, or the line positions, until the identity holds.
  - Never loosen the tolerance or skip an account.
  - Record each correction, with its reason, in the report. The spec's section 4 table gets the same correction in Task 7.

  A loan whose principal is repaid by an instalment type with child postings may need the children in `add` instead of the parent. The printed rows show which.

- [ ] **Step 5: Run everything and commit.** Run the full cargo suite. Expected: PASS. Commit with the message "Give every Account Type a chart, checked by repayment and position identities".

---

### Task 5: The chart component

**Files:**
- Create: `src/lib/chart.ts`, `src/lib/chart.test.ts`
- Create: `src/components/account-chart.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `AccountChart` from `src/api/schema.d.ts`, `formatMoney` and `configuredAccountPath`.
- Produces:
  - `compactTick(value: number): string`;
  - `extent(chart: AccountChart, side: 'left' | 'right'): [number, number]`;
  - `nearestIndex(xs: number[], x: number): number`;
  - `periodStart(chart: AccountChart, index: number): string`;
  - `clickTarget(accountId: string, chart: AccountChart, index: number, hasSchedule: boolean): string | undefined`;
  - `chartSummary(chart: AccountChart, currency: string): string`;
  - the component `AccountChart({ id, chart, currency, hasSchedule }: { id: string; chart: AccountChart; currency: string; hasSchedule: boolean })`.

- [ ] **Step 1: Write the failing unit tests** in `src/lib/chart.test.ts`:

```ts
import { expect, test } from 'bun:test';
import { chartSummary, clickTarget, compactTick, extent, nearestIndex, periodStart } from './chart';
import type { AccountChart } from '../account-api';

const chart: AccountChart = {
  businessDate: '2026-12-31', granularity: 'year', scales: 'shared',
  series: [
    { id: 'principal', label: 'Principal repaid', kind: 'area', below: false },
    { id: 'payments', label: 'Payments', kind: 'area', below: true },
    { id: 'balance', label: 'Balance', kind: 'line' },
  ],
  points: [
    { date: '2026-01-15', projected: false, values: { principal: '0', payments: '0', balance: '500000' } },
    { date: '2026-12-31', projected: false, values: { principal: '7311.2', payments: '1200', balance: '492688.8' } },
    { date: '2027-12-31', projected: true, values: { principal: '15000', payments: '2400', balance: '485000' } },
  ],
};

test('compact ticks', () => {
  expect(compactTick(0)).toBe('0');
  expect(compactTick(950)).toBe('950');
  expect(compactTick(120000)).toBe('120k');
  expect(compactTick(1_250_000)).toBe('1.25m');
  expect(compactTick(-2400)).toBe('-2.4k');
});

test('a shared scale spans stacked areas, areas below zero and lines', () => {
  expect(extent(chart, 'left')).toEqual([-2400, 500000]);
});

test('the nearest point snaps by distance', () => {
  expect(nearestIndex([0, 100, 200], 140)).toBe(1);
  expect(nearestIndex([0, 100, 200], 160)).toBe(2);
});

test('a period starts the day after the previous point', () => {
  expect(periodStart(chart, 0)).toBe('2026-01-15');
  expect(periodStart(chart, 2)).toBe('2027-01-01');
});

test('posted points open the ledger for their period and projected points the schedule', () => {
  expect(clickTarget('m1', chart, 1, true)).toBe('#/accounts/detail/m1?from=2026-01-16&to=2026-12-31');
  expect(clickTarget('m1', chart, 2, true)).toBe('#/accounts/detail/m1/schedule?at=2027-01-01');
  expect(clickTarget('m1', chart, 2, false)).toBeUndefined();
});

test('the summary names each series at the business date and the projection end', () => {
  expect(chartSummary(chart, 'USD')).toBe(
    'Principal repaid USD 7,311.20, Payments USD 1,200.00, Balance USD 492,688.80 to 2026-12-31. Projected to 2027-12-31.');
});
```

  - **The `AccountChart` type.** Export it from `src/account-api.ts` (Task 3 Step 5) as `components['schemas']['AccountChart']`.
  - **The summary.** Without projected points it ends after the business-date sentence. If `formatMoney` puts the currency after the amount, match its real output in the expected strings.

  Run `bun test src/lib/chart.test.ts`. Expected: FAIL (module missing).

- [ ] **Step 2: Implement** `src/lib/chart.ts`:

```ts
import type { AccountChart } from '../account-api';
import { configuredAccountPath } from '../components/account-paths';
import { formatMoney } from './money';

const number = (value: string | undefined) => Number(value ?? 0);

export function compactTick(value: number): string {
  const size = Math.abs(value);
  const trim = (n: number) => String(Number(n.toFixed(2)));
  if (size >= 1_000_000) return trim(value / 1_000_000) + 'm';
  if (size >= 1_000) return trim(value / 1_000) + 'k';
  return trim(value);
}

/** The value range a side of the chart must show: stacked areas above and below zero, lines and the limit. */
export function extent(chart: AccountChart, side: 'left' | 'right'): [number, number] {
  const onSide = (kind: string) => chart.scales === 'shared' || (side === 'left') === (kind === 'area');
  let low = 0, high = 0;
  for (const point of chart.points) {
    let up = 0, down = 0;
    for (const series of chart.series) {
      if (!onSide(series.kind)) continue;
      const value = number(point.values[series.id]);
      if (series.kind === 'area') { if (series.below) down -= value; else up += value; }
      else { low = Math.min(low, value); high = Math.max(high, value); }
    }
    low = Math.min(low, down); high = Math.max(high, up);
  }
  return [low, high];
}

export function nearestIndex(xs: number[], x: number): number {
  let best = 0;
  xs.forEach((value, index) => { if (Math.abs(value - x) < Math.abs(xs[best] - x)) best = index; });
  return best;
}

const nextDay = (date: string) => {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

export function periodStart(chart: AccountChart, index: number): string {
  return index === 0 ? chart.points[0].date : nextDay(chart.points[index - 1].date);
}

export function clickTarget(accountId: string, chart: AccountChart, index: number, hasSchedule: boolean): string | undefined {
  const point = chart.points[index];
  const from = periodStart(chart, index);
  if (!point.projected) return `${configuredAccountPath(accountId)}?from=${from}&to=${point.date}`;
  return hasSchedule ? `${configuredAccountPath(accountId)}/schedule?at=${from}` : undefined;
}

export function chartSummary(chart: AccountChart, currency: string): string {
  const today = [...chart.points].reverse().find(point => !point.projected) ?? chart.points[0];
  const named = chart.series.filter(series => series.kind !== 'limit')
    .map(series => `${series.label} ${formatMoney(today.values[series.id] ?? '0', currency)}`).join(', ');
  const last = chart.points[chart.points.length - 1];
  return `${named} to ${today.date}.` + (last.projected ? ` Projected to ${last.date}.` : '');
}
```

  Import `formatMoney` from wherever it lives today. Find it with `grep -rn "export function formatMoney" src`. Run the tests. Expected: PASS.

- [ ] **Step 3: Build the component.** `src/components/account-chart.tsx` draws this, in a `viewBox` of `0 0 720 260`:
  - **Plot area** `x 48..672`, `y 16..216`. Point `i` sits at `x = 48 + 624 * i / (points.length - 1)`.
  - **Scales:**
    - `y(value, side) = 216 - 200 * (value - low) / (high - low || 1)`, using `extent(chart, side)`.
    - With `separate` scales, areas use `left` and lines and the limit use `right`. With `shared`, everything uses `left`.
  - **Areas:**
    - Each area is a `<path>` stacked on the running total of the areas before it on the same side, upward or `below` downward.
    - Split each area into a posted polygon (points up to the business-date index) and a projected one (from that index on).
    - Fill posted polygons with `var(--chart-N)`. Fill projected ones with `url(#hatch-N)`, a `<pattern>` drawn in the same colour.
  - **Lines:** a solid `<polyline>` over the posted points and a `stroke-dasharray="5 3"` one over the projected points. The limit is a `stroke-dasharray="2 3"` line in `var(--muted-foreground)`.
  - **Today:** a dashed vertical rule labelled "Today" at the business-date index, drawn only when there are projected points.
  - **Axes:**
    - The left axis has 5 ticks with `compactTick`.
    - The right axis is drawn only for `separate` scales, coloured `var(--chart-line)`.
    - x-axis labels: at most 7 dates, as years when the granularity is `year`, otherwise `MMM yy`.
  - **Interaction:**
    - The SVG has `role="img"`, `tabIndex={0}` and `aria-label={chartSummary(chart, currency)}`.
    - `onPointerMove` maps `event.clientX` through `svg.getBoundingClientRect()` to viewBox x and sets `active = nearestIndex(xs, x)`. `onPointerLeave` clears it.
    - `ArrowLeft` and `ArrowRight` move `active`, starting at the business-date index. `Enter` and `onClick` go to `clickTarget(…)` when it is defined, by setting `window.location.hash`.
    - With an active point, draw a vertical crosshair and an absolutely positioned tooltip (`role="status"`). It lists the date, "Posted" or "Projected", and each series' label and `formatMoney` value.
  - **Table:** a "Show as table" `<button aria-pressed>` toggles a `<table>`. Its header row is Date, then each series label, then Status. It has one row per point, with `formatMoney` values.
  - **Legend:** below the chart, one swatch per series in the same fill or dash, with its label.
  - **Test hooks:** `data-testid="account-chart"` on the root, and `data-point-index` on the crosshair.

  In `styles.css`:
  - define `--chart-1` to `--chart-4` and `--chart-line` from existing theme colours;
  - add `.account-chart` with `width: 100%` and `height: auto`, and `@media (max-width: 640px)` with a 200 px max height and a wrapping legend;
  - under `@media (prefers-reduced-motion: reduce)`, set `transition: none` on `.account-chart *`.

- [ ] **Step 4: Run checks and commit.** Run `bun test src` and `bun run build`. Expected: PASS. Commit with the message "Draw account charts as stacked areas and lines with a tooltip, keyboard and a table".

---

### Task 6: The chart on the overview, with jumps to the ledger and the schedule

**Files:**
- Modify: `src/components/configured-accounts.tsx`
- Modify: `src/components/posting-table.tsx` (`PagedRows`)
- Modify: `src/main.tsx` (route query)
- Create: `e2e/account-chart.spec.ts`

**Interfaces:**
- Consumes: Task 5's `AccountChart` and Task 3's `api.getChart`.
- Produces:
  - routes `#/accounts/detail/{id}?from=YYYY-MM-DD&to=YYYY-MM-DD` and `#/accounts/detail/{id}/schedule?at=YYYY-MM-DD`;
  - `ConfiguredAccountDetail` props `period?: { from: string; to: string }` and `at?: string`;
  - `PagedRows` prop `startAt?: (row) => boolean`.

- [ ] **Step 1: Write the failing browser tests** in `e2e/account-chart.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { resetWorkspace } from './helpers';

test.beforeEach(async ({ page }) => { await resetWorkspace(page); });

test('a mortgage chart shows its past and projection, and clicks jump to the evidence', async ({ page }) => {
  await page.goto('#/accounts/detail/fixed-mortgage');
  const chart = page.getByTestId('account-chart');
  await expect(chart.getByRole('img')).toHaveAttribute('aria-label', /Projected to 2056/);
  await chart.getByRole('img').focus();
  await page.keyboard.press('ArrowRight');
  await expect(chart.getByRole('status')).toContainText('Projected');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/schedule\?at=2027-01-01$/);
  await expect(page.locator('tr[data-date^="2027-01"]').first()).toBeInViewport();
  await page.goto('#/accounts/detail/fixed-mortgage');
  await chart.getByRole('img').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?from=2026-01-16&to=2026-12-31$/);
  await expect(page.getByText('Showing 2026-01-16 to 2026-12-31')).toBeVisible();
});

test('a card chart ends today and has a limit', async ({ page }) => {
  await page.goto('#/accounts/detail/credit-card');
  const chart = page.getByTestId('account-chart');
  await expect(chart.getByRole('img')).not.toHaveAttribute('aria-label', /Projected/);
  await expect(chart).toContainText('Limit');
});

test('the table lists every point', async ({ page }) => {
  await page.goto('#/accounts/detail/certificate-of-deposit');
  const chart = page.getByTestId('account-chart');
  await chart.getByRole('button', { name: 'Show as table' }).click();
  await expect(chart.getByRole('table').getByRole('row').nth(1)).toContainText('Posted');
  await expect(chart.getByRole('table')).toContainText('Projected');
});

test('at 375 px the chart fits', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('#/accounts/detail/fixed-mortgage');
  await expect(page.getByTestId('account-chart')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
```

  - **`resetWorkspace` and the route form:** use whatever helper and route form `e2e/tour.spec.ts` uses.
  - **Hidden points:** if the 2026-01-15 opening point would be skipped by `ArrowRight`, keep the assertions as they are. The keyboard starts at the business-date index, and its period starts on 2026-01-16.

  Run `bun run build:engine && bunx playwright test -c playwright.local.config.ts --project chromium e2e/account-chart.spec.ts`. Expected: FAIL, because there is no chart on the page.

- [ ] **Step 2: Parse the route query.** In `src/main.tsx` `currentRoute()`:
  - read `from`, `to` and `at` from the hash query, as it reads `with`;
  - return `period: from && to && !section ? { from, to } : undefined` and `at: section === 'schedule' ? at ?? undefined : undefined`;
  - add both to `Route` and pass them to `ConfiguredAccountDetail`.

- [ ] **Step 3: Show the chart and honour the jumps.** In `configured-accounts.tsx`:
  - **Load the chart.** In `ConfiguredAccountDetail`, add `const [chart, setChart] = useState<AccountChart | 'none'>()`. Load it with `api.getChart(id)` whenever the record's revision changes. A `404` with code `no_chart` sets `'none'`. Any other error shows `<p className="chart-error">The chart could not be loaded. <button onClick={reload}>Retry</button></p>`.
  - **Render it.** On the History section (no `section`), directly below `PositionSummary`, render `<AccountChart id={id} chart={chart} currency={snapshot.currency} hasSchedule={hasSchedule(snapshot)} />`, or a `<div className="chart-skeleton" />` of the same height while it loads.
  - **Period filter.** In `visiblePostings`, also keep only rows with `period.from <= row.valueDate <= period.to` when `period` is set. Above the ledger, render `<p className="ledger-period">Showing {period.from} to {period.to} · <a href={configuredAccountPath(id)}>Show all</a></p>`.
  - **Schedule rows.** In `ScheduleTable`, give each row `data-date={slot.date}`. Pass `startAt={at ? slot => slot.date >= at : undefined}`. After the first render, scroll `tr[data-date]` of the first matching row into view with `{ block: 'center' }`.

  In `PagedRows`, start on the page holding the first row where `startAt(row)` is true. That is the page index `Math.floor(index / pageSize)`.

- [ ] **Step 4: Run the tests.** Run the Step 1 command. Expected: PASS. Then run the full Chromium suite with the local config. Expected: PASS. Earlier specs that count elements on the History page may need an exact locator: fix the locator, never the assertion's meaning.

- [ ] **Step 5: Measure WASM timing.** In a Chromium run, use `performance.now()` around `api.getChart('fixed-mortgage')`, in a throwaway test or the console of `bun run dev`. Take the mean of five calls after the first.
  - If it is over 300 ms, cache responses in `Service`. Add a `Mutex<HashMap<(String, i64), Value>>` keyed by account id and revision, cleared for that account on every apply and delete. Add a test that a second call after an apply returns the new figures.
  - Record the measured time in the report either way.

- [ ] **Step 6: Commit.** Message: "Show the chart on every account and jump from it to the ledger period or the schedule".

---

### Task 7: Every browser, accessibility and the spec record

**Files:**
- Modify: `e2e/account-chart.spec.ts`
- Modify: `docs/superpowers/specs/2026-12-15-account-charts-design.md` (section 4 corrections from Task 4, the measured time from Task 6, and the status)
- Modify: chart components and styles, only to fix what fails

- [ ] **Step 1: Add the remaining checks.** Append:

```ts
test('reduced motion leaves no transitions on the chart', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('#/accounts/detail/fixed-mortgage');
  const moving = await page.getByTestId('account-chart').evaluate(root =>
    [...root.querySelectorAll('*')].some(el => getComputedStyle(el).transitionDuration.split(',').some(d => parseFloat(d) > 0)));
  expect(moving).toBe(false);
});

test('a type without a chart shows none', async ({ page }) => {
  await page.goto('#/accounts/detail/fixed-mortgage');
  await expect(page.getByTestId('account-chart')).toBeVisible();
  await page.route('**/accounts/fixed-mortgage/chart', route =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'no_chart', detail: 'none' }) }));
  await page.reload();
  await expect(page.getByTestId('account-chart')).toHaveCount(0);
});
```

  If API calls go to the worker and not over the network, `page.route` won't see them. In that case drop the second test and rely on the conformance case from Task 3 Step 6.

- [ ] **Step 2: Run it in every engine.** Run `bunx playwright test -c playwright.local.config.ts e2e/account-chart.spec.ts`, which covers Chromium, Firefox and WebKit. Expected: PASS. Fix any engine-specific failure in the component, such as pointer mapping or pattern fills, and report its cause.

- [ ] **Step 3: Update the spec.** Apply Task 4's corrections to the section 4 table. Replace "The measured time is recorded here when known" with the measured native and WASM times, and say whether caching was added. Set the status line to "Implemented 2026-12-16 on <branch>; see the plan."

- [ ] **Step 4: Run the full checks.** Run each of these:
  - `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`
  - `bun test src`
  - `bun run build`
  - `bun run lint:api`
  - `bunx playwright test -c playwright.local.config.ts --project chromium`

  Expected: all pass.

- [ ] **Step 5: Commit.** Message: "Check account charts in every engine and record what was measured".

---

### Task 8: Review, record and ship (controller)

**Files:**
- Modify: `PLAN.md`, `INFORMATION-ARCHITECTURE.md`

- [ ] **Step 1: Run the whole-branch reviews.**
  - Run a Claude final review on the most capable model. Give it `review-package <base> HEAD` and the ledger's Minor list.
  - In parallel, run Codex from its own worktree copy (`git worktree add ../charts-codex HEAD`), so that its sandbox cannot touch this folder's `test-results/`. Do not start a local Playwright run here while it runs. `--base` cannot be combined with a prompt, so pass the base inside the prompt: `codex exec "Review the diff between origin/main and HEAD for correctness bugs in the chart configuration and validation, the point and cumulative calculation, the projection run on a copy, the chart endpoint, the SVG chart's scales and interaction, and the ledger and schedule jumps. Report file:line, severity and a failure scenario." > .superpowers/sdd/codex-review.md 2>&1`. macOS has no `timeout`, so run it in the background.
  - Verify every finding from either review against the code. Fix the real ones in one fix subagent and re-run the covering tests. Log the rest with reasons.
  - Run a second Codex pass on the fix commits only: `codex exec review --base <commit before the fixes>`. Stop after that pass. A third pass on the same work finds only small edge cases, so log what it would cover instead.

- [ ] **Step 2: Document.** In `PLAN.md`, add a **Shipped** note to the Accounts *Overview* bullet. Give the date and a spec link, say that every Account Type has a chart, and record the measured chart time. In `INFORMATION-ARCHITECTURE.md`, add the chart to the account overview and the `?from&to` and `?at` query parameters to the account routes.

- [ ] **Step 3: Push and verify on Pages.**
  - Rebase on `origin/main` and re-run Task 7 Step 4's checks. Fast-forward `main` and push.
  - Watch the Pages run and the Firefox and WebKit run with `gh run watch`.
  - On the deployed site, in the browser pane, open the Fixed Mortgage, the Revolving card and the Certificate of Deposit. On each one, check the chart shape and the tooltip, then click a posted point and a projected point.
  - Record what was and wasn't checked in PLAN.md, commit, and push.

```bash
git add PLAN.md INFORMATION-ARCHITECTURE.md
git commit -m "Record account overview charts as shipped"
```
