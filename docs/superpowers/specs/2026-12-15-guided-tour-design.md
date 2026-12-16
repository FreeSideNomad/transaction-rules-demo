# Guided tour design

Date: 2026-12-15. Status: slices 1 and 2 shipped (2026-12-15 and 2026-12-16); the Product Studio tour follows the Studio revamp. It builds on the [optional walkthroughs in PLAN.md](../../../PLAN.md#optional-walkthroughs).

## Goal

Visitors to the public Pages site can follow a self-guided tour without a presenter. The tour runs on the real account screens and the real engine. Each step highlights where to act and prefills the values. The visitor either acts themself or presses **Next**, which animates the real UI performing the action. A step moves on only after the engine has recorded the result.

The first release covers the three account walkthroughs from PLAN.md, rewritten for live accounts. A later release adds the Product Studio configuration walkthrough, after Studio is revamped. This release ships no Studio scenario, but the document format and the player must accept one without changes.

## Decisions

| Question | Decision |
|---|---|
| Audience | Self-guided visitors. No presenter mode. |
| Who acts | The visitor acts in the real UI with prefilled values, or presses **Next**, which animates the same UI path. |
| Starting state | Each run of a scenario opens its own fresh account from the tour's seed. Reset discards it and opens a new one. |
| Where the script lives | Tour documents, `engine/fixtures/tours/<id>.tour.json`, bundled into the WASM and checked natively. |
| Player | An in-house overlay player on top of the real app. No tour library and no separate tour page. |
| Scope | First release: tiered savings, fixed mortgage, revolving card. Later: Product Studio. |

## 1. Tour document

```json
{
  "id": "tiered-savings-backdate",
  "title": "Back-value a deposit",
  "summary": "See how a late deposit re-accrues interest without touching closed periods.",
  "order": 1,
  "seed": "tiered-savings",
  "steps": [
    { "id": "intro", "screen": "history", "anchor": "positions", "text": "…" },
    { "id": "post-backdated", "screen": "history", "anchor": "action:deposit", "text": "…",
      "control": "deposit", "values": { "amount": "1000", "value_date": "2026-12-18" },
      "action": { "kind": "post", "transaction_type": "deposit", "amount": "1000", "value_date": "2026-12-18" },
      "expect": { "positions": { "balance": "…" }, "new_postings": { "adjustment": 2 } } }
  ]
}
```

- `seed` names a bundled seed (`seed::BUNDLES`). The tour account opens with that seed's form and actions.
- A step without `action` only explains, and Next moves on.
- An action step has three parts. `control` is the id of a display action in the type's presentation, and its kind must match the action. `values` are the dialog inputs by input name, which prefill the dialog and are what Next types. `action` is the API request (`post`, `advance`, `forecast`, `solve`, `property`, `date`, `override`) that the native test runs.
- Value keys beyond plain input names: `fixed:<YYYY-MM-DD>` (solve only) prefills one fixed instalment; `override_type`, `rule` (`<Kind>:<name>`), `rule_change`, `from`, `to` and `expression` prefill the account override form. `expect.instalments` holds exact schedule amounts by date. A `forecast` step is preview-only: Next previews and closes the dialog, and the step needs no `expect`.
- `expect` may name `positions` (exact decimal strings, by position name) and `new_postings` (the count of postings added since the step started, keyed by transaction type; the key `adjustment` counts back-valuation adjustment rows, whatever their type). Both the native test and the player check it.
- `screen` is one of the account page's sections: `history` (positions and the ledger, the default), `terms`, `compare`, `schedule`. A `compare` step may name `with`, a seed on the same product revision, which the tour reads and never changes. Forecast results show in the action dialog. `anchor` is a role key such as `positions`, `position:balance`, `action:deposit`, `ledger` or `nav:terms`. Components carry matching `data-tour` attributes. Anchors never contain CSS selectors.
- `text` is plain text. `{name}` placeholders are filled from the step's action values. No HTML.

## 2. Player

- **Starting.** The Accounts page gets a Guided tour card that lists the tours (title, summary, step count). The top bar gets a **Tour** link that opens the same list. Choosing a tour calls `POST /tours/{id}/accounts`, routes to the new account and shows step 1.
- **Overlay.** `TourProvider` sits at the app root. It dims the page except for a spotlight around the step's anchor. A step card beside the spotlight shows the text, a progress count, **Back**, **Next**, **Reset scenario** and **Exit**. Below 640 px the card docks to the bottom. When a step's `screen` differs from the current one, the player changes the hash route and waits for the anchor to render.
- **Visitor acts.** The spotlighted control stays usable. Opened during a tour step, `AccountActionDialog` takes an optional `initial` values prop. The prop sets the fields' `defaultValue`s, and the fields stay uncontrolled.
- **Next animates.** A pointer moves to the action button and clicks it. Each value is typed character by character: the player writes the value through the native input setter and dispatches an `input` event. The pointer then clicks Preview, pauses, and clicks Apply. This takes about 4–6 s. Under `prefers-reduced-motion`, values appear at once and the pointer stays still.
- **Advancing.** After `onApplied`, the player reloads the account and checks `expect`. If the check fails, the card says the account differs from the tour and offers **Continue anyway** or **Reset scenario**. An engine rejection shows the dialog's usual error and the step stays where it is.
- **Persistence.** `localStorage` holds `{tourId, accountId, step}`, and a reload resumes at that step. Exit clears it and leaves the account in place. Reset opens a fresh account, then deletes the old one (`DELETE /accounts/{id}`), so a failure leaves the old one in place. If the tour account is missing, for example after a workspace reset, the player offers to restart.
- **Accessibility.** The card is a non-modal dialog, and focus moves to it on each step. Esc exits and Enter triggers Next. Step text is announced in a polite live region.

## 3. Engine and API

- `seed::TOURS` holds the tour documents through `include_str!`. They are not stored in SQLite.
- New routes (router, `api/openapi.json`, typed client):
  - `GET /tours`: id, title, summary, order, step count.
  - `GET /tours/{id}`: the full document.
  - `POST /tours/{id}/accounts`: opens the seed through the same path as `Service::seed`, which this work extracts into a shared helper. The label is `Tour · {title} · {n}`. If any setup action fails, nothing is stored. Returns the account record.
  - `DELETE /accounts/{id}`: requires the account's current `revision`. Removes the account, its postings, snapshot and previews in one transaction. A missing `If-Match` gets `428`, a stale revision gets `412 revision_conflict` (as apply does), and an unknown id gets `404`. It is general-purpose, but this release adds no delete button to the Accounts list.
- `Repo::delete_account(id, revision)` (SQLite). `Service::{list_tours, get_tour, open_tour_account, delete_account}`.
- Workspace reset removes tour accounts. Export and import treat them as ordinary accounts.

## 4. Scenarios

All three tours open live and stand at business date 2026-12-31 when the tour begins. Figures in `expect` come from running the tour against the engine in the native test and are pinned there. This spec quotes none.

1. **Back-value a deposit** (tiered savings):
   1. The overview shows positions.
   2. Post a deposit valued 2026-12-18, inside the 15-day back-value window.
   3. The preview shows the replay window, per-date adjustments and the frozen postings that are kept.
   4. Apply.
   5. History opens on the adjustment group.
   6. The resulting balance, with a pointer to Terms.
2. **Change a live mortgage's future** (Calendar Mortgage). Calendar Mortgage is used because only it has a calendar, which step 8 needs:
   1. The overview shows today's positions and the next instalment.
   2. History shows the past instalments, posted and frozen.
   3. A forecast projects from today on isolated state. A forecast is preview-only: the dialog has no apply.
   4. Fix one future instalment and solve. The rest re-solve and the past stays unchanged.
   5. Preview a payment holiday: one future instalment fixed at zero, then a re-solve.
   6. Extend maturity with a `date` action on `end_date`.
   7. Compare baseline with scenario: payment, total interest, payoff date.
   8. Show the calendar-shifted instalment.
3. **Payment waterfall and a fee waiver** (revolving card):
   1. The overview shows the balance buckets.
   2. Attach a late-fee waiver, dated from today and before the next due date.
   3. Advance past the due date. No late fee posts.
   4. Compare with the seeded twin, which was charged the fee.
   5. Post a payment.
   6. History shows the triggered child postings by bucket.
   7. Wrap-up: purchase interest can't be traced in the ledger because of its grace-period waiver.

The tour reads the twin and never changes it.

**Engine assumptions** (the mortgage tour). transaction-rules 0.4.0 lets a live account solve, fix and forecast future instalments while past instalments stay frozen. A future instalment can be fixed at zero. The slice 2 plan's first mortgage task checks both against the published 0.4.0 API and adjusts the steps.

## 5. Testing

- **Native** (`engine/src/tests/tours.rs`):
  - Each tour opens through `open_tour_account`, runs every action step through preview and apply, and checks each `expect` against the reloaded account.
  - Document validation: the revision exists, action kinds are known, `screen` is known, and `expect` names only positions and transaction types the Account Type declares.
  - `DELETE`: removes the account and its rows, returns `412` on a stale revision and `404` on an unknown id, and leaves other accounts unchanged.
  - Router tests for the tour routes, including a failing setup action that stores nothing.
- **Playwright** (`e2e/tour.spec.ts`). Chromium gates the deploy, and Firefox and WebKit run in the side workflow.
  - Each tour runs end to end with Next only, under reduced motion.
  - One step is done by hand through the prefilled dialog.
  - Wrong values bring up the mismatch notice, and Reset opens a fresh account.
  - A reload mid-tour resumes at the same step.
  - Exit keeps the account.
  - Keyboard only: Tab, Enter and Esc work.
  - At 375 px the card docks and the anchor stays visible.

## Delivery

1. **Slice 1:** the player, the tour routes, `DELETE /accounts/{id}`, and the tiered-savings tour. It does not depend on the live switch.
2. **Slice 2:** the mortgage and card tours, after the switch to live accounts on transaction-rules 0.4.0.

Each slice is verified in the browser, pushed to main and checked on the deployed Pages site. PLAN.md's walkthrough section links here and records each slice when it ships. INFORMATION-ARCHITECTURE.md gets a short Guided tour paragraph.

## Out of scope

- Presenter mode.
- The Product Studio tour.
- A delete button on the Accounts list.
- Tour authoring in the UI.
- Localization.
