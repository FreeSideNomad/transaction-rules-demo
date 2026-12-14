# Account Type configuration design

Date: 2026-12-14
Status: approved for planning (decisions made autonomously, as requested; alternatives recorded below)
Release: *Account Type presentation* in [PLAN.md](../../../PLAN.md)
Builds on: [SQLite REST backend design](2026-12-14-sqlite-rest-backend-design.md) (Tasks 1–9 of its plan landed)

## Goal

Each Account Type revision carries a demo-owned **presentation document**. It says how to open an account (the **opening recipe**) and how the shared screens label and lay out that account. The opening form, the opening transaction, and follow-up steps such as the mortgage solve come from data instead of from hand-written UI and seed actions. The `transaction-rules` engine never reads the document.

"Presentation document" is the name PLAN.md uses; this spec uses it for the whole configuration, including the recipe.

## What exists today

- `OpenConfiguredAccount` (`src/components/configured-accounts.tsx`) renders one raw input per descriptor property and date, a mode picker, and an optional opening transaction picked by hand from the external transaction types. It sends `AccountOpening` (`{mode, opened_on, currency, properties, dates, opening_posting?}`) to `POST account-opening-previews`.
- The engine's `OpenInputs` accepts at most one `opening_posting`, posted on `opened_on`, and rejects it in forecast mode ("Use planned transactions when running a forecast.").
- `engine/fixtures/mortgage.json` models the loan advance as the property `advance`. A scheduled transaction `advance` (schedule `advance`, start and end `account.start_date`, timing `StartOfDay`) posts `account.advance` to `principal` on the opening date. So the mortgage needs no external opening posting: binding Loan Amount to the `advance` property is the opening transaction. `payment` is `0` and the instalment rule solves `redemption` so that `principal` reaches zero on `end_date`.
- `engine/fixtures/mortgage.seed.json` opens with `advance 500000`, `payment 0`, `end_date 2055-01-15` (30 years after `2025-01-15`) and then runs a hand-written `solve` action. `tiered-savings.seed.json` opens live with `margin 0` and an opening `deposit` of `10000`, then runs `advance` to `2027-01-04` as a demo scenario step.
- The descriptor (`describe` in `engine/src/accounts.rs`) reports `name`, `positions`, `properties`, `dates`, `modes` (`forecast` only when the type has an instalment rule, otherwise `live` and `forecast`), external `transactionTypes`, and `capabilities {backValuationDays, instalments}`.
- A configuration may register calendars, which the descriptor lists as `calendars`. The opening form offers them as optional checkboxes and sends the ticked ones as `AccountOpening.calendars`. `calendar-mortgage.seed.json` opens with `branch_fixture`.
- Labels everywhere come from `displayModelName`, which splits camelCase and underscores.

## Decisions

| Topic | Decision | Rejected alternatives and why |
|---|---|---|
| Where the document lives | A nullable `presentation` JSON column on `account_types`, written in the same insert as the revision. A label change publishes a new revision. | A separate `account_type_presentations` table that can be replaced without a new revision: PLAN.md requires the document to be versioned and published with the revision, and existing accounts must keep showing what they opened with. |
| Who applies the recipe | The Rust service expands the recipe into engine `OpenInputs` plus follow-up actions. | Expanding in React: the seeds, the conformance tests and a future server client would each need a copy, and the server could not validate the result. |
| Derivation language | A closed set of tagged value sources (`field`, `fixed`, `opened_on`, `date_offset`, `percent`). New kinds raise `presentation_version`. | The engine's expression language: its evaluator is bound to an open account's namespace and is not exposed for standalone use in 0.3.1. A general expression language is more than two products need (YAGNI). |
| Opening transactions | One optional `opening_transaction`, mapped to the engine's `opening_posting`, applied in live mode only. | A list of postings run as `post` actions after opening: it would change posting order and adjustments relative to today's `opening_posting`, and the demo totals (for example the 20,034.00 savings balance) are asserted against today's order. Multi-posting openings wait for a product that needs them. |
| Mortgage advance | Bound through the `advance` property. The engine's scheduled `advance` transaction posts it. | A recipe-level posting: the engine forbids external postings in forecast mode, and the fixture already models the advance as a scheduled transaction. |
| Follow-up steps | `steps`, a list of `solve` or `advance` actions with value sources, run on the candidate state inside the opening preview. | A second user-visible preview after opening: the user would see an unsolved mortgage first and could open an account without its schedule. |
| Fallback | The server resolves the stored document against the descriptor and returns a complete `display` document. React renders only from `display`. | Merging in React: every client would reimplement the fallback, and the conformance tests could not check it. |
| Mode-specific fields | A field shows in a mode when a binding that is active in that mode references it. Property and date bindings are active in every mode, `opening_transaction` and `advance` steps in live mode, `solve` steps in forecast mode. | A per-field `modes` list: it duplicates information the bindings already carry and can contradict them. |
| Raw opening inputs | `POST account-opening-previews` still accepts `inputs: AccountOpening`. | Removing it: the backend tests, the regression suite and API users rely on it, and it is the escape hatch for engine-level experiments. |
| Upgrading existing workspaces | Backfill the bundled revisions' document when it is `NULL`. | Bumping the seed marker to force a reset: it would delete accounts the user opened. Leaving them `NULL`: the demos would show engine names until a manual reset. |
| Stored vs computed `display` | Computed on each read from the stored document and descriptor. | Storing it: it would freeze fallback rules and double the stored JSON. |

## The presentation document

JSON, `presentation_version: 1`. Every section is optional. Unknown keys are rejected so typos surface as diagnostics. Engine names are the keys used by the `AccountType` (for example `interestAccrued`, `end_date`).

### Example: fixed mortgage

```json
{
  "presentation_version": 1,
  "account_type": { "label": "Fixed-rate mortgage", "description": "Repayment mortgage with a level monthly instalment." },
  "positions": {
    "principal": { "label": "Outstanding principal", "unit": "currency" },
    "accrued": { "label": "Accrued interest", "unit": "currency" },
    "interest_capitalized": { "label": "Interest charged", "unit": "currency" }
  },
  "properties": {
    "advance": { "label": "Loan amount", "unit": "currency" },
    "payment": { "label": "Regular payment", "unit": "currency" }
  },
  "dates": { "end_date": { "label": "Maturity date" } },
  "transaction_types": {
    "advance": { "label": "Loan advance" },
    "redemption": { "label": "Repayment" },
    "interestAccrued": { "label": "Interest accrued", "accrual": true },
    "interestCapitalized": { "label": "Interest charged" }
  },
  "opening": {
    "modes": ["forecast"],
    "currency": { "default": "USD" },
    "fields": [
      { "id": "loan_amount", "label": "Loan amount", "type": "decimal", "unit": "currency", "required": true, "min": "1",
        "help": "Advanced to the borrower on the opening date." },
      { "id": "term_years", "label": "Term", "type": "integer", "unit": "years", "default": "30", "min": "1", "max": "40" }
    ],
    "layout": [{ "title": "Loan", "fields": ["loan_amount", "term_years"] }],
    "properties": {
      "advance": { "source": "field", "field": "loan_amount" },
      "payment": { "source": "fixed", "value": "0" }
    },
    "dates": {
      "end_date": { "source": "date_offset", "from": { "source": "opened_on" }, "years": { "source": "field", "field": "term_years" } }
    },
    "steps": [{ "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true }]
  },
  "overview": {
    "featured_positions": ["principal", "interest_capitalized"],
    "summary_position": "principal",
    "chart": { "series": [{ "position": "principal", "label": "Principal" }] }
  },
  "actions": [
    { "id": "forecast", "kind": "forecast", "label": "Run forecast" },
    { "id": "solve", "kind": "solve", "label": "Re-solve instalments" },
    { "id": "override", "kind": "override", "label": "Account override", "placement": "terms" }
  ],
  "schedule": { "columns": ["due_date", "status", "amount"], "fixable": true }
}
```

### Example: tiered savings (opening and actions only)

```json
{
  "presentation_version": 1,
  "account_type": { "label": "Tiered savings" },
  "positions": { "balance": { "label": "Balance", "unit": "currency" }, "accrued": { "label": "Interest earned", "unit": "currency" } },
  "properties": { "margin": { "label": "Bonus margin", "unit": "rate" } },
  "transaction_types": {
    "deposit": { "label": "Deposit" }, "withdrawal": { "label": "Withdrawal" },
    "daily_interest": { "label": "Daily interest", "accrual": true }
  },
  "opening": {
    "modes": ["live", "forecast"],
    "fields": [
      { "id": "initial_deposit", "label": "Initial deposit", "type": "decimal", "unit": "currency", "required": true, "min": "0.01" },
      { "id": "margin_percent", "label": "Bonus margin", "type": "decimal", "unit": "percent", "default": "0",
        "help": "Added to the tiered rate, in percent per year." }
    ],
    "properties": { "margin": { "source": "percent", "of": { "source": "field", "field": "margin_percent" } } },
    "opening_transaction": { "transaction_type": "deposit", "amount": { "source": "field", "field": "initial_deposit" } }
  },
  "overview": { "featured_positions": ["balance", "accrued"], "summary_position": "balance" },
  "actions": [
    { "id": "deposit", "kind": "post", "label": "Deposit", "transaction_type": "deposit" },
    { "id": "withdraw", "kind": "post", "label": "Withdraw", "transaction_type": "withdrawal" },
    { "id": "day_end", "kind": "advance", "label": "Run day ends", "inputs": { "to": { "label": "Run through" } } },
    { "id": "margin", "kind": "property", "label": "Change margin", "property": "margin", "placement": "terms",
      "inputs": { "value": { "label": "New margin", "type": "decimal", "unit": "percent", "convert": "percent" } } },
    { "id": "override", "kind": "override", "label": "Account override", "placement": "terms" }
  ],
  "ledger": {
    "columns": ["value_date", "action_date", "transaction_type", "origin", "amount", "running:balance"],
    "default_filters": { "origins": ["external", "engine", "adjustment"], "show_accruals": false }
  }
}
```

In live mode the savings form shows both fields; in forecast mode it shows only `margin_percent`, because the opening transaction is inactive there.

### Labels

`account_type`, `positions`, `properties`, `dates` and `transaction_types` map engine names to `{label, description?, unit?}`. Transaction types add `accrual: boolean` (default `false`), which marks low-level postings the ledger hides by default.

Units: `currency` (formatted with the account currency), `rate` (a fraction shown as a percentage: `0.015` → `1.5%`), `percent` (a value already in percent), `number`, `years`, `months`, `days`.

### Opening recipe (`opening`)

- `modes`: the modes offered, a non-empty subset of the descriptor's `modes`, first is the default. One mode hides the picker. Default: the descriptor's modes.
- `currency`: `{default?, fixed?}`. A `fixed` currency hides the picker. Default: `{default: "USD"}`.
- `fields`: the user inputs, `{id, label, type, unit?, required?, default?, fixed?, min?, max?, help?, options?}`.
  - `type` is `decimal`, `integer`, `date` or `choice`. `choice` takes `options: [{value, label}]`.
  - `fixed` shows the value read-only and sends it. `default` pre-fills an editable value.
  - Field ids are recipe-local and must not start with `property:`, `date:` or `opening:` (reserved for the fallback).
  - The account name and opening date are always asked and are not configured, apart from the opening date's `opened_on_default` (`"today"` or a literal date) on `opening`.
- `layout`: `[{title?, fields: [id]}]`, in order. Visible fields missing from the layout follow in a final untitled group.
- `properties`, `dates`: engine name → value source. Unbound engine properties and dates get fallback fields (below).
- `opening_transaction`: `{transaction_type, amount}`. `transaction_type` is an engine name or a `field` source pointing at a `choice` field. `amount` is a value source. Active in live mode only. An empty choice skips it, and so does an empty amount when no type is chosen; a chosen type with an empty amount is `required`.
- `calendars`: `{default: [name]}`, the account calendars an opening gets when its form does not choose. Every name is one of the descriptor's `calendars`, listed once. Default: none. The document cannot narrow what is offered: `display.opening.calendars` is `{available: [{name, label}], default: [name]}`, where `available` lists every registered calendar (empty for a type without calendars) with `display_name` as the label.
- `steps`: an ordered list of `{kind: "solve", from, adjust_final}` (forecast mode, needs `capabilities.instalments`) and `{kind: "advance", to}` (live mode). `from` and `to` are date sources. `fixed` instalments are not part of an opening step.

Value sources (tagged by `source`):

| Source | Shape | Result |
|---|---|---|
| `field` | `{field}` | The field's submitted value; for `fixed` fields, the fixed value |
| `fixed` | `{value}` | A literal decimal or ISO date |
| `opened_on` | `{}` | The opening date |
| `date_offset` | `{from, years?, months?, days?}` | `from` plus the offsets, using `jiff` calendar arithmetic (end-of-month clamped, the same as the engine's `add_months`). Each offset is an integer-valued source. |
| `percent` | `{of}` | `of / 100`, exact `rust_decimal` division |

A decimal source bound to a date (or the reverse) is a validation error. A source that resolves to an empty optional field leaves the property or date unset, and the engine decides whether that is allowed.

### Overview, actions, ledger, schedule

- `overview`: `featured_positions` (order shown on the account overview), `summary_position` (shown in the account list), `chart.series` (`[{position, label?}]`). Default: all positions in engine order, the first position as summary, no chart. This release validates and returns `chart`; it is rendered when the overview chart lands (no chart exists in the configured UI today).
- `actions`: ordered `[{id, kind, label, placement?, transaction_type?, property?, inputs?}]`.
  - `kind`: `post`, `advance`, `forecast`, `solve`, `property`, `override`.
  - `placement`: `header` (default) or `terms`.
  - `transaction_type` (post) fixes the type and hides the picker; without it the picker lists the external types. `property` (property) does the same for properties.
  - `inputs` relabels the action's own inputs (`amount`, `value_date`, `to`, `from`, `value`): `{label?, help?, default?, type?, unit?, convert?}`. `default` is a literal or `business_date`, `opened_on`, `as_of`. `convert: "percent"` divides by 100 before sending.
  - Default when `actions` is absent: today's set, in today's order: live gets `post` (picker) and `advance` in the header and `override` and `property` in Terms; forecast gets `forecast`, `solve` when `capabilities.instalments`, and `override` in Terms.
- `ledger`: `columns` from `value_date`, `action_date`, `transaction_type`, `origin`, `amount`, `running:<position>`; `default_filters {origins: [external, engine, adjustment], show_accruals}`. Default: today's columns, all origins, `show_accruals: true` (nothing is marked as an accrual without a document). Running columns set the trace menu's default selection.
- `schedule`: `columns` from `due_date`, `status`, `amount`; `fixable` (default `true` when `capabilities.instalments`) shows the fix and unfix controls. The preview column is always added when a preview is open.

### Fallback (`display`)

The service resolves the stored document (or `{}`) against the descriptor into a `display` document with every gap filled. It mirrors the authored shape, except that the label maps become lists in engine order (`[{name, label, description?, unit?}]`, plus `accrual` for transaction types) so React can render them in order:

- Every position, property, date and external transaction type gets a label, from the document or from `display_name(engine_name)` (the Rust port of `displayModelName`).
- Each unbound property becomes a required `decimal` field `property:<name>` bound with a `field` source. Each unbound date becomes an optional `date` field `date:<name>`.
- Without an `opening_transaction`, live mode offers today's picker: an optional `choice` field `opening:transaction_type` listing the external types, and a `decimal` field `opening:amount`, bound through `opening_transaction`.
- `actions`, `overview`, `ledger` and `schedule` take the defaults above.
- `display.opening.calendars` offers every registered calendar and preselects none without a document.
- `display.opening.fields` carries a computed `modes` list per field, so React needs no binding logic.

An Account Type without a document therefore renders exactly as it does today.

## Validation at publish

`Service::publish_type` and `validate_type` describe the configuration through the engine first. An engine failure stays `422 engine_rejected`. Then the document is checked against the descriptor and the configuration:

| Check | Diagnostic `code` |
|---|---|
| `presentation_version` missing or not `1` | `unsupported_version` |
| Unknown key, wrong JSON type | `invalid_shape` |
| Label or binding for an unknown position, property, date or transaction type | `unknown_position`, `unknown_property`, `unknown_date`, `unknown_transaction_type` |
| Duplicate or reserved field id, layout referencing an unknown field, a field in two groups, a field no binding uses | `invalid_field` |
| Source references an unknown field, wrong value kind for the target, `field` source on a `choice` field outside `opening_transaction.transaction_type` | `invalid_source` |
| Opening mode not in the descriptor's modes | `mode_unavailable` |
| `opening_transaction` or a post action naming a type that is not external; a `choice` option that is not external | `transaction_not_external` |
| `opening_transaction` or `advance` step when `live` is not offered; `solve` step or action without `capabilities.instalments` or without `forecast` offered; an action whose kind no offered mode supports | `action_unavailable` |
| Duplicate action id; `placement` not `header` or `terms`; an unknown action input | `invalid_action` |
| Ledger column or running position unknown; schedule column unknown | `invalid_column` |
| `fixed`, `default`, `min`, `max` not valid for the field type, or `min > max` | `invalid_value` |
| An action input `default` that does not suit the input: `amount` and `value` take a decimal literal; `value_date`, `to` and `from` take `business_date`, `opened_on`, `as_of` or a date; at `/actions/<i>/inputs/<key>/default` | `invalid_value` |
| `unit: percent` without `convert: percent` on an action input, at `.../<key>/unit`; a `percent` field bound to a property by a plain `field` source, at `/opening/properties/<name>`. A property whose document unit is `percent` is held in percent and takes both | `percent_unconverted` |
| `currency.default` or `currency.fixed` not in the supported currency list (`engine/src/currencies.rs`) | `invalid_value` |
| A default calendar the configuration does not register, at `/opening/calendars/default/<i>` | `unknown_calendar` |
| A default calendar listed twice, at `/opening/calendars/default/<i>` | `invalid_value` |

All diagnostics are collected, not just the first. The response is:

```json
{ "code": "presentation_invalid", "detail": "The presentation document has 2 problems.",
  "diagnostics": [ { "path": "/opening/properties/advanse", "code": "unknown_property", "message": "advanse is not a property of mortgage." } ] }
```

`path` is a JSON Pointer into the submitted document.

## API changes

All under `api/v1/`; the OpenAPI spec and conformance tests are updated together.

- `Error` gains optional `diagnostics: Diagnostic[]`, where `Diagnostic {path, code, message}`.
- New schemas: `AccountTypePresentation` (the authored document, closed shapes as above) and `AccountTypeDisplay` (the resolved document; every optional section present).
- `POST account-type-validations` and `POST account-type-revisions` take `{configuration, presentation?}`. Validation returns `200 {descriptor, display}`. Publishing returns `201 PublishedAccountType`. Invalid documents return `422 presentation_invalid`.
- `PublishedAccountType` gains `presentation: AccountTypePresentation | null` and `display: AccountTypeDisplay`. `GET account-type-revisions[/{rev}]` and `AccountDetailResource.product` therefore carry both.
- `POST account-opening-previews` takes exactly one of:
  - `{productRevision, inputs: AccountOpening}` (unchanged; no recipe, no steps), or
  - `{productRevision, form: OpeningForm}`, where `OpeningForm {mode?, opened_on, currency?, calendars?: [string], values: map<string>}`. An omitted `calendars` takes the document's default; an empty list takes none.
- A form that fails the recipe (missing required value, value outside `min`/`max`, not a number or date, mode or currency not offered, unknown field id) returns `422 opening_invalid` with diagnostics whose `path` is `/form/values/<id>` (or `/form/mode`, `/form/currency`, `/form/opened_on`, `/form/calendars`). An unknown calendar is `unknown_calendar` and a repeated one is `invalid_value`, both at `/form/calendars`.
- `PreviewResource` gains optional `opening: {inputs: AccountOpening, steps: AccountAction[]}`, the expansion the service ran. The review screen shows derived values from it (for example the maturity date).
- The seed format (internal, not part of the API) becomes `{id, label, product_revision, form: OpeningForm, actions}`.

## Service flow for a form opening

1. Load the revision. 404 if absent.
2. Resolve `display` and check the form against `display.opening`; collect diagnostics and return `422 opening_invalid` if any.
3. Expand: evaluate each property and date source, the opening transaction (live only), and the steps for the chosen mode. The chosen calendars become `calendars`, which is left out when there are none. The result is `AccountOpening` plus `AccountAction[]`.
4. Call the engine `open_account` with the inputs. Then, for each step, call `preview_account` on the candidate state from the previous call. An engine error at any point returns `422 engine_rejected` and stores nothing.
5. Store one opening preview with the final view, and return it with `opening`.
6. `POST accounts` commits it unchanged (`Commit::Opening`). The account's first revision already includes the solved schedule.

The service functions live in `engine/src/presentation/`: `model.rs` (serde types), `validate.rs`, `resolve.rs` (`display`), and `recipe.rs` (form check and expansion). Each is pure and tested without storage.

## Storage

`engine/migrations/0002_account_type_presentation.sql`:

```sql
ALTER TABLE account_types ADD COLUMN presentation TEXT;
```

Portable to PostgreSQL. `AccountTypeRecord` and `NewAccountType` gain `presentation: Option<Value>`. The repository contract suite checks the round-trip with and without a document. Existing rows read `NULL` and fall back.

Seeding writes `engine/fixtures/tiered-savings.presentation.json`, `mortgage.presentation.json` and `calendar-mortgage.presentation.json` (the mortgage document labelled "Calendar mortgage", with `branch_fixture` as the default calendar) with their revisions. Every seed opens through its form. The seed format change replaces each mortgage's hand-written `solve` with the recipe step. Savings keeps its `advance` to `2027-01-04` as a scenario action after opening. Existing OPFS workspaces were seeded before the column existed. On start, after migrations, the service backfills the document for the three bundled revisions (`tiered-savings-v2`, `fixed-mortgage-v1`, `calendar-mortgage-v1`) when their column is `NULL`, through `AccountTypes::backfill_presentation`, which writes only a `NULL` column. User-published revisions are never touched, and user accounts survive the upgrade. The existing demo accounts need no change: the recipe produces the same state as the old seed. The demo account and revision ids stay stable.

## React

- `PublishedAccountType.display` drives every label. `displayModelName` is deleted once nothing calls it.
- `OpenConfiguredAccount` renders `display.opening`: mode picker (if more than one mode), currency (unless fixed), opening date, the calendar checkboxes (when `calendars.available` is not empty, with `calendars.default` ticked), then the layout groups, with fields filtered by the chosen mode. It submits `form` and shows `preview.opening` derived values next to the opening preview.
- `ConfiguredAccountDetail` renders header actions and Terms actions from `display.actions`, the overview from `display.overview.featured_positions`, the ledger from `display.ledger`, and the instalment table from `display.schedule`. The action editor takes its labels, defaults, fixed type or property, and percent conversion from the action's `inputs`.
- The account list shows `display.overview.summary_position`.
- New focused modules: `src/components/opening-form.tsx`, `src/components/account-actions.tsx`, `src/lib/presentation.ts` (label and unit formatting). `configured-accounts.tsx` shrinks accordingly.

## Errors and edge cases

- A revision published before this release has `presentation = NULL` and renders through the fallback.
- A document that passes validation can still be rejected by the engine at opening, for example a solve that cannot converge. That is `422 engine_rejected` on the opening preview, as today.
- Form values are strings. Decimal parsing uses `rust_decimal`; integers must have no fractional part; dates must be ISO `YYYY-MM-DD`.
- `opened_on_default: "today"` uses the browser's date in React; the server never invents dates.

## Testing

- **Pure Rust units:** `validate` (one case per diagnostic code, plus collection of several), `resolve` (fallback equals today's UI inputs for a type with no document; labels from the document win), `recipe` (`date_offset` month-end clamping such as `2024-01-31 + 1 month = 2024-02-29`, `percent` exactness, mode filtering, skipped empty opening transaction, form diagnostics).
- **Service:** the form-opened mortgage equals the raw-input mortgage with the old `solve` action (instalments and positions identical). The form-opened savings equals the old seed's opening. A document with an unknown property is rejected with `422` and the revision is not stored.
- **Repository contract:** `presentation` round-trip, both `Some` and `None`.
- **Conformance:** new request and response shapes, `422 presentation_invalid` and `422 opening_invalid` cases, and both opening request variants.
- **Browser:** open a mortgage from Loan Amount and Term only and see the solved schedule and maturity date; open savings in live mode with an initial deposit and see the configured labels and ledger columns; publish the reserve test type with no document and open it with engine names; publish a document with an unknown position and see the field diagnostic.

## Scope

**In:** the document model, validation, fallback resolution, recipe expansion, the migration, the API changes, seed and fixture changes, the React rendering above, and the tests.

**Out:**
- Editing the document in Product Studio (that release edits it beside the `AccountType`).
- Rendering `overview.chart` (validated and returned only).
- Openings that post more than one transaction, and planned transactions for forecast openings.
- Localisation.
