# Transaction Rules Demo

Build a browser-only financial application that lets someone work an account, inspect how the engine arrived at its numbers, and change the product rules that drive the result. Use React, TypeScript, shadcn/ui, and Tailwind for the interface. Use Zustand for UI state and Bun with Vite for development. Pin the Rust adapter to `transaction-rules = "=0.3.1"`.

The first polished release centers on tiered savings, a fixed-rate mortgage, and a revolving credit card. The full scope includes all 20 products from [PRODUCTS.md at v0.3.1](https://github.com/FreeSideNomad/transaction-rules/blob/v0.3.1/PRODUCTS.md). The catalog refers to 0.3.0 because that release introduced the features. The [0.3.1 changelog](https://github.com/FreeSideNomad/transaction-rules/blob/v0.3.1/CHANGELOG.md) records a documentation metadata change.

The [information architecture](INFORMATION-ARCHITECTURE.md) defines the self-directed product experience and approved visual direction. The walkthroughs below are optional scenario overlays.

## The two workspaces

### Accounts

Open on a seeded portfolio with account balances, next events, and entry points into the three featured scenarios. Each account has an overview, activity ledger, schedule or forecast, and effective terms. Keep the simulation date visible and let the viewer move it with account-appropriate commands.

- **Overview** shows the product's key positions and a balance, cash flow, or payoff chart. Use distinct styling for posted history and projected values. Surface the next business-day-adjusted event with its nominal and effective dates where relevant.
- **Activity** shows value date, posting order, transaction type, amount, and affected positions. Expand a posting to inspect its parent and triggered children, its reported position changes, and any replay adjustment. Explain frozen entries in the context of the affected period. Offer filters for external, scheduled, triggered, and adjustment entries, with low-level daily accruals available on demand.
- **Forecast and schedule** shows baseline and scenario side by side, with an instalment table and changes in payment, total interest, and payoff timing where those figures apply. Give fixed slots, holiday gaps, and a final adjusted instalment visibly different states. On live products, show a day-end preview and offer longer projections only when the scenario defines the future inputs.
- **Effective terms** shows active product rules, the account's dated values, and account overrides on a selected date. Use engine resolution to explain which source supplied the rule. Account override actions include previewing and applying dated changes, with a direct link to the corresponding configuration.
- **Actions** match the engine mode. Live accounts support posting, back-valuing with a preview, and advancing or closing a day. Forecast accounts support solving, fixing or unfixing an instalment, and running what-if changes on a copy.

### Product Studio

Use a single configuration workspace for the 20 templates, product drafts, calendars, rate tables, and account rules. Drive it from the serializable `AccountType` and runtime settings. Provide structured editors with raw JSON for inspection and import/export.

- **Product editor** covers positions, properties and dates, transaction types, validations and constraints, schedules, formulas, triggers, and rounding, internal, and frozen settings. Show relationships among rules and postings. Compile formulas through the engine and attach actionable diagnostics to the relevant field.
- **Rates** shows effective-date versions and tiers in an editable grid with a rate curve. Test a date and balance in the engine and show which tier or tiers contributed. Include product tables, account replacements, and account-local `accountRate` tables.
- **Calendars** uses a full month control with date selection and month navigation. It edits holidays and weekend masks, previews joint working days, and compares nominal and adjusted occurrences for all five engine conventions. Show schedule → account → runtime-default precedence. Use labeled fixture holiday data and expose the date coverage used by each demo.
- **Account rules** edits effective periods for Add, Replace, and Suppress across schedules, scheduled transactions, triggers, and rates. Test the batch with `check_rules_with_calendars` where applicable and show `resolved_on` at dates inside and outside the period. Use `apply_changes` for a validated preview and commit, including atomic Close + Attach batches and dated property or maturity changes.
- **Account properties** get an as-of view, value history, and a typed editor for effective-dated changes. A backdated change on a Live account previews replay and the resulting adjustments, then links the saved change to those postings in History. On Forecast accounts with instalments, preview the re-solved payment schedule.
- **Configuration-only walkthrough** duplicates the savings template, edits rate tiers, withholding, and the payout calendar, validates the draft, and runs the same inputs against both versions. Show the configuration diff beside the changed rate, payout date and ledger. Save the draft as a new immutable product revision and open an account from it without rebuilding the app. Register supported host extensions in the Rust adapter, including the Goal Saver loyalty extension, and expose their inputs as editable demo data.

## Optional walkthroughs

| Scenario | What the presenter does | What the audience sees |
|---|---|---|
| Tiered savings · #2 | Preview a back-valued deposit across a closed period, then apply it. | Original frozen capitalization and tax postings remain intact. Dated adjustment rows explain the resulting accrual and balance. The catalog fixture checks two +1.00 adjustments, 8.50 withheld, and a 20,034.00 balance. |
| Fixed mortgage · #5 | Solve the 30-year payment, fix an instalment, then preview a payment holiday and maturity extension. | Compare baseline and revised cash flows, see the calendar move a repayment, and inspect the re-solved schedule and projected ending principal. Reuse the catalog's exact-zero solve and business-day assertions. |
| Revolving credit card · #14 | Post a payment and apply a dated late-fee waiver to one account. | The ledger shows the payment waterfall by parent and child posting, interest by balance bucket, and the waiver's effective period. Compare against a second account on the same product revision. |

Keep each walkthrough replayable from a known seed, with the next action available from the account screen. Provide a reset for each scenario and let users continue exploring after the guided steps.

## Visual direction

Use the account balance and the changed financial outcome as the focal points. On desktop, pair a spacious balance or cash-flow chart with an event rail, then give the ledger a full-width working area and a detail drawer. Use Private Banking’s left sidebar and workspace switcher with Operations Desk’s cool blue-gray surfaces, compact tables, and monospaced figures. Right-align amounts and use restrained color to surface adjustments and warnings.

Make the chart crosshair select the corresponding day in the ledger or schedule. In Product Studio, put the editor and its live results next to each other, with differences highlighted in context. On smaller screens, stack the chart and event timeline, use a full-screen posting detail panel, and keep scenario actions reachable. Design empty, loading, rejected, and validation-error states alongside populated views. Support keyboard navigation, accessible chart data tables, textual delta indicators, and reduced motion.

## Browser architecture

1. **Static app.** Use React, TypeScript, and Vite. Serve bundled HTML, JS, CSS, fixtures, and WASM from a static host. All calculations and data writes happen inside the browser. Bundle demo assets and calendars with the app so calculations can continue after loading without a network connection.
2. **Engine adapter.** Create a Rust `cdylib` with `wasm-bindgen`, targeting `wasm32-unknown-unknown`, and load it in the browser backend. Pass decimal amounts and civil dates as strings. Keep engine arithmetic and financial totals in Rust, and convert only chart coordinates to display numbers. Preserve typed rejection outcomes separately from engine errors. [Rust to WASM](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Rust_to_Wasm)
3. **REST boundary.** React talks to the backend only through a versioned REST API, defined by a hand-written OpenAPI 3.1 spec (`api/openapi.yaml`). The spec covers resource paths, methods, status codes, JSON bodies, `Location` headers, and typed error bodies: `404`, `409` revision conflict, `422` engine rejection, and `423` workspace locked. React uses `openapi-fetch` with types generated by `openapi-typescript`. In the browser, a fetch-compatible transport posts each request to a dedicated worker. A server deployment serves the same routes, and React swaps in the real `fetch`. Engine state stays private to the backend.
4. **Persistence.** The Rust backend (an `axum` router, the service, and repositories) runs in the same WASM module as the engine, inside a dedicated worker. SQLite runs through `rusqlite` and `sqlite-wasm-rs` with the OPFS `sahpool` VFS. There is no IndexedDB fallback, and only current browsers are supported. The schema uses only the SQL that SQLite and PostgreSQL share. Reserve `localStorage` for small preferences. Load live accounts via `load_state` and forecast accounts via serde and `reopen`, binding the exact product and calendar revisions. Earlier IndexedDB data is not migrated: an empty database is seeded from the bundled fixtures.
5. **Repositories.** Services depend on async Rust repository traits with atomic, aggregate-level methods. Each implementation owns its transactions. SQLite ships now. A PostgreSQL implementation for a native server built from the same crate comes later, and must pass the same repository contract suite. See the [SQLite REST backend design](docs/superpowers/specs/2026-12-14-sqlite-rest-backend-design.md).
6. **History and previews.** Store drained live postings from `take_postings` in their own table in engine sequence order, not inside the snapshot. Retain the external, frozen, and adjustment history needed to rebuild `History` for back-valuation and back-dated rule changes. Use isolated copies for previews and compare against the committed baseline. On apply, recheck the account revision and commit the new snapshot and posting batch in one repository transaction. If the write fails, discard the speculative state. For day-end previews, use `pending` and `roll`, and regenerate stale previews after an intervening edit.
7. **Revisions.** Bind accounts to the product and calendar revisions they opened with. Editing a shared calendar or product makes a new draft and comparing it uses a fresh account or explicit scenario rerun. An account's dated terms and overrides change through engine operations. Product upgrades of existing live accounts can be added after the engine's compatibility and replay behavior is demonstrated.
8. **Read models.** Return bounded posting pages, chart series, and schedule windows to React. Use engine results for projection, calendar adjustment, and valuation differences. Expose only provenance the engine reports or the adapter can establish, such as a posting's parent or the rule resolved on a date.

See the [engine guide for v0.3.1](https://github.com/FreeSideNomad/transaction-rules/blob/v0.3.1/GUIDE.md) for engine persistence, rule resolution, and replay behavior.

## Delivery order

| Milestone | Deliverable and exit check |
|---|---|
| 1. Browser feasibility | Compile the exact release and locked dependencies to WASM and execute it in a browser worker. Port reference cases for a savings backdate and a 30-year mortgage solve. Compare exact results with native Rust, restore a live and forecast account after reload, and measure initial WASM load and worker execution on Chrome and Safari. Build the polished flows after this check passes. |
| 2. Account demos | Implement the shared account shell and the three opening walkthroughs, including ledger inspection, account rules, and baseline/scenario comparison. Verify rejected commands leave the snapshot and ledger intact and that a repeat backdate uses the persisted adjustments. |
| 3. Product Studio | Deliver structured editors, JSON import/export, rate and calendar previews, point-in-time rule inspection, and side-by-side runs of the configuration-only walkthrough. Keep the portfolio's version bindings intact across reloads and prove that a draft configuration can open a new account. |
| 4. Full catalog | Port the remaining 17 products to configuration fixtures. Each gets a seeded account, a runnable scenario, an expected engine outcome, and a product-appropriate view in the shared UI. |
| 5. Demo polish | Verify the features in current Chrome, Safari, and Firefox, including keyboard navigation and narrow layouts. Exercise offline operation after load, export/import, stale preview handling, and reset/replay. Tune worker payloads and responsiveness using the 30-year forecast and the largest ledger fixture. |

## Full catalog coverage

| Products | Showcase beyond the opening demo |
|---|---|
| #1 Checking, #3 CD, #4 Goal Saver | Waive a fee or attach a standing order, apply early-withdrawal and rollover rules, and show a conditional bonus with an account-specific loyalty input. |
| #6 Tracker, #7 Interest-only, #8 Balloon mortgages | Re-solve from a margin reset, transition into amortisation, and preserve a fixed balloon while solving regular payments. |
| #9 Personal loan, #10 Finance lease, #11 Deferred-interest financing, #12 Student loan | Trace origination fees and a payment holiday, compare instalments with a residual buyout, branch on promotional payoff, and show capitalisation at grace-period end. |
| #13 Overdraft, #15 Revolving credit facility, #16 Factoring | Demonstrate a rejected limit breach, negotiated rates with undrawn commitment fees, and movement between invoice advance and reserve on a joint calendar. |
| #17 Escrow, #18 Treasury bond, #19 Brokerage margin, #20 Treasury sweep | Show joint-calendar disbursement, coupon accrual and redemption, back-dated custody-fee adjustments, and cash movement between operating and reserve positions. |

The worker-based WASM build, native and WASM reference cases, and live savings and mortgage scenario reload are verified. The [Superpowers brief](docs/superpowers/transaction-rules-prompt.md) carries the full roadmap forward. The [account-opening plan](docs/superpowers/plans/2026-12-13-account-opening.md) records the first completed slice from that brief. The [live-account lifecycle plan](docs/superpowers/plans/2026-12-13-live-account-lifecycle.md) records savings withdrawals, day-end previews, and backdated posting details. Cross-browser acceptance and performance measurements remain open. The [SQLite REST backend design](docs/superpowers/specs/2026-12-14-sqlite-rest-backend-design.md) covers the storage and transport work added on 2026-12-14. The Account Type presentation document has its own [design](docs/superpowers/specs/2026-12-14-account-type-configuration-design.md) and [plan](docs/superpowers/plans/2026-12-14-account-type-configuration.md). Product Studio has its own [design](docs/superpowers/specs/2026-12-14-product-studio-design.md).

## GitHub Pages releases

Publish each verified slice to `main`, wait for the Pages action, and exercise the changed route on the deployed site. Before publishing, check the native and WASM results, a production build with the Pages base path, and the browser workflow including reload for persisted changes. Keep product and calendar revisions bound to existing accounts across releases.

Status as of 2026-12-14: everything through *Product Studio* is shipped. Next comes *Revolving credit card*.

| Release | User-facing acceptance |
|---|---|
| Live savings | Open and reopen a savings account, post deposits and withdrawals, review a backdated adjustment, and preview and confirm multiple day ends. |
| Mortgage solver | Compare baseline and scenario schedules, fix and unfix multiple instalments, try a payment holiday, and save and restore a solved forecast. |
| Savings dated properties | Inspect the effective margin and active rules on a selected date, apply a backdated margin change, and reopen its linked adjustment group. |
| Configuration-driven account UI | Publish an Account Type with new field, position, and transaction names. Open it, run a live or forecast workflow through the shared screen and API, and reload the saved account. |
| Migrate existing account workflows | Route bundled and newly configured products through the same account screen. Move over the savings ledger and replay detail, multi-instalment mortgage scenarios, and effective-dated Terms. Verify existing demo links against the shared path with freshly seeded accounts. |
| Account overrides and forecast terms | Apply account rules and rate overrides, inspect effective rate and calendar bindings, and re-solve the mortgage with a dated terms change through the shared account API. **Shipped** 2026-12-14: dated Replace, Suppress and Add, period validation, `check_rules_with_calendars` on each rule batch, effective rates and calendar bindings in Terms, and a calendar demo mortgage. Checked on the deployed site in Chrome: an added posting and a mortgage re-solve after a dated rate change both survived a reload. The service worker did not register in the Claude desktop app's built-in browser. |
| SQLite repositories | The Rust backend serves the OpenAPI contract from a dedicated worker and reads and writes only through repository traits backed by SQLite in OPFS. Conformance tests prove the router matches the spec. Postings live in their own table. Repository contract tests pass. Fresh seed data opens both demos, and every existing workflow (backdate, day end, forecast save, Terms, overrides) survives a reload. No IndexedDB data is migrated. **Shipped** 2026-12-14: an `axum` router and repository traits over SQLite (OPFS `sahpool`) in a dedicated worker, with native service, conformance and contract tests and the contract test on OPFS. The Playwright suite gates each Pages release: it opens all three demos, posts a backdated deposit, runs a day end, saves a mortgage scenario, applies a rate override, checks each after a reload, and checks that a second tab stays locked until it is reloaded. It also passes in Playwright's WebKit locally; Safari itself has not been checked. The service worker is retired. |
| Account Type presentation | Savings and mortgage show labels, opening form, featured positions, actions, and ledger columns from their presentation documents. An Account Type without one still opens with engine names. Publishing a presentation document that references an unknown position or action returns `422` with field diagnostics. **Shipped** 2026-12-14: labels, opening recipe, featured positions, actions, ledger columns and filters, schedule and account list come from each revision's resolved presentation. Checked with the Playwright suite in Chromium and WebKit, and on the deployed site. `overview.chart` is validated and returned but not drawn. |
| Product Studio | Edit and publish Account Type, rate, and calendar revisions. Compare two versions with the same inputs and open an account on the new revision. Verify the old account retains its bindings. **Shipped** 2026-12-14: Account Type revisions numbered per lineage with base-revision conflicts, JSON editing of configuration and presentation, a rate grid that publishes rate revisions, calendar revisions bound into Account Type revisions, and a comparison of two revisions on the same opening inputs with outcome and configuration differences. Checked with the Playwright suite and on the deployed site. |
| Revolving credit card | Post a payment, trace the waterfall and interest buckets, and compare an account-specific fee waiver with an unchanged account. |
| Catalog and polish | Ship the other 17 catalog products in functional groups, with an engine assertion per product. Verify browser compatibility, keyboard and narrow layouts, offline use after load, export/import, and reset. |

### Configuration-driven account boundary

Account Type revisions define the engine model. The API describes their opening fields, positions, supported modes, transaction types, and capabilities.

Each Account Type revision also carries a **presentation document**. It drives the UI and the account-opening flow through configuration. This is demo-owned configuration added on top of the `transaction-rules` `AccountType`. The engine never reads it. It is a versioned JSON document (`presentation_version`) stored and published with the revision, and it describes:

- display names, descriptions, and units for positions, properties, dates, and transaction types
- the opening recipe: which properties and dates the user is asked for, and how the rest are derived from those inputs (for example term in years to `end_date`, or a fixed `payment` of 0). It also lists the opening transactions posted from those inputs (savings posts a Deposit of the initial amount, a mortgage posts its advance from the Loan Amount) and the follow-up steps that run at opening, such as solving the instalment schedule from the properties. Every account opened through the UI follows its recipe, and the seed fixtures use the same recipe instead of hand-written follow-up actions
- opening form layout: field order, groups, defaults, help text, and hidden or fixed fields
- the featured positions and balance shown on the account overview and in the account list, plus chart series
- which eligible actions appear, their order and labels, and the input fields each one asks for
- ledger columns and default filters, and which postings count as low-level accruals
- forecast or schedule table columns, and the instalment fields that can be fixed

The backend validates the presentation document against the engine descriptor when publishing. Every name it references must exist in the `AccountType`, and actions must be within runtime capabilities. Invalid documents are rejected with `422` and field-level diagnostics. A missing entry falls back to the engine name, so an Account Type with no presentation document still opens. The shared screens render from the descriptor merged with the presentation document, never from product-specific code. Product Studio edits the presentation document beside the `AccountType`, and the bundled savings and mortgage fixtures ship one each. Adding an engine-supported product requires a published revision and, optionally, its presentation document.

React depends on typed account operations. The browser transport sends these through the worker to Rust and stores revisions and accepted account snapshots in IndexedDB. A future server transport can implement the same contract. Previews return typed candidates, and commits check the current account revision. Keep engine snapshots opaque and bind every account to its exact product and calendar revisions.

Begin by opening and restoring a newly configured product through the generic API and UI. Then move the current savings and mortgage workflows to the common screens and commands, including posting replay, day-end batches, forecast solving, and Terms. Retain working demo links and exercise the full workflows from fresh seed data. Add further products only after the same workflow can be exercised with a previously unknown configuration, including its field names and transaction names.
