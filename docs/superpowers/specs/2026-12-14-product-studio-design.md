# Product Studio design

Date: 2026-12-14
Status: approved for planning (decisions made autonomously, as requested; alternatives recorded below)
Release: *Product Studio* in [PLAN.md](../../../PLAN.md)
Builds on: [SQLite REST backend](2026-12-14-sqlite-rest-backend-design.md) and [Account Type configuration](2026-12-14-account-type-configuration-design.md)

## Goal

Product Studio edits Account Types, their rates, their calendars and their presentation documents as immutable revisions. It compares two revisions on the same inputs, and opens an account on a new revision while existing accounts keep the revision and calendars they opened with.

Release acceptance (PLAN.md):

1. Edit and publish Account Type, rate and calendar revisions.
2. Compare two versions with the same inputs.
3. Open an account on the new revision; the old account keeps its bindings.

## What exists today

- `account_types(revision TEXT PK, configuration, descriptor, presentation, created_seq)`. A revision is a random hex id or a seeded id such as `tiered-savings-v2`. Revisions are never updated, except the one-time `presentation` backfill. Nothing groups the revisions of one product, and nothing records which revision a new one was edited from.
- The configuration is the engine `AccountType` plus demo-owned `replay_minimums` and `calendars` (full `business_calendar::Calendar` bodies: `name`, `is_default`, optional `weekends`, `holidays[{description, value}]`). Rates are the engine's `rates: [{name, tiers: {date: [{from, to, rate}]}}]`, referenced from expressions as `accountType.<name>`.
- Accounts store `product_revision`. The engine state carries the calendar names the account chose at opening; the calendar bodies come from the product revision's configuration.
- `#/studio/account-types` is one JSON textarea prefilled with the bundled mortgage, with Validate and Publish, and a table of published revisions. `#/studio/calendars` is a static page with one hard-coded UK holiday.

## Decisions

| Topic | Decision | Rejected alternatives and why |
|---|---|---|
| Identity of a product | The **lineage** of a revision is its configuration `name`. Revisions in a lineage are numbered 1, 2, 3… in publish order. | A user-chosen product id: one more name to keep in step with the engine name, and two lineages with the same engine name would be indistinguishable in accounts and diffs. |
| Where an edit starts | Publishing takes an optional `base_revision`. When given it must be the latest revision of the submitted configuration's lineage: otherwise `409 revision_conflict`, and `422 lineage_mismatch` if the base belongs to another lineage. Without it the revision goes on top of its lineage (or starts a new one). | Requiring `base_revision`: it breaks API users and tests that publish fresh types. Allowing any older base: two tabs would silently fork a lineage. |
| Rates | A rate revision is an Account Type revision whose only change is in `rates`, published from a structured rate editor, with a `note` such as "Rates: interest". | Shared rate-table resources bound into Account Types: the engine has no shared rate concept, expressions name the type's own tables, and a binding layer would double the steps to change one rate. Account-level rate replacements already exist as overrides. |
| Calendars | Calendars become their own resource, `calendar_revisions`, lineage by calendar `name`, numbered like Account Types. An Account Type revision **binds** calendar revisions: publishing may pass `calendars: [revision ids]`, and the service copies those bodies into `configuration.calendars`. The binding is stored with the revision. | Keeping calendars only inside configurations: PLAN.md calls calendars shared and says editing one makes a new draft. Resolving bindings at read time instead of copying: a later calendar edit could reach an existing account through its revision, and the engine call path would change. |
| Rebinding | A new calendar revision changes no Account Type. The Studio offers "Use in a new Account Type revision", which opens the Account Type editor with the new binding. | Republishing every type that uses the calendar automatically: surprises the user and floods lineages. |
| Comparison | `POST /account-type-comparisons {left, right, form, through?}` opens both revisions in memory with the same opening form, advances live accounts to `through`, and returns both snapshots and a configuration diff. Nothing is stored. | Two opening previews from React: stores previews nobody applies, and the diff and alignment would live in React only. Comparing two existing accounts: they rarely share inputs. |
| Diff | A JSON diff in Rust: objects by key, arrays by index, leaves compared by value, reported as `{path, left, right}` with JSON Pointer paths. Covers configuration, presentation and calendar bindings. | A text diff of pretty-printed JSON: noisy on reordering and hard to label. Named-element matching for arrays: more code than two-product demos need (YAGNI). |
| Editors | Account Type: two JSON editors (configuration, presentation) with diagnostics, prefilled from the base revision. Rates: a structured grid. Calendars: a month control that toggles holidays plus a holiday list. | Structured editors for every Account Type section: weeks of UI beyond this release's acceptance; JSON stays the escape hatch, as PLAN.md requires. |
| Upgrading workspaces | Migration `0003` adds `lineage`, `number`, `base_revision`, `note`, `calendar_bindings` to `account_types` and creates `calendar_revisions`. At startup the service backfills: lineage and number from configuration name and publish order, and one calendar revision per distinct embedded calendar body, bound to the revisions that embed it. | A reset: deletes the user's accounts. SQL-only backfill: `json_extract` is SQLite-only, and the schema stays in the SQL that SQLite and PostgreSQL share. |

## Model

### Account Type revision (additions)

| Field | Meaning |
|---|---|
| `lineage` | `configuration.name`. |
| `number` | 1-based position in the lineage, assigned at insert in the same transaction. |
| `base_revision` | The revision it was edited from, or `null`. |
| `note` | Free text up to 200 characters, or `null`. |
| `calendars` | `[{name, revision, number}]`: the calendar revisions bound into this revision, in configuration order. Empty when the configuration embeds no calendars. |

`PublishedAccountType` gains these fields. `account_types` keeps `revision` as the primary key; `(lineage, number)` is unique.

### Calendar revision

`calendar_revisions(revision TEXT PK, lineage TEXT, number INTEGER, base_revision TEXT NULL, body TEXT, created_seq INTEGER UNIQUE)`, `UNIQUE (lineage, number)`. `body` is the engine calendar JSON, checked by deserializing into `transaction_rules::Calendar` and rebuilding it. Ids are random hex, seeded ones included; the seed and the backfill create calendar revisions through the same embedded-body matching as publishing.

`account_types.calendar_bindings` is a JSON array of calendar revision ids (text). It is written once, at insert or by the backfill when it is `NULL`.

### Publishing with calendars

`POST /account-type-revisions` body: `{configuration, presentation?, base_revision?, note?, calendars?}`.

- `calendars` absent: the embedded `configuration.calendars` are kept. Each embedded body is matched to an existing calendar revision with the same lineage and an equal body, or inserted as a new calendar revision. The binding lists them. This keeps today's JSON-only publishing working and still records bindings.
- `calendars` present: every id must exist (`422 calendar_unknown` with a diagnostic at `/calendars/<i>`), names must be distinct (`422 calendar_duplicate`), and their bodies replace `configuration.calendars`, in the given order, before the engine validates the configuration.

All of this, and the account-type insert, happens in one repository transaction.

## REST additions (`api/openapi.yaml`)

| Method and path | Purpose |
|---|---|
| `POST /account-type-revisions` | As above. `409 revision_conflict` when `base_revision` is not the latest of its lineage. |
| `GET /account-type-revisions?lineage=<name>` | Optional filter; still in publish order. |
| `GET /calendar-revisions` | All calendar revisions in publish order, optional `?lineage=`. |
| `POST /calendar-revisions` | `{calendar, base_revision?}` → `201` with `Location`. `422 calendar_invalid` when the body does not build, `409 revision_conflict` like Account Types. |
| `GET /calendar-revisions/{revision}` | One calendar revision, `404` when unknown. |
| `POST /account-type-comparisons` | `{left, right, form, through?}` → `200 {left, right, changes}`; each side is `{product_revision, number, snapshot}` or `{product_revision, number, error}` when that side's opening is rejected (`code`, `detail`, `diagnostics`). `404` when either revision is unknown. |

`through` must be on or after `form.opened_on`; live sides then run `{kind: advance, to: through}`. Forecast sides are returned as the opening recipe leaves them (the mortgage is solved by its recipe). `changes` is the diff of `{configuration, presentation, calendars}` of the two revisions.

## Screens

Routes under `#/studio/`:

- `account-types`: one row per lineage with its label, latest revision number, revision count and accounts open on it. A "New Account Type" button opens an empty editor.
- `account-types/<revision>`: the revision's facts (lineage, number, base, note, bound calendars), the read-only configuration and presentation, and the lineage's history. Actions: **Edit as new revision**, **Edit rates**, **Compare with…**, **Open account**.
- `account-types/<revision>/edit`: configuration and presentation JSON editors, calendar binding selects (one per embedded calendar name, listing that calendar's revisions), a note, Validate and Publish. Diagnostics list their JSON Pointer path. A `409` says another revision was published first and offers to reload the latest.
- `account-types/<revision>/rates`: one card per rate table; each effective date is a group of tier rows (from, to, rate as a percentage). Add or remove an effective date or a tier. Publish sends the base configuration with only `rates` replaced and the note "Rates: <table names>".
- `calendars`: replaces the static page. A calendar list (lineage, latest number), a month control for the selected revision with holidays and weekends marked, click a day to toggle a holiday, a holiday list with descriptions, and Publish. After publishing, "Use in a new Account Type revision" lists the types bound to an older revision of that calendar.
- `compare?left=<rev>&right=<rev>`: the opening form of the left revision (the recipe fields; a `through` date for live types), Run, then two columns: the featured positions and their difference, for forecast types the first instalment and total interest, and the configuration diff below. Each side links to open an account on it.

Account detail shows "<Account Type label> · revision N" linking to the Studio revision, and Terms lists the bound calendar revisions.

## Error handling

- Engine rejections of a configuration or a comparison side stay `422 engine_rejected`; presentation problems stay `422 presentation_invalid` with diagnostics.
- Storage errors stay `500`. A failed publish writes nothing: the calendar inserts and the account-type insert share one transaction.
- The workspace lock (`423`) is unchanged.

## Testing

- Repository contract tests: lineage numbering, `(lineage, number)` uniqueness under concurrent inserts, calendar insert and lookup, binding round trip, the backfill on a workspace written before migration `0003`.
- Service tests: base-revision conflict and mismatch, calendar binding by id and by embedded body, comparison of two savings revisions with different rates (live, advanced) and two mortgage revisions (forecast), the diff.
- Conformance tests: every new route and status matches `api/openapi.yaml`.
- Playwright (`e2e/studio.spec.ts`), run in CI before Pages deploys: edit the savings interest rate and publish revision 2; compare revisions 1 and 2 and see a different accrued interest; open an account on revision 2; the seeded savings account still shows revision 1 after a reload. Add a calendar holiday, publish it, bind it in a new calendar-mortgage revision, and check the seeded calendar mortgage still lists the old calendar revision.

## Delivery slices

Each slice ships to `main` and is checked on GitHub Pages.

1. **Account Type and presentation editing**: lineage, numbering, base revision and note; the Studio list, revision and edit pages; revision shown on account detail.
2. **Rates**: the rate editor page publishing Account Type revisions.
3. **Persisted calendars**: calendar revisions, bindings, backfill, the calendar page and binding selects.
4. **Version comparison**: the comparison endpoint and page, the diff, and PLAN.md marked shipped.

## Out of scope

Structured editors for transaction types, schedules, formulas and triggers; weekend-mask editing (kept as stored); comparing nominal and adjusted occurrences across conventions; testing a rate at a date and balance; upgrading existing accounts to a new revision; deleting or renaming revisions.
