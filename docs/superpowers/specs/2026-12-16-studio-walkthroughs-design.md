# Studio walkthroughs design

Date: 2026-12-16. Status: approved in brainstorming. It extends the [guided tour design](2026-12-15-guided-tour-design.md), whose "Out of scope" listed the Product Studio tour, and it runs on the [revamped Product Studio](2026-12-15-product-studio-revamp-design.md).

## Goal

Two new guided tours teach how an Account Type is designed. Each starts from a blank draft in the Product Studio and builds a product piece by piece, explaining each design choice as it goes. Then it publishes the product, opens an account and shows the product working. The products are a **Simple Savings** account and a **Term Loan**.

Like the account tours, these run on the real screens and the real engine. A visitor either types the values or presses **Next**, which animates the real Studio controls doing it.

## Decisions

| Question | Decision | Rejected |
|---|---|---|
| Tour style | **Build from scratch.** Start from a blank draft and add each piece in turn, validating as the tour goes. | Reading a finished design. Reading one, then changing one thing. |
| Product size | **A bit larger than minimal**: a tiered rate on the savings and an origination fee on the loan. | Minimal products. Dropping the calendar, the constraint and the re-solve action. |
| Who acts | **Either**, as in the account tours: the visitor types the values, or Next plays them through the real cells. | Next only. The visitor only, with hints. |
| Step card | **A checklist that ticks live.** The card lists each piece the step adds and ticks it as soon as the draft holds it. A short note says why the piece is designed that way. | Grey placeholder values in the editor's cells. |
| Step check | **Pieces match, plus checkpoints.** A step passes when the draft holds its pieces. Chosen checkpoint steps also need the draft to be **Valid**. | Valid after every step, which forces an unnatural order. Only the end checked. |
| Document | **Typed pieces, played through the DOM.** Each step lists typed pieces. The checklist, the check, the native test and Next all read them. | A finished fixture plus pointers. A dedicated driver for every edit. |
| Reset and Exit | **Keep what was published, drop drafts.** Reset discards the run's draft and starts the next run. Exit keeps the draft. Published types and their accounts stay. | A delete route for Account Type revisions. Hiding tour products in the catalog. |
| Where tours start | **Both lists**: the top bar's Tour list, in two groups, and a new card on the Studio catalog. | Only one of the two. |
| Dependency | **Wait for the revamp.** The plan starts only when revamp tasks 15, 16, 18, 20 and 22 are on `main`. | Building a minimal publish, opening form or account screen editor here. |

## 1. The products

Each run builds a new lineage named `<prefix>_<n>`, for example `simple_savings_tour_2`, labelled "Simple Savings (tour 2)". `n` is one more than the highest run number already used by a published lineage or a draft in this browser. All dates are fixed, so the native test can pin every figure.

In the lists below, **(checkpoint)** marks a step where the draft must also show **Valid**. A checkpoint before the presentation steps checks the configuration only. Section 4 says how that is done.

### Simple Savings (15 steps)

1. **Introduction.** The empty draft workspace: the section nav, the sticky bar, and what an Account Type is.
2. **Identity.** The run has already set the name and the label "Simple Savings (tour n)". The visitor adds a one-line description.
3. **Positions.** `balance` ("Balance", replay minimum 0) and `accrued_interest` ("Accrued interest"). The note explains that interest builds up apart from the balance and moves into it at month end.
4. **Money in and out.** Transaction types `deposit` (credits `balance`) and `withdrawal` (debits `balance`).
5. **Tiered rate.** Rate table `interest`, effective 2026-01-01. Balances from 0 to 10,000 earn 2.50%, and the part from 10,000 to 1,000,000,000 earns 3.00%. The step ends on the rate preview at a balance of 15,000. The note explains banded tiers, where each band earns its own rate.
6. **Schedules.**
   - `daily`: every day from the start date.
   - `month_end`: at each month end, moved to the previous business day of the `US` calendar.

   This step also binds the `US` calendar.
7. **Daily accrual (checkpoint).** Transaction type `accrual` credits `accrued_interest` and is marked as an accrual. Rule `accrual` runs on `daily` at end of day, with amount `round(accountType.interest.get_fee(value_date, 0, account.balance) / 365, 10)`.
8. **Capitalisation (checkpoint).** Transaction type `capitalise` credits `balance` and debits `accrued_interest`. Rule `capitalise` runs on `month_end` at end of day, with amount `account.accrued_interest`.
9. **Constraint (checkpoint).** Constraint `covered`, `account.balance >= 0`, with the reason "Insufficient funds". The engine puts the reason at the start of its refusal message, so it has no trailing full stop.
10. **Opening form.**
    - Field `initial_deposit`: "Initial deposit", a required currency amount, minimum 1.
    - Opening transaction: a `deposit` of that field.
11. **Account screen (checkpoint, whole draft).**
    - Overview: featured positions `balance` and `accrued_interest`, with `balance` as the summary.
    - Actions: Deposit (post `deposit`), Withdraw (post `withdrawal`) and Run day ends (advance).
12. **Publish** with the note "Simple Savings, built in the guided tour".
13. **Open an account** from the revision view: live, opened on 2026-12-01, initial deposit 15,000. The tour now follows the new account.
14. **Month end.** Run day ends through 31 December 2026 (advance to 2027-01-01: an advance runs every day end before the date it names). One `capitalise` posting appears; `accrued_interest` keeps only the sub-cent remainder. The figures are pinned.
15. **Constraint at work.** Withdraw 20,000. The engine refuses it with `covered`, and the step passes on that refusal. Wrap-up: the account is the visitor's to keep exploring.

### Term Loan (17 steps)

1. **Introduction.**
2. **Identity.** The run has set "Term Loan (tour n)". The visitor adds a description.
3. **Positions.** `principal`, `accrued_interest` and `fees`.
4. **Properties and a date.**
   - Property `loan_amount`: "Loan amount", currency.
   - Property `fee_rate`: "Origination fee rate", percent.
   - Date `maturity`: "Maturity date".
5. **Rate.** Rate table `interest`, a flat 7.50% effective 2026-01-01.
6. **Schedules.**
   - `opening`: once, on the start date.
   - `daily`: every day.
   - `monthly`: monthly from `account.start_date + months(1)` to `account.maturity`, moved to the next business day of the `US` calendar.
7. **Disbursement.** Transaction type `disburse` credits `principal`. Rule `disburse` runs on `opening` at start of day, with amount `account.loan_amount`.
8. **Origination fee.** Transaction type `origination_fee` credits `principal` and `fees`. Triggered rule `origination_fee` fires on `disburse`, with amount `transaction.amount * account.fee_rate`.
9. **Daily accrual.** Transaction type `accrual` credits `accrued_interest`. Rule `accrual` runs on `daily` at end of day, with amount `round(account.principal * accountType.interest.get_rate(value_date, account.principal) / 365, 10)`.
10. **Interest charged.** Transaction type `charge_interest` credits `principal` and debits `accrued_interest`. Rule `charge_interest` runs on `monthly` at end of day, with amount `account.accrued_interest`. The note explains that this is how a payment settles interest first: on each due date the interest joins the principal, and the payment then reduces the principal.
11. **Instalment (checkpoint).** Transaction type `repayment` debits `principal`. The instalment is switched on:
    - schedule `monthly`;
    - transaction type `repayment`;
    - solved so that `principal` reaches 0 on `maturity`;
    - timing end of day.
12. **Opening form.**
    - Fields: `loan_amount` (required currency), `fee_percent` (percent, default 1) and `term_months` (whole number, default 12).
    - `loan_amount` comes from its field.
    - `fee_rate` is a percent of `fee_percent`.
    - `maturity` is a `date_offset` from the opening date by `term_months` months.
    - One opening step: solve from the opening date, adjusting the final instalment.
13. **Account screen (checkpoint, whole draft).**
    - Overview: featured `principal` and `fees`, with `principal` as the summary and the summary instalment labelled "Monthly payment".
    - Actions: Run day ends (advance) and Re-solve instalments (solve).
    - Schedule: columns due date, status and amount, and fixable.
14. **Publish.**
15. **Open an account**: live, opened on 2026-12-01, loan amount 12,000 and term 12 months. The overview shows the monthly payment.
16. **Schedule.** The Schedule section lists 12 instalments, pinned in `expect.instalments`. The note points out the first one: 1 January 2027 is a holiday, so it falls on Monday 4 January.
17. **First payment.** Run day ends through 4 January 2027 (advance to 2027-01-05). One `charge_interest` and one `repayment` post. The figures are pinned. Wrap-up.

## 2. Tour document

Studio tours are `engine/fixtures/tours/<id>.tour.json` files, bundled like the others. A Studio tour differs from an account tour in the ways listed here. Everything else stays as the guided tour design describes it.

```json
{
  "id": "build-simple-savings",
  "kind": "studio",
  "title": "Build a savings account",
  "summary": "Design a savings product from a blank page, publish it and open an account.",
  "order": 4,
  "start": { "name_prefix": "simple_savings_tour", "label": "Simple Savings" },
  "steps": [
    { "id": "positions", "screen": "studio:overview", "anchor": "studio:table:positions",
      "title": "Where the money sits",
      "text": "A position is a running total the engine keeps. This product needs two.",
      "why": "Interest builds up in accrued_interest every day and moves into balance at month end.",
      "build": [
        { "kind": "position", "name": "balance", "label": "Balance", "unit": "currency", "replay_minimum": "0" },
        { "kind": "position", "name": "accrued_interest", "label": "Accrued interest", "unit": "currency" }
      ] }
  ]
}
```

### Top-level fields

- `kind` is `"account"` (the default, so existing documents don't change) or `"studio"`.
- A Studio tour has `start` and no `seed`.
  - `start.name_prefix` is the lineage prefix.
  - `start.label` is the label stem, which becomes "<label> (tour n)".

### Step fields

- `title` (optional) heads the card.
- `why` (optional) is the design note, shown under the checklist.

### Screens

| Screen | Where it is |
|---|---|
| `studio:overview`, `studio:rates`, `studio:schedules`, `studio:rules`, `studio:instalment`, `studio:opening`, `studio:screen` | The run's draft, at that section. |
| `studio:publish` | The draft, with the publish dialog as the target. |
| `studio:revision` | The published revision's view. |
| `history`, `terms`, `compare`, `schedule` | The account opened by the run, after the `open` step. |

### Pieces

`build` holds the pieces a step adds. A piece kind maps onto one row or card in the Studio, and its fields use the configuration and presentation names.

| Kind | Fields |
|---|---|
| `identity` | `description`. Starting the run sets the name and label, so the identity step only adds the description. |
| `position` | `name`, `label`, `unit`, `replay_minimum?` |
| `property` | `name`, `label`, `unit` |
| `date` | `name`, `label` |
| `rate` | `name`, `effective`, `tiers: [{from, to, rate}]`. The rate is a percent, as the editor shows it. The top tier's `to` is a large upper limit, because the editor needs one: 1000000000 for the savings, and 1000000000000 for the loan, whose instalment solve tries amounts above a billion. |
| `calendar` | `name`, the calendar lineage to bind |
| `schedule` | `name`, `frequency`, `interval`, `start`, `end_type`, `end?`, `adjustment`, `calendar?` |
| `transaction_type` | `name`, `label`, `rules: [["Credit"\|"Debit", position]]`, `accrual?`, `maximum_precision?` (set for the accrual types, so daily interest keeps its full precision) |
| `rule` | `name`, `schedule`, `timing`, `transaction_type`, `amount` (a scheduled transaction) |
| `trigger` | `name`, `trigger`, `generated`, `amount` (a triggered transaction) |
| `constraint` | `name`, `expression`, `reason` |
| `instalment` | `schedule`, `transaction_type`, `solve_for_zero_position`, `solve_for_date`, `timing` |
| `field` | `id`, `label`, `type`, `unit?`, `required?`, `min?`, `default?` |
| `source` | `target` (`property:<name>` or `date:<name>`), `value` (a `PresentationSource`) |
| `opening_transaction` | `transaction_type`, `amount` (a `PresentationSource`) |
| `opening_step` | `step`: the `OpeningStep` object |
| `overview` | `featured_positions`, `summary_position`, `summary_instalment_label?` |
| `action` | `id`, `action` (the display action kind, such as `post`; it is not called `kind`, because `kind` names the piece), `label`, `transaction_type?` |
| `schedule_view` | `columns`, `fixable` |

### Step kinds

A Studio tour has three kinds of step.

1. **Build steps** have `build` and no `action`. They may set `expect.valid: true` to make the step a checkpoint.
2. **The publish step** has `"action": {"kind": "publish", "note": "…"}`.
3. **The open step** has `"action": {"kind": "open", "form": {…}}`, with the same form shape as a seed's `form`. Its `values` are the opening form inputs Next types.

After the open step, steps are ordinary account steps (`control`, `values`, `action`, `expect`) on the run's account.

### Expectations

- `expect.valid` (build steps only) requires the draft to be Valid.
- `expect.refused: "<constraint>"` (a `post` step only) requires the engine to refuse the action with that constraint. The engine's message carries the constraint's reason, not its name, so the player and the native test look up the reason from the tour's `constraint` piece and match on it. The step passes on the refusal, and the account stays unchanged.

### Problems

`problems()` reports, for a Studio tour:
- a missing `start`, or a `seed` on a Studio tour;
- an unknown piece kind, a missing field or a wrong field type;
- a piece that names a position, property, date, rate, schedule, calendar, transaction type or field that no earlier step adds;
- a checkpoint before the first piece;
- an account screen before the `open` step;
- `refused` on anything but a `post`.

For an account tour, `problems()` reports the same as today, plus any Studio-only field.

## 3. Player

### Starting

- The top bar's Tour list shows two groups: "Use an account" (the three account tours) and "Build a product" (the two Studio tours).
- The Studio catalog gets a "Build a product, step by step" card listing the Studio tours.
- Choosing a Studio tour does three things:
  1. It finds the next run number.
  2. It creates a `new` draft through the draft store. The draft has the lineage name, the label "<label> (tour n)", and otherwise an empty configuration and presentation.
  3. It routes to the draft.

  No engine call is needed to start.

### Progress

`localStorage['tour']` holds `{tourId, step, draftId?, revision?, accountId?}`. The publish step records `revision`, and the open step records `accountId`. A reload resumes at the stored step.

| Event | What happens |
|---|---|
| **Exit** | Clears the progress. The draft, any published revision and any account stay. |
| **Reset** | Discards the run's draft, if it still exists, and starts a fresh run with the next number. Published revisions and accounts stay. |
| A missing draft before publish, a missing revision, or a missing account | Offers a restart, as a missing tour account does today. |

A workspace reset removes published tour products and accounts like any others.

### Step card

The card keeps the existing layout: progress, Back, Next, Reset scenario and Exit. On a build step it adds:
- the `title`;
- a checklist with one line per piece, which ticks when the draft holds that piece;
- the `why` note.

The checklist reads the draft from the store each time it autosaves. A checkpoint step adds a final line, "Draft is valid", which ticks from the sticky bar's validation state.

### Matching a piece

A piece is held when the draft has an item of that kind and name whose fields equal the piece's fields, after this normalisation:
- names are compared exactly;
- labels and reasons are trimmed;
- decimals are compared as numbers (`3` equals `3.00`), and percent rates are compared after the editor's percent conversion;
- expressions are compared with whitespace removed;
- lists are compared in order, except tier lists, which are compared by `from`.

Only the fields a piece names are compared. Other fields of the draft's item, such as defaults the editor fills in, are ignored.

### Advancing

A build step moves on as soon as every line ticks. Unlike an account step, it does not wait for an apply. Back to a build step shows its checklist already ticked, and Next then moves on at once.

### Next

Next plays the step's pieces through the real controls. It uses generic helpers in `src/components/tour/studio-play.ts`, which share the pointer, typing, reduced-motion and abort behaviour in `tour-driver.ts`:
- open a section;
- add a row to a table;
- type in a cell;
- choose in a select;
- open a card's side panel;
- type an expression.

Each helper finds its element by `data-tour` anchor and waits up to 5 s. A piece already held is skipped. The publish and open steps use the revamp's drivers (`publish(note)`, `openAccount()`) and then the opening form inputs. After the open step, account steps play exactly as today.

### Refused steps

For a step with `expect.refused`, the player watches the action dialog's error. When the engine refuses with the named constraint, the step moves on. A different error keeps the step and shows the dialog's usual message.

### New anchors

The revamp's anchors cover rows, cards and named cells. This work adds:
- `studio:table:<positions|properties|dates|transaction-types|schedules|constraints|fields|actions>` and `…:add` on each table;
- `<kind>:<name>:<field>` on cells and side-panel inputs that don't have an anchor yet;
- `studio:identity:<field>`, `studio:instalment:<field>`, `studio:source:<target>`, `studio:opening-transaction:<field>` and `studio:overview:<field>`.

These are attribute additions to the revamp's components and change no behaviour.

## 4. Engine and API

- `tours.rs` gains `kind`, `start`, `title`, `why`, `build`, `expect.valid` and `expect.refused`, and checks them in `problems()`. The `Piece` enum mirrors the table in section 2.
- `GET /tours` adds `kind` to each summary, and `GET /tours/{id}` returns the new fields. `api/openapi.yaml` and the generated client change to match.
- `POST /tours/{id}/accounts` refuses a Studio tour with `409 tour_kind`, because a Studio tour opens its account through Studio.
- No new routes. Drafts stay in the browser, and publishing and opening use the existing routes.

## 5. Testing

### Native (`engine/src/tests/tours.rs`)

- Every Studio tour is valid, and the `problems()` cases above each report their message.
- **Build replay.** For each Studio tour, the test folds each step's pieces into an empty configuration and presentation (`tours::fold`). At each checkpoint it runs `describe` on the folded configuration and presentation, the same pair the workspace validates, and expects no diagnostics.
- **Account replay.** The test publishes the folded type through the service and opens the account with the `open` step's form. It then runs every later action step through preview and apply, and checks each `expect`. A `refused` step must fail with that constraint and leave the account unchanged.
- The figures in `expect` come from this test and are pinned there. This spec quotes none.

### Unit (bun)

- piece matching and normalisation, for each piece kind;
- the checklist state from a draft;
- choosing the next run number;
- reading and writing progress with the new fields, including old stored progress.

### Playwright (`e2e/studio-tour.spec.ts`)

Chromium gates the deploy. Firefox runs locally, and WebKit runs in `browsers.yml`.
- Both tours run end to end with Next only, under reduced motion.
- One build step is typed by hand.
- A wrong value leaves the step unticked, and fixing it moves the step on.
- A reload mid-build resumes at the same step.
- Reset starts run 2 and removes run 1's draft.
- Exit keeps the draft.
- The card docks at 375 px, and the spotlighted table stays visible.
- The tour works by keyboard only.

## Delivery

One slice.

**Hard precondition.** Building starts only when the Product Studio revamp is on `main` **and verified on the deployed GitHub Pages site**. That includes revamp tasks 15 (Opening form), 16 (Account screen), 18 (Publish), 20 (Revision view) and 22 (tour drivers). Until then, no code for this slice is written. The plan's Task 0 checks this and stops if it does not hold.

The slice is verified in the browser, pushed to `main` and checked on the deployed Pages site. PLAN.md's walkthrough section and the guided tour design record it when it ships.

## Out of scope

- Deleting published Account Type revisions.
- Hiding tour products in the catalog.
- Studio tours that edit an existing product.
- Compare inside the Studio tours.
- Tour authoring in the UI.
- Localization.
