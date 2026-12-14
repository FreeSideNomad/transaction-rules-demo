# Catalog and polish: design

Date: 2026-12-14. Release: *Catalog and polish* in `PLAN.md`.

Brainstormed autonomously under the user's standing approval. Each decision below names the alternatives that were rejected.

## Goal

Ship the 17 remaining catalog products from `PRODUCTS.md` at v0.3.1. The excluded products are #2 Tiered savings and #5 Fixed mortgage, which are already shipped, and #14 Revolving credit card, which the `credit-card` session is building. Each product is an Account Type revision with:

- a presentation document;
- an opening recipe;
- a seeded account;
- a native engine assertion.

Then close the polish items: browser compatibility, keyboard use, narrow layouts, offline use after load, workspace export and import, and workspace reset.

## Acceptance

1. All 17 products appear on the Accounts page as seeded accounts. Each opens through the shared account screen and shows its catalog outcome. A returning browser picks them up without losing its data.
2. Each product has a native test. The test loads the bundled JSON configuration and reproduces the exact assertions of its `PRODUCTS.md` doc-test.
3. The Workspace page resets the workspace to the bundled seed after confirmation. It exports the workspace as one JSON file through `GET /api/v1/workspace/export` and imports one through `POST /api/v1/workspace/import`, which replaces the workspace atomically. An invalid file returns `422` and leaves the workspace as it was.
4. The Playwright suite passes in Chromium, WebKit and Firefox in CI. It includes:
   - a keyboard-only flow;
   - a 375 px layout check;
   - an offline-after-load check.

## Product groups (one shipped slice each)

| Slice | Products | Mode | Showcase in the seeded scenario |
|---|---|---|---|
| Deposits | #1 Everyday checking, #3 Certificate of deposit, #4 Goal Saver | Live | Fee waiver (`Suppress`) and capped standing order (`Add`). Early-withdrawal penalty and rollover through a dated date change. Conditional bonus with a per-account loyalty input. |
| Mortgages | #6 Tracker, #7 Interest-only then amortising, #8 Balloon | Forecast | Margin reset that re-solves forward. IO phase, then a solve from the amortisation start. Fixed balloon with solved regular payments. |
| Consumer loans | #9 Personal loan, #10 Finance lease, #11 Deferred-interest financing, #12 Student loan | Forecast | Origination fee and payment holiday. Residual buyout as a fixed instalment. Promotional payoff branch. Grace-end capitalisation. |
| Revolving credit | #13 Overdraft, #15 Revolving credit facility, #16 Invoice factoring | Live | Rejected limit breach. Negotiated rate with an undrawn commitment fee. Advance and reserve movement on a US and IL joint calendar (IL has a Friday–Saturday weekend). |
| Treasury | #17 Escrow, #18 Treasury bond, #19 Brokerage margin, #20 Treasury sweep | Live | Joint-calendar disbursement. Coupon accrual and redemption. Back-dated custody fee adjustment. Sweep between operating and reserve. |

Each slice ships to `main` on its own.

## Decisions

### D1. Fixtures are generated from the catalog's builder code and checked against it

For each product, a native test module under `engine/src/tests/catalog/` holds `fn catalog() -> (AccountType, Vec<Calendar>)`. Its body is the builder code from `PRODUCTS.md`, copied verbatim. A test serializes the result and compares it with the bundled `engine/fixtures/<product>.json`. The comparison ignores `replay_minimums`, which belongs only to the demo. When `UPDATE_CATALOG=1` is set, the test writes the fixture instead.

A second test per product builds the runtime from the bundled JSON fixture. It goes through the adapter's own `ProductConfiguration` path, the same path the worker uses. It then runs the doc-test scenario and asserts its exact figures. That second test is the product's engine assertion.

- *Rejected: hand-writing the JSON.* It is error-prone, and only an exercised path would catch a mistake.
- *Rejected: generating the JSON at build time.* Product Studio treats fixtures as data, and the WASM bundle should not carry builder code.

### D2. Calendars are embedded in the configuration

The catalog's calendars go in the configuration's `calendars` array, as `calendar-mortgage.json` already does:

- holiday names and dates are taken from the doc-test;
- a weekend mask is used where the catalog sets one (IL, `FRIDAY_SATURDAY`);
- `is_default` marks a runtime default calendar, including joint defaults (#20).

Calendars that the catalog passes through `OpenParams::with_calendar(s)` are bound by the opening recipe's `calendars.default`. The descriptions say they are fixture holidays.

### D3. Seeded scenarios use only actions the shared API already has, plus one new one

The existing actions are `post`, `advance`, `forecast`, `solve` (with `fixed`), `property` and `override`. Seed scenarios follow the catalog's dates and amounts, so a seeded account shows the catalog outcome.

One action is added: **`date`**. It is the engine's `AccountChange::Date`, a dated change to an account date. It is modeled exactly on `property`:

- `AccountAction::Date { name, from, value }`;
- presentation `ActionKind::Date`, validated to name a date type;
- an input form like the one for `property`.

CD rollover (#3), student grace extension (#12) and bond maturity rollover (#18) need it.

- *Rejected: leaving rollover out.* The catalog lists rollover as the showcase for #3 and #18.

### D4. Goal Saver's per-account extension is registered by the adapter

`build_runtime` always registers a `customer` per-account namespace with the field `loyalty_boost`, a decimal. Its value is part of the account:

- `OpenInputs.extensions` accepts it;
- `StoredAccount.extensions` persists it;
- every restore re-inserts it, because `save_state` does not serialize extensions.

The opening recipe binds it through a new `opening.extensions` map, for example `{ "customer.loyalty_boost": <Source> }`. Validation rejects a key that the adapter does not register (`unknown_extension`).

#17's `joint_cal` calendar namespace appears only in a doc-test `evaluate` call, not in the product's rules. The native test registers it locally, and the product needs nothing extra.

- *Rejected: replacing `customer.loyalty_boost` with an account property.* The result would not be the catalog product.
- *Rejected: leaving #4 out.* PLAN.md names the Goal Saver loyalty extension explicitly.

### D5. Opening a product through the UI may give a simpler account than its seed

The recipe's `solve` step has no fixed instalments. #8's balloon, #10's residual and #11's waived-path instalments come from seed `solve` actions with `fixed`. An account opened from the form solves level payments, and the user can then fix instalments in the schedule (`schedule.fixable`). This is recorded in each affected presentation's description.

- *Rejected: adding fixed instalments to recipe steps.* The fixed date is the adjusted maturity, so the recipe would need date arithmetic with calendar adjustment.

### D6. Returning browsers receive new seeds without losing data

`ensure_seeded` on a workspace that is already seeded now seeds every bundle that is missing. A bundle is missing when both its product revision and its seed account id are absent. A bundle whose product revision exists is never touched. A partial bundle, with the revision but no account, is left alone. This also helps the credit-card release.

- *Rejected: a seed version that forces a reset.* It would destroy user data.
- *Rejected: only offering a manual reset.* Returning visitors would never see the catalog.

### D7. Workspace page with reset, export and import

There is a new sidebar entry, **Workspace** (`#/workspace`), under *Account workspace*. It offers:

- **Reset to demo data**: a confirmation dialog, then `POST /workspace/reset`, which already exists. It clears the database and reseeds. The UI then reloads the account list.
- **Export**: `GET /api/v1/workspace/export` returns a JSON document, which the browser downloads as `transaction-rules-workspace-YYYY-MM-DD.json`.
- **Import**: a file input, a confirmation, then `POST /api/v1/workspace/import` with the document. The response is `204`, or `422` with diagnostics. On success the app reloads its data.

The export document is `{ "format": "transaction-rules-demo.workspace", "version": 1, "schema": <latest migration number>, "exported_at": ..., "tables": { <table>: [rows as JSON objects] } }`. It covers `account_types`, `calendar_revisions`, `accounts`, `postings`, `operations` and `workspace`. It leaves out `previews`, which are transient. Two repository methods handle it: `Store::export_workspace()` and `Store::import_workspace(dump)`. The import runs in one transaction and replaces every table in the export set. The repository contract suite gets a round-trip test. The service rejects a document with:

- the wrong `format`;
- an unknown version;
- a `schema` that differs from the current one;
- tables that fail to load. The transaction then rolls back.

After an import, the service re-checks that each stored configuration still describes, and rolls back if one does not.

The API is added to `api/openapi.yaml`, and the generated files are regenerated.

- *Rejected: a domain-level document of account types, accounts and postings.* Every repository table would need its own serializer, and the table dump is just as portable to PostgreSQL. The schema uses only SQL that SQLite and PostgreSQL share.
- *Rejected: copying the OPFS file directly.* It would be tied to SQLite and would bypass the REST boundary.

### D8. Browser compatibility and polish checks run in Playwright

- `playwright.config.ts` adds a `firefox` project. CI installs `chromium webkit firefox` and runs all three projects. Firefox and WebKit need OPFS sync access handles, which their current versions provide. If a browser cannot run in CI for infrastructure reasons, the release records it and runs that browser locally instead.
- **Keyboard**: a new spec uses only the keyboard. From the Accounts page it uses the skip link, tabs to a seeded account and presses Enter, opens the Deposit action, fills the form, submits it, and checks the ledger row. Any control it cannot reach gets fixed.
- **Narrow layout**: a new spec runs at a 375×812 viewport. It visits the Accounts page, an account detail page, the opening form, Product Studio's type list and the Workspace page. On each it asserts `document.documentElement.scrollWidth <= innerWidth` and that the primary action is visible after scrolling. The sidebar collapses into a top bar on narrow screens if it does not already. CSS gets fixed where the checks fail.
- **Offline after load**: a spec loads the app and waits for the workspace to be ready. It then calls `context.setOffline(true)`, navigates the hash routes, opens an account, posts a deposit and opens Product Studio, and asserts no failed requests. The app has no service worker, so a reload while offline is out of scope. The README and PLAN.md say so.
- The Accounts search also matches the product label, so the 20 accounts can be filtered by product.

## Delivery order

1. **Workspace**: the seed top-up (D6), plus the Workspace page with Reset (D7, reset only). This slice goes first so that returning browsers, including the live-site check, receive each later group.
2. Deposits, together with the `date` action (D3) and the extension (D4).
3. Mortgages.
4. Consumer loans.
5. Revolving credit.
6. Treasury.
7. Export and import (D7).
8. Browser compatibility, keyboard, narrow layout and offline (D8), then PLAN.md is marked shipped.

## Out of scope (recorded)

- Performance tuning against the 30-year forecast and the largest ledger. It is a milestone-5 item, but not part of this release's acceptance.
- Reloading while offline: the service worker was retired with the SQLite release.
- Product upgrades of existing accounts.
- Editing extension inputs after opening. The loyalty boost is set at opening.

## Testing

- Native, per product: a fixture-equality test (D1) and the doc-test scenario against the fixture.
- Native: every bundle seeds through the service, and its seeded account's summary position equals the expected figure. The table of expected figures lives in `engine/src/tests/catalog/mod.rs`.
- Native: tests for the `date` action and the extension round trip through save and restore. A service test covers the seed top-up (D6). Router and conformance tests cover export and import. The repository contract gets a round-trip test.
- Playwright, per group: open each seeded account from the Accounts page and check the overview's summary figure. Then the reset, export and import, keyboard, narrow and offline specs. All three browsers run in CI.
- Live: after each slice ships, open that group's accounts on https://freesidenomad.github.io/transaction-rules-demo/. Then close the tab.

## Coordination

The `credit-card` session also edits:

- `engine/src/seed.rs` (`BUNDLES`);
- `src/demo-catalog.ts`;
- `engine/fixtures/*`;
- possibly the presentation model.

Catalog slices only append to `BUNDLES` and `demoAccountIds`, and add new fixture files. Rebase on `origin/main` before every push and keep both sides' entries.
