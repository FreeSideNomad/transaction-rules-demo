# Account overview charts: design

Date: 2026-12-15. Status: Implemented 2026-12-17 on claude/account-charts; see the plan.

## Goal

Every account's overview shows a chart that tells the product's story, as PLAN.md asks: a balance, cash-flow or payoff chart, with posted history and projected values styled differently. The chart's crosshair takes the viewer to the matching day in the ledger or schedule, and it has an accessible data table.

A chart is meaningful when it answers the product's main question:
- **A loan:** how much have I repaid, how much of it was interest, and what is left?
- **A deposit:** how much interest has it earned?
- **A card:** what have I been charged, and what have I paid?

## Decisions (user, 2026-12-15)

1. **Scope:** all four families, and all 20 Account Types and 25 seeded accounts get a chart.
2. **Past and future:**
   - Term products show the posted past plus a projection to maturity. Term products are loans, mortgages, the lease, deferred-interest financing, the CD, the bond, escrow and factoring.
   - Open-ended products show the past only, ending at the business date.
3. **Chart form:** cumulative stacked areas for flows (such as principal repaid and interest paid), with lines for balances (mockup option B).
4. **Deposits:**
   - Interest is small next to principal, so the areas (interest, fees) get their own left-hand scale.
   - The balance line uses a right-hand scale.
   - The CD, the bond, escrow and the other types marked `separate` in section 4 use the same two scales.
5. **Interaction:**
   - Hovering shows a tooltip.
   - Clicking a posted point opens the ledger filtered to that period.
   - Clicking a projected point opens the Schedule at that period's first instalment.
   - There is no zooming.
6. **Architecture:**
   - The engine calculates the series and serves them from a new endpoint.
   - React draws them with its own SVG component.
   - There is no chart library in Rust or TypeScript.

   Rust only aggregates postings it already has; drawing in Rust (for example `plotters`) would give static SVG and lose the tooltip, click and table.

## 1. Configuration

The `overview.chart` object in each Account Type's presentation document is replaced. Today it is `{ "series": [{ "position", "label" }] }`, declared on nine instalment types and never drawn. The new shape:

```json
"chart": {
  "future": { "until": "end_date" },
  "areas": [
    { "id": "principal", "label": "Principal repaid", "add": ["redemption"], "subtract": ["interestCapitalized"] },
    { "id": "interest",  "label": "Interest paid",    "add": ["interestCapitalized"] }
  ],
  "lines": [ { "id": "balance", "label": "Balance", "positions": ["principal"] } ],
  "limit": "credit_limit",
  "scales": "shared"
}
```

- **`areas`** are cumulative flows, stacked in order.
  - Each area's value at a point is the running sum, from opening, of the amounts of its `add` transaction types minus its `subtract` types.
  - `"below": true` stacks an area downward from zero, for payments, fees and penalties.
- **`lines`** are positions read at each point. A line with several `positions` is their sum.
- **`limit`** is optional. It names a property drawn as a dotted horizontal line at its value on each point's date.
- **`scales`**:
  - `"shared"` puts every series on one scale.
  - `"separate"` puts areas on the left and lines and the limit on the right.
- **`future`** is present only on term products. `until` names the date that ends the projection. Without `future`, the chart stops at the business date.
- **`id`**s are unique within the chart. **`label`**s are plain text.

**Validation on publish.** Every transaction type, position, property and date must exist in the Account Type. Ids must be unique. A chart needs at least one area or line. Each failure is a `422` with a field diagnostic, using the existing pointer style, for example `/overview/chart/areas/0/add/1` with `unknown_transaction_type`.

**Defaults.** A presentation document without `chart` has no chart. The old `series` shape is not accepted. The nine bundled documents that use it are rewritten, and the workspace already refreshes bundled presentation documents on open.

**Studio.** The Studio shows `overview.chart` as JSON. A structured form is out of scope here; Studio revamp Task 16 owns the Screens editor.

## 2. API

### `GET /accounts/{id}/chart`

```json
{
  "businessDate": "2026-12-31",
  "granularity": "year",
  "scales": "shared",
  "series": [
    { "id": "principal", "label": "Principal repaid", "kind": "area", "below": false },
    { "id": "interest",  "label": "Interest paid",    "kind": "area", "below": false },
    { "id": "balance",   "label": "Balance",          "kind": "line" }
  ],
  "points": [
    { "date": "2026-01-15", "projected": false, "values": { "principal": "0", "interest": "0", "balance": "500000" } },
    { "date": "2026-12-31", "projected": false, "values": { "principal": "…", "interest": "…", "balance": "…" } },
    { "date": "2027-12-31", "projected": true,  "values": { "…": "…" } }
  ]
}
```

- Amounts are exact decimal strings. A `limit` appears as a series with `"kind": "limit"`.
- **Responses:**
  - `200`.
  - `404` with code `not_found` for an unknown account.
  - `404` with code `no_chart` when the account's Account Type has no chart.

### Points

- **First and last.** The first point is the account's opening date. The last point is the `future.until` date for term accounts, or the last instalment's due date if that is later (amendment), or the business date for open-ended ones.
- **In between.** There is a point at every month end. If that gives more than 60 points, there is one at every year end instead, and `granularity` says which.
- **Business date.** A point always falls on the business date, even between month ends.
- **`projected` flag.** Points after the business date are `projected: true`, and points on or before it are `false`. A forecast-mode account has no business date in this sense: every point after opening is projected.

### Calculation

The calculation lives in `engine/src/chart.rs`, called by `Service::account_chart`.

- **Posted values** (live accounts, up to the business date) come from stored postings. Each area sums signed amounts of its types with a value date on or before the point. Each line adds up the position changes the postings report.
  - Precondition, checked in the plan's first task: stored postings carry per-position changes. If they do not, lines read positions from a replay on a copy, at each point date.
- **Projected values** (term accounts) come from a projection to `future.until`. It runs on a copy of the account, as the live forecast preview does (`snapshot.projection`: `positions` and `postings`). Areas continue from the posted totals. Lines read projected positions.
- **The account is never written.** The revision, snapshot and postings are unchanged by a chart request.
- **Performance.** The plan times the Fixed Mortgage chart in WASM in Chromium. If it is over 300 ms, the response is cached by `(account id, revision)` and invalidated by any write to the account. **Measured:** the native release build takes about 28 ms for the Fixed Mortgage chart, and WASM in Chromium takes 25.9 ms on average. No cache was added.

## 3. On screen

- **Placement.** `AccountChart` (`src/components/account-chart.tsx`) sits on the account overview, below the featured positions, at full content width. Below 640 px it keeps full width at a lower height, and the legend wraps beneath it. There is no chart when the endpoint returns `no_chart`.
- **Drawing** (plain SVG):
  - Areas are stacked in configuration order, and `below` areas stack downward. Lines are drawn over the areas.
  - Posted segments are solid. Projected segments are hatched for areas and dashed for lines.
  - A dashed vertical rule labelled "Today" marks the business date on term charts.
  - With `separate` scales, the left axis is labelled in the area colours and the right axis in the line colour.
  - Axis ticks are compact (`120k`, `1.2m`). Tooltip and table figures use `formatMoney` (`USD 1,000.00`).
- **Tooltip.**
  - The pointer, or the arrow keys once the chart has focus, snaps a crosshair to the nearest point.
  - The tooltip shows the date, "Posted" or "Projected", and every series value.
- **Click or Enter:**
  - **Posted point:** opens the account's ledger filtered to the period the point closes (its month or year).
  - **Projected point:** opens `#/accounts/detail/{id}/schedule`, scrolled to the first instalment in the period.
  - **Projected point on a term product with no schedule** (the CD, bond, escrow and factoring): the tooltip only.
- **Accessibility:**
  - The chart's accessible name is a text summary. For example: "Principal repaid USD 7,311.20 and interest paid USD 22,934.51 to 31 Dec 2026. Projected to 15 Jan 2056."
  - "Show as table" lists every point with the same columns plus Posted/Projected.
  - Reduced motion turns off crosshair easing.
  - Series differ by pattern as well as colour, using existing theme tokens.
- **Loading and errors.** A skeleton of the chart's height shows while it loads. A failure shows one line with Retry, and the rest of the overview is unaffected.

## 4. A chart per Account Type

Term types project to the date in "Future". Open-ended types stop at today.

| Type | Future | Areas (cumulative) | Lines | Scales |
|---|---|---|---|---|
| Fixed, Calendar, Tracker, Balloon mortgages | `end_date` | Principal repaid (`redemption` − `interestCapitalized`); Interest paid (`interestCapitalized`) | Balance (`principal`) | shared |
| Interest-only mortgage | `end_date` | Principal repaid (`redemption` − `cap`); Interest paid (`io_payout` + `cap`) | Balance (`principal`) | shared |
| Personal loan | `maturity` | Principal repaid (`repay` − `cap` − `origination_fee`); Interest (`cap`); Fees (`origination_fee`) | Balance (`principal`) | shared |
| Student loan | `maturity` | Principal repaid (`repay` − `cap`); Interest (`cap`) | Balance (`principal`) | shared |
| Equipment lease | `maturity` | Principal repaid (`rental` − `cap` − `admin_fee`); Interest (`cap`); Fees (`admin_fee`) | Receivable (`lease_receivable`) | shared |
| Deferred-interest financing (2 accounts) | `maturity` | Principal repaid (`repay` − `cap_deferred`); Deferred interest charged (`cap_deferred`) | Balance (`principal`); Deferred interest (`deferred_interest`) | shared |
| Certificate of deposit | `maturity` | Interest earned (`accrual`); Penalties (`penalty`, below) | Principal (`principal`) | separate |
| Treasury bond | `maturity` | Coupons paid (`coupon_payout`) | Face value (`face_value`) | separate |
| Escrow | `release_date` | Interest earned (`capitalise`); Custody fees (`custody_fee`, below) | Escrow balance (`escrow_balance`) | separate |
| Invoice factoring | `settlement_date` | Commission and discount earned (`commission` + `discount_accrual`) | Advance (`advance`); Reserve (`reserve`) | separate |
| Tiered savings (2 accounts) | — | Interest earned (`daily_interest`) | Balance | separate |
| Goal Saver | — | Interest earned (`capitalise`); Bonus (`bonus_payout`) | Balance (`balance`) | separate |
| Everyday checking | — | Interest earned (`capitalise`); Monthly fees (`monthly_fee`, below) | Balance (`balance`) | separate |
| Revolving card (2 accounts) | — | Purchases, cash and transfers (`purchase` + `cash_advance` + `balance_transfer`); Interest (`cap_purch_int` + `cap_cash_int` + `cap_bt_int`); Fees (`cash_adv_fee` + `late_fee`); Payments (`payment`, below) | Balance (`purchases` + `cash_advances` + `balance_transfers` + `billed_interest` + `fees`); Limit (`credit_limit`) | shared |
| Overdraft | — | Interest and fees charged (`cap_od_interest` + `draw_fee`) | Balance (`balance`); Limit (`overdraft_limit`) | separate |
| Revolving credit facility | — | Interest (`bill_int`); Commitment fees (`bill_comm`) | Drawn (`drawn`); Limit (`facility_limit`) | separate |
| Brokerage margin | — | Margin interest and custody fees settled (`settle_margin` + `settle_custody`) | Cash (`cash`); Margin loan (`margin_loan`) | separate |
| Treasury sweep | — | Swept to reserve (`sweep_out` − `sweep_in`) | Operating (`operating`); Reserve (`sweep_reserve`) | shared |

**Corrections from the build.** Task 4 checked every name and sign against the fixtures and found no additions or subtractions to correct in the table above.

**Recorded outcomes and known gaps.**

- **Maturity-day capitalisation.** End-of-maturity-day capitalisation on start-of-day loans stays outside the chart. For example, the deferred-interest line of `deferred-interest-carried` ends at 1.51, and a mortgage's interest total misses the last day's interest.
- **Seeded term accounts that have matured.** The seeded certificate of deposit, treasury bond, escrow and invoice factoring all matured before the business date, so they show no projected points. Tests of projection use the personal loan or a mortgage.
- **Recalculation.** Lines are recomputed in value-date order after back-valued postings. Projected positions come from a replay of the forecast's postings (Credit, Debit and Set, including internal ones). Internal transaction types are rejected in areas, because they have no posted history.
- **Studio.** The overview editor edits chart lines (several positions each), but not yet areas, `future`, the limit or scales. This is a follow-up.
- **Credit limit.** The limit is read once, at the business date, not at each point (known gap).
- **Accessibility.** The chart is a focusable group with a summary name; one persistent live region announces the active point; the right axis gets its own zero rule under `separate` scales; the Today rule is drawn only for live accounts.

The names come from each type's configuration as of 2026-12-15. The plan verifies each name and sign against the fixtures and the identities in section 5. A type whose identity fails gets its lists corrected, not its test loosened.

**Forecast twins.** `fixed-mortgage-forecast` and `tiered-savings-forecast` use their type's chart. For a forecast-mode account, the whole chart is projected.

## 5. Testing

- **Native** (`engine/src/tests/chart.rs`):
  - **Configuration.** Every bundled type's chart publishes cleanly. Broken names give the expected `422` pointer and code.
  - **Identities:**
    - For every loan seed at maturity: principal repaid plus balance equals the amount lent, within one cent.
    - For the CD, bond and escrow: the last area total equals the interest or coupons the postings and projection pay.
    - For open-ended accounts: the last point's line values equal the account's current positions exactly.
  - **Shape:**
    - The first point is the opening date, and a point falls on the business date.
    - Posted points come before projected ones, and there are at most 60 points.
    - An open-ended account has no projected points. A forecast-mode account has only projected points after opening.
  - **No write.** A chart request leaves the revision and postings unchanged.
  - **Performance.** The Fixed Mortgage chart is timed in a release build and in WASM, as section 2 describes.
  - **Conformance.** `conformance.rs` covers `200`, `404 not_found` and `404 no_chart`.
- **Unit** (Bun): compact ticks, scale ranges with `below` areas, point snapping, click routes (ledger period or Schedule instalment), and the text summary.
- **Browser** (`e2e/account-chart.spec.ts`, Chromium, plus one run each in Firefox and WebKit):
  - Fixed Mortgage shows posted and projected segments. A 2027 point opens the Schedule at its first instalment, and the 2026 point opens the ledger filtered to 2026.
  - The card's chart ends at today.
  - The arrow keys and Enter work.
  - "Show as table" lists the same points.
  - There is no horizontal scroll at 375 px, and nothing animates under reduced motion.

## Delivery

- **Timing.** Building starts after the live switch ([plan](../plans/2026-12-15-live-instalment-accounts.md)) is on `main`, because term charts need live accounts with projections.
- **Running alongside other work.** It can run alongside the Studio revamp, since it touches the account overview, `chart.rs` and the presentation model and validator. It and guided tour slice 2 both edit `configured-accounts.tsx`, so they are built one after the other, not at the same time.
- **Before the push to `main`:**
  - a Claude whole-branch review and a Codex review (`codex exec review --base origin/main`);
  - the native, unit and browser checks above;
  - a check on Pages of the mortgage, the card and the CD charts.
- **Records.** PLAN.md records the slice as shipped. INFORMATION-ARCHITECTURE.md gains the chart in the account overview.
