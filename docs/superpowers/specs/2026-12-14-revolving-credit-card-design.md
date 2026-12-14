# Revolving credit card: design

Date: 2026-12-14. Release: *Revolving credit card* in `PLAN.md`.

Acceptance: post a payment, trace the waterfall and the interest buckets, and compare an account-specific fee waiver with an unchanged account.

This design was made autonomously under the user's standing approval. Alternatives are recorded under each decision.

## What the engine supports

Catalog product #14 in `transaction-rules` 0.3.1 (`PRODUCTS.md`, "TSYS-Style Revolving Credit Card") expresses the whole acceptance in configuration. No TS-side financial logic is needed.

- **Balance plans:** `purchases`, `cash_advances`, `balance_transfers`, `billed_interest` and `fees` are separate positions. `payment_clearing` holds a payment until it is allocated. `statement_balance` and `cycle_payments` drive the grace period and the late fee.
- **Payment waterfall:** a `payment` credits `payment_clearing` and `cycle_payments`. Five depth-1 triggers (`alloc_1_int` … `alloc_5_bt`) fire in insertion order. Each posts a `pay_*` child that debits one plan and `payment_clearing` by `min(payment_clearing, max(0, plan))`. Every child carries the payment's sequence as its `parent`.
- **Interest buckets:** daily `maximum_precision` accruals per plan (`accrue_purch`, `accrue_cash`, `accrue_bt`) into `accrued_purchase_interest`, `accrued_cash_interest` and `accrued_bt_interest`. At the month-end `cycle_cut`, cash and BT interest are capitalised to `billed_interest` (frozen). Purchase interest is capitalised when `cycle_payments < statement_balance`, otherwise waived by an internal posting (the grace period).
- **Fees:** a triggered cash-advance fee, `max(10, 3%)`, and a $35 frozen `late_fee` on the `due_date` schedule (`Monthly`, `NextWorkingDay` on the default `US` calendar) when the cycle's payments are below the minimum due.
- **Fee waiver:** `Suppress { kind: ScheduledTransaction, name: "late_fee" }` as a dated account rule. The adapter already exposes it through the `override` action (`engine/src/overrides.rs`).
- **Limit:** the `credit_limit` constraint rejects a posting that takes the drawn plans above `account.credit_limit`. A limit increase is an `AccountChange::Property`, which the `property` action already supports.

**Limits recorded:**
- The adapter's opening inputs take a single decimal per property. The catalog opens `credit_limit` as `PropertyValue::dated`. The demo opens it as a plain value, and a limit change is a dated property action.
- The late fee is frozen, so a waiver attached after the fee posted does not remove it on replay. The waiver must be dated and attached before the due date. The walkthrough does that.
- The catalog's own notes say that a US card needs separate excess-payment rules (Reg Z § 1026.53). The demo keeps the catalog's single fixed allocation order and says so in the Account Type description.

## Decisions

### 1. The product is the catalog blueprint, serialized as a fixture

`engine/fixtures/credit-card.json` is the #14 `AccountType` serialized to the fixture format, with a `US` calendar (`is_default: true`) holding the 2027 US federal holidays, including Presidents' Day on Monday 15 February. A native Rust test builds the catalog blueprint with the builder API and asserts that it serializes equal to the fixture (apart from the embedded calendar), so the fixture cannot drift from the catalog. A second native test replays the catalog example through the adapter (`open`, `preview` actions) and checks its assertions: `statement_balance` 1,000 after January, `fees` 10 after the cash advance, the $100 payment clearing $10 of fees and $90 of cash advances, and `billed_interest` 17.10 on 1 March (with the catalog's BT promotion and limit change applied as an override and property action).

*Alternatives:* hand-writing the JSON (drift risk with no check); building the product in Rust at seed time (the Account Type must be stored as configuration like the others, so Product Studio can edit it).

### 2. Two seeded accounts on one revision

The bundle gains a list of seed files, so one Account Type revision (`credit-card-v1`) seeds two accounts: `credit-card` ("Revolving card") and `credit-card-twin` ("Revolving card · twin"). Both use the same seed actions:

- open on 2027-01-01 with a 5,000 limit and a 25 minimum-due floor;
- purchase 1,000 on 2027-01-01, then run day ends to 2027-02-01 (the January cut sets the statement balance to 1,000 and waives purchase interest);
- balance transfer 1,000 and cash advance 200 on 2027-02-01 (the $10 cash-advance fee triggers);
- run day ends to 2027-02-10.

The walkthrough from that state:

1. On `credit-card`, attach a hardship waiver: suppress the scheduled posting `late_fee` from 2027-02-10 to 2027-03-01. The engine refuses an account rule that starts before the business date, so the waiver starts on the seeded business date.
2. On both accounts, run day ends to 2027-02-17. The due date moves from the Presidents' Day holiday to Tuesday 16 February. The twin is charged the $35 late fee, and the waived account is not.
3. On both, post a $100 payment on 2027-02-17. The waterfall pays fees first, so the waived account allocates $10 to fees and $90 to cash advances, and the twin allocates $45 to fees and $55 to cash advances.
4. Run day ends to 2027-03-01. Cash and BT interest are capitalised, and purchase interest is capitalised because the payment was below the statement balance.

*Alternatives:* seeding the waiver already attached (the acceptance asks the viewer to apply it); a second product revision for the twin (the plan asks for the same revision); seeding one account and asking the viewer to open the second (not replayable from a known seed).

### 3. Presentation document

`credit-card.presentation.json`:

- Account Type label "Revolving credit card", with a description that notes the single allocation order.
- Position labels for all 11 positions, in currency.
- Opening: live mode only, fields `credit_limit` (default 5,000) and `min_due_floor` (default 25), no opening transaction.
- Featured positions: purchases, cash advances, balance transfers, fees, billed interest, and the three accrued interest buckets. The summary position is `statement_balance`.
- Actions: Purchase, Cash advance, Balance transfer, Payment and Run day ends in the header; Change credit limit (`property`) and Account override in Terms.
- Accruals: `accrue_purch`, `accrue_cash` and `accrue_bt`.
- Ledger columns: value date, posting, origin, amount, and running fees, cash advances and purchases. With the existing trace behaviour, the default view lists the postings that move those plans: purchases, fees and the waterfall children. Tracing `payment_clearing` from the menu isolates each payment and its allocations, and tracing the accrued buckets shows interest by bucket, accruals included.

*Alternative:* a dedicated card screen. Rejected: the shared screen renders from the presentation document, and product-specific screens are out of scope for the configuration-driven UI.

### 4. Waterfall in the ledger: parent and triggered children

Today the ledger shows postings flat, and the `parent` field reaches React but is not shown. A generic change, used by every product with triggers:

- A posting with triggered children gets a "Triggered postings" disclosure in its Posting cell. It lists each child in sequence order with its label, its amount, and the positions it moved. The moved positions come from the difference between the child's running positions and the row before it in engine sequence, which uses the same comparison that the trace filter uses. No amounts are computed in TS beyond picking out which positions changed.
- A child row shows "Triggered by <parent label>" in the same cell.
- Children are resolved over the full posting list, not the filtered one, so a filter never hides part of a waterfall from its parent.

*Alternative:* a server-side waterfall read model. Rejected for now: the postings already carry the parent and running positions, so a read model would duplicate data. If the paged posting API arrives, it can add children server-side.

### 5. Account comparison: a new REST resource

`GET /api/v1/accounts/{id}/comparison?with={other}` returns, for two accounts on the same Account Type revision:

- `left` and `right`: id, label, business date, and mode;
- `positions`: one row per position with left, right, and `difference` (right − left), computed in Rust with `rust_decimal`, reusing the row shape of the Product Studio comparison (`engine/src/diff.rs`);
- `overrides`: account rules in effect on either side, each with `side: left | right | both`;
- `postings`: postings that are not on both sides. They are matched as a multiset on (value date, transaction type, amount), and each row carries a `side`.

Errors: `404` for an unknown account, `422` (`comparison_unavailable`) when the revisions differ or the accounts are the same, and the same for forecast accounts (live only for this release).

UI: the account page gets a "Compare" section link (`#/accounts/detail/{id}/compare`, and `/accounts/{demo}/compare` for demo ids), with a select of the other live accounts on the same revision. It shows the two business dates, with a warning when they differ. It also shows position differences with textual delta indicators, overrides by side, and postings by side.

*Alternatives:* diffing two account views in React (puts financial arithmetic in TS, against the browser architecture rule); extending the Product Studio comparison (that one reruns the same inputs on two revisions, and this one compares two committed accounts on one revision).

## Slices

1. **Card product and seeds:** fixture, calendar, presentation, multi-seed bundles, demo ids, the native parity tests, and a Playwright check that the two cards open with their featured positions and that a payment posts. This slice ships on its own: the card works with the existing ledger and trace menu.
2. **Waterfall disclosure:** parent and children in the ledger, with a unit test for the child resolution and a Playwright check of a payment's allocations.
3. **Account comparison:** the OpenAPI path, router and service with conformance and service tests, the UI section, and a Playwright walkthrough of the full acceptance (waiver, day ends, payments, comparison, reload).

Each slice is rebased on `origin/main`, pushed to `main`, and checked on the Pages site.

## Testing

- Native Rust: fixture parity with the builder, the catalog example through the adapter, seeding two accounts on one revision, and comparison service cases (same revision, different revision, unknown id, differing late fee).
- Conformance: the comparison route matches `api/openapi.yaml`.
- Vitest: child resolution and moved positions.
- Playwright (Chromium, plus WebKit locally): the walkthrough, including a reload.

## Out of scope

Statements as documents, minimum-payment schedules, Reg Z excess allocation, card-specific screens, and comparing forecast accounts.

## As built

- The waiver starts on 2027-02-10. The engine refuses an account rule that starts before the account's business date.
- `accrued_purchase_interest` has no running total in the ledger, so the Trace menu does not offer it. Its grace-period waiver (`waive_purch_int`) is an internal posting, and the journal only reconstructs positions whose movements are all visible. The overview still shows the bucket. Cash and balance transfer interest can be traced, and billed purchase interest shows on `billed_interest`.
- The comparison matches overrides on name, kind and period, not on id, because ids are per account.
- A filtered ledger keeps a posting visible when any of its triggered children is shown.
