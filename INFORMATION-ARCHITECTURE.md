# Information architecture

People can find or open an account, understand its financial history, act on it, and see which terms produced the result. People configuring products can edit, test, and publish account types (with their rate tables and calendar bindings) and calendars, then see how a revision affects a representative account. Both workspaces support independent use.

Use the approved hybrid design. The top bar switches between **Accounts** and **Product Studio**, the left sidebar supports navigation within each workspace, and the blue-gray Operations Desk styling keeps financial tables compact and amounts aligned. Give each page a stable URL. Preserve the account list's search, filters, and scroll position when a user returns from a detail page.

## Sitemap

```text
Accounts
├── All accounts                    Search · Browse · Filter
├── New account                     Select account type · Enter terms · Review and open
└── Account detail
    ├── Overview                    Positions · Upcoming events · Recent activity
    ├── History                     Ledger · Posting detail · Backdated impact
    ├── Schedule                    Posted and future instalments · Fix or unfix future payments · Solve remaining payments (Live accounts with instalments)
    ├── Forecast                    Inputs · Baseline · Scenarios · Projections
    │   └── Instalments             Fix or unfix selected payments · Solve remaining payments
    └── Terms
        ├── Effective terms         Inspect configuration as of a selected date
        ├── Account properties      Effective values · Value history · Set a dated value
        ├── Account rules           Add · Replace · Suppress · End or supersede
        └── Account rates           Replace a product table · Add an account-local table

Product Studio
├── Account types                   Browse · New · Duplicate · Edit
│   ├── Revision                    Read-only sections · Open account · Edit draft · Compare
│   └── Draft                       Autosaved in the browser · Validate · Compare · Publish · Discard
│       ├── Overview                Name · Positions · Properties · Dates
│       ├── Rates                   Rate tables · Effective dates · Tiers · Preview
│       ├── Schedules & calendars   Recurrence · Timing · Calendar bindings · Holidays · Preview
│       ├── Transactions & rules    Transaction types · Rules · Triggers
│       ├── Instalment & constraints
│       ├── Opening form            Opening fields · Steps · Preview
│       ├── Account screen          Featured positions · Actions · Preview
│       └── JSON                    Read-only view · Edit JSON (advanced)
└── Calendars                       Browse · Revision page (holidays · Used by · Default calendar)
```

The default entry is All accounts. Detail pages keep the section index reachable, with a recent-account switcher in Accounts and entity navigation in Product Studio. On narrow screens the sidebar becomes a menu. Keep account and product actions in the relevant page header, with a dedicated screen for multi-step reviews.

## Accounts

| Page | Information and actions |
|---|---|
| **All accounts** | Search by display name or account ID. Browse the full list or narrow by product family, account type, and Live or Forecast mode. Show applied filters, result count, and a clear-all action. Rows show account name, ID, account type, mode, and the product's headline financial position. Label the position and currency because available balance and outstanding principal mean different things. Allow sorting by name and opened date. |
| **New account** | Select a published account type and revision, then enter the name, opening date, and product-defined fields. Show the supported mode and select it only when the type supports both. Show effective rate and calendar defaults. Where the product accepts an opening transaction, select its type and value. Review the inputs and initial postings or schedule, then open the account and land on Overview. Provide a direct **Open account** action from a published account type in Product Studio. |
| **Overview** | Show the account identity, revision, mode, opening date, and open day for Live accounts. Lead with the product's headline metric, then show other positions, upcoming scheduled events, and recent activity. Put **Post transaction** on Live accounts, and **Re-solve instalments** and **Run forecast** on Live accounts whose product has instalments. Put **Forecast** or **Solve instalments** on applicable Forecast accounts. Lead with the next instalment on Live accounts and the first on Forecast accounts. Below the positions, show the account chart from the presentation's `overview.chart`: cumulative flow areas and balance lines, posted history solid and projection hatched or dashed, with a tooltip, keyboard navigation and a Show as table toggle. A posted point opens History filtered to its period; a projected point opens Schedule at its period. Each summary links to the detailed screen that explains it. |
| **History** | Show posting sequence, value date, transaction type, amount, and posting origin. Filter by value-date range, type, and origin. Keep a posting's recorded or applied date distinct from its value date. Posting detail shows parent and triggered postings, changed positions, and adjustment groups where available. Expose a way to show daily accrual rows in the ledger. On Forecast accounts, present the calculation trace under Forecast, with projected movements labeled as such. |
| **Forecast** | Show the selected baseline, forecast horizon, planned transactions, assumptions, chart, and projected movements. Compare a working scenario with the baseline using product-appropriate metrics such as ending balance, interest, payment amount, and payoff date. On Live accounts, compute a projection on an isolated copy from the business date, comparing today's positions with the projection. The account is unchanged. On any account with instalments, offer instalment solving when the product defines instalments. |
| **Terms** | Show resolved schedules, transaction rules, rates, dates, properties, and calendar bindings as of a selected date. Identify the product revision or account rule behind each value. Provide direct actions for setting a property value, adding an account rule, or setting an account rate beside the affected item. Link back to the associated shared configuration. |

### Post a transaction and inspect its effects

1. Open **Post transaction** from Overview or History. Pick a transaction type allowed for the account. Enter the amount, value date, and the fields that type requires. Default the value date to the account's open day and show the earliest eligible backdate.
2. Run a preview against the account's current revision. For an open-day transaction, show the primary and triggered postings and resulting positions. For a backdated transaction, show the period replayed, position deltas, frozen postings kept by the engine, and resulting adjustment rows grouped by affected value date.
3. Confirm and post. Return to History with the new posting or adjustment group selected. Preserve results from each completed operation so the user can revisit the explanation later. A rejection, stale preview, or out-of-window date provides an actionable message and preserves the form values. If the account changed since preview, refresh the preview before confirmation.

The live account's **open day** determines how posting works. A future transaction belongs in Forecast as a planned input until the live account reaches the applicable day.

### Fix selected instalments and solve the rest

1. Open **Schedule** on a Live account, or **Forecast → Instalments** on a Forecast account. Show the current schedule with nominal and effective dates, amount, and state. States distinguish calculated, user-fixed, and engine-adjusted final payments. Posted instalments (on or before the business date) are shown but cannot be selected.
2. Select one or more instalments, enter the amounts to fix, and choose the solve-from date. Offer **Unfix** on fixed rows and an **Adjust final payment to clear the balance** option.
3. Preview the solve. The engine keeps the earlier slots and user-fixed amounts. Show the regular calculated amount for the eligible remaining slots, the last payment, maturity and its adjusted payment cutoff where they differ, and the projected ending position. Summarize what changed and allow row-by-row comparison with the baseline.
4. Apply the schedule to the Forecast account or retain it as a scenario. If the engine cannot solve, keep the user's proposed fixed amounts in the editor and explain the constraint the engine reports.

### Apply a dated rule or rate to one account

1. Open **Terms → Add rule** and choose the type and action. Schedules, scheduled transactions, and triggers support Add, Replace, or Suppress where the engine allows it. Supply a target for Replace or Suppress and the effective period for the new version.
2. Use **Terms → Account rates** to replace an existing product rate table for a date range, or to add a table that an account-rule formula can use. The editor asks for tiers, units, and effective dates. Related local-table and formula changes can be reviewed and applied together.
3. Validate and inspect the effective configuration before, during, and after the proposed period. For a backdated Live change, preview any replay adjustments and preserved frozen postings. For a Forecast account with instalments, preview the engine's re-solved schedule. Apply the batch together, then link to History or Forecast from the result.
4. Show pending, active, and ended versions with their periods. To replace an existing version, close its period and attach the successor in a single change batch. Use the effective-date inspector to verify what applies on the boundary.

### Set or backdate an account property

1. Open **Terms → Account properties** to see each product-defined property's type, unit, value as of the selected date, and effective-from date. Open a property to see its opening value and full timeline, including changes scheduled for the future. Keep account dates such as maturity accessible in Terms with the same dated-value interaction.
2. Select **Set dated value** and enter a typed value and effective-from date. Show the previous value, the new effective span through the next already-scheduled change, and any entry at the same effective date that this edit would replace. A new dated value is added to the existing history, including the opening value when a plain property first becomes value-dated.
3. Preview with `AccountChange::Property` in an `apply_changes` batch. On a Live account, a value effective before the open day replays from that date through the open day within the permitted back-value window. Show adjustment postings for the affected daily non-frozen totals, the resulting position deltas, and any frozen postings kept in place. If the replay produces zero adjustments, report that result explicitly. An open-day or future effective date applies prospectively. On a Forecast account with instalments, show the re-solved payments from the affected date and the changed ending position.
4. Confirm the change and persist the value, account snapshot, and any adjustment postings together. Link the property change to its adjustment group in **History** and link back to the specific property version from that group. Use the application change record for this link because adjustments from replay have no triggering posting parent. For an out-of-window date or failed replay, preserve the draft and display the engine's reason.

**Acceptance scenario.** Configure a Live account whose daily accrual formula reads an account-level margin. Backdate a margin increase to a day with a nonzero balance and a changed accrual. The property inspector shows the prior margin before the effective date and the new margin from that date onward. The History group shows the engine's per-date accrual adjustments, their net effect, and any frozen payout retained by replay. After reload, the timeline, adjustment group, and updated balance agree.

## Product Studio

Product Studio has two catalogs. Find an Account Type, edit it in a draft, validate it, compare it with a revision, and publish an immutable revision that is available within the local workspace. Published revision pages are read-only and expose **Edit**, **Duplicate**, **Compare with**, and **Open account**. Rate tables are edited inside an Account Type draft, and calendars are added to a draft from its Schedules section. There is no archive.

| Catalog | List and creation | Detail, validation, and management |
|---|---|---|
| **Account types** | A table of published Account Types and a list of drafts, with no search or filters. Start blank or duplicate a published type. | Edit positions, properties and dates, rates, schedules and calendar bindings, transaction types and rules, the instalment definition and constraints, the opening form, and the account screen. Validate, compare the draft with a revision on the same opening inputs, and publish. |
| **Calendars** | A catalog of calendar lineages with latest revision, holiday count, and the Account Types that use each. Calendars are not created here. | A revision page shows a month grid and holidays, the Account Types that bind it, and the Default calendar flag. Holidays are edited in a draft of one of those types. |

### Preview, compare, and publish

- **Draft test** opens a sample account with explicit inputs and shows validation errors next to the field or formula. Run the same inputs against two revisions to see changes in the ledger, date adjustments, and forecast.
- **Publish review** shows the revision diff, validation result, and where the current revision is used. A published revision becomes selectable for new configurations and accounts. Existing accounts retain the product and calendar revisions that produced their history. An intentional account-level change uses the dated Terms workflow.
- **Revision links** are reciprocal. An account can open the exact product, calendar, or rate revision behind its effective terms. A Studio revision can show where it is referenced. Explain the actual source on a chosen date when account overrides apply.

## Dates, states, and navigation behavior

- Keep **value date**, **open day**, **effective period**, **forecast horizon**, and **recorded date** distinct. Label an as-of date by the view it controls. Show nominal and adjusted dates together where a calendar changes a scheduled event.
- Use visible text alongside status color for posted versus projected amounts, frozen versus adjusted postings, fixed versus calculated instalments, and inherited versus overridden terms.
- Preserve unsaved inputs during validation and let users return from a preview to the editor. For direct links to missing or archived items, identify the item state and offer navigation back to its catalog.
- Keep first-use navigation task-based. The account list, creation form, ledger, forecast, and terms editors are discoverable on their own. Optional walkthroughs can point to these same screens and actions.
- **Guided tour.** Visitors start a tour from the Accounts page or the top bar's Tour link. A tour opens its own account, highlights each control, and prefills the action dialog. The visitor can act by hand or press Next to have the tour play the step through the real dialog. Progress survives a reload. Reset scenario discards the tour account and opens a fresh one; Exit keeps the account for further exploring. Three account tours ship: back-value a deposit, change a mortgage's future, and waive a card's late fee. Two build tours (Build a product) start from a blank Product Studio draft and build a savings account and a term loan piece by piece. A checklist on the card ticks each piece as the draft holds it, then the tour publishes, opens an account and runs day ends. The Accounts page lists both groups; the Studio catalog lists the build tours.
- **Intro.** A first-time visitor sees a six-scene overlay that sells the engine in business terms: a hook, then one page each for backdating, forecasting, account rules and products as data, then the tours. It plays while the workspace seeds and ends by starting a tour or letting the visitor explore. The top bar's **Intro** button replays it. Sound is off until the visitor turns it on. [Design](docs/superpowers/specs/2026-12-16-marketing-intro-design.md).

## Route map

Use stable IDs in paths, with view state in the query string where a link should reproduce it. Suggested routes are `/accounts`, `/accounts/new`, `/accounts/:id/history`, `/accounts/:id/history/:postingId`, `/accounts/:id/forecast/instalments`, and `/accounts/:id/terms/:section`. Product Studio uses `#/studio/account-types` (with `/:revision`, and `?section=` for the revision's section), `#/studio/drafts/:draft/:section`, `#/studio/drafts/:draft/compare?against=`, `#/studio/compare?left=&right=`, and `#/studio/calendars` (with `/:revision`). The old `/edit` and `/rates` revision paths open or create the edit draft. Rate tables are edited inside a draft's Rates section; they have no catalog of their own. The app's account routes are `#/accounts/detail/:id` (History; `?from=YYYY-MM-DD&to=YYYY-MM-DD` filters the ledger to a period, as a chart click sets it) and `#/accounts/detail/:id/schedule` (`?at=YYYY-MM-DD` opens and scrolls to the first instalment on or after that date). Search and filters, the terms as-of date, and the selected forecast scenario can be linkable. Sensitive form inputs stay in the local workspace, and Studio drafts autosave there, so leaving a draft never discards edits.

The [transaction-rules 0.4.0 guide](https://github.com/FreeSideNomad/transaction-rules/blob/v0.4.0/GUIDE.md) documents the engine behavior behind live posting, back-valuation, effective rule resolution, and instalment solving.

When a release changes the stored format (seed generation), a returning browser starts clean on the new demo data, and an export from the earlier release cannot be imported.
