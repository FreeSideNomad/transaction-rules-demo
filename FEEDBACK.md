# Feedback

General observations from the user. Each entry becomes a task to do later. An entry that has shipped says so under its task list.

## 2026-12-17: Currency is repeated all over the UI

**Observation.** In the UI the currency code appears all over the place. Currency is a property of the account, and every amount on an account is in that currency, so there is no need to repeat it on every amount. The user hopes the database also stores the currency in one place, and that the repetition is only in the UI.

**Task:**
- [x] Check where the currency is stored in the engine and database: is it once per account (or Account Type), or on each posting, balance or amount?
  - Found: once per account (`StoredAccount.currency` in `engine/src/accounts.rs`); no posting, balance or amount stores it.
- [ ] If it is stored per amount, plan how to move it to the account alone.
  - Not needed: it is not stored per amount.
- [x] UI: show the account's currency once, for example in the account header or next to the balance title. Show amounts without the code in tables, tiles, the ledger, schedules, dialogs and previews.
- [x] Keep the code only where amounts in different currencies could appear side by side, such as the all-accounts list or comparisons between accounts.
- [x] Update the tests that assert ISO-code amounts, for example `e2e/currency-display.spec.ts` and the money formatting unit tests.

Done in f0a7293 (with 9f6057e).

## 2026-12-17: Product Studio should show details in a modal pop-up

**Observation.** In general, Product Studio should display details in a modal pop-up, not in a section below.

**Task:**
- [x] List every place in Product Studio where choosing an item opens its details in a section below the list.
- [ ] Prototype the modal pattern on one of them and agree it before changing the rest.
  - Not done as a separate step: the controller session decided on one shared modal for all of them, so it was built directly.
- [x] Move the remaining details into the same modal, with one shared component.
- [x] Decide how the modal works at phone width, and with the Studio tours, whose steps point at these details.
  - Decided: a sheet from the bottom under 900 px; a tour opens the details, fills them and closes them again.
- [x] Update the component tests and the Studio journeys that open details.

Done in 096f87b (with 9f6057e).

## 2026-12-17: Checkboxes are too large

**Observation.** The user doesn't like large checkboxes.

**Task:**
- [x] Find where checkboxes are drawn large, and which style sets their size.
- [x] Use one smaller, standard checkbox size across the app.
- [x] Keep the clickable area comfortable on a phone by making the label clickable too, not by enlarging the box.

Done in 7f24f4d.

## 2026-12-17: Positions are always currency amounts; only properties have data types

**Observation.** Positions can only be in the account's currency. Transactions manage them, so they cannot be edited. Properties can have different data types. The user hopes the problem is only in the UI.

**What the code does today (checked at c422f02, nothing changed):**
- The rules library stores a position as a name with a decimal balance. It has no unit or data type, and only transaction rules (credit, debit, set) move it.
- The unit is a display setting in the Account Type's presentation. Product Studio offers the same Unit list (currency, rate, percent, number, years, months, days) for positions and for properties.
- One bundled position is not money: `withdrew_this_month` in the Goal Saver type (`engine/fixtures/catalog/04-goal-saver.json`) has the unit `number`. It is a flag that decides whether the bonus interest is paid.
- The library holds every property as a decimal, with dates in a separate list. A property's "type" is also only its display unit.

**Task:**
- [x] Product Studio: remove the Unit choice from positions, and always show them as currency amounts.
- [x] Presentation: stop accepting a unit on a position, and decide how saved types that have one are read.
  - Decided: a unit on a position in a saved type is read and dropped, never refused, and is not written back.
- [ ] Goal Saver: decide how to model `withdrew_this_month`, since it is a flag and not a currency amount.
  - Not done: `withdrew_this_month` stays an engine position and is shown as an amount. It is not a featured position, so the overview and the accounts list do not show it. Recorded as a known gap in `PLAN.md`.
- [ ] Properties: decide which data types they need, and whether a display unit is enough or the engine must check the type.
  - Not done: a property's type stays a display unit. Recorded as a known gap in `PLAN.md`.
- [x] Check that no screen lets a user edit a position's value directly.
  - Found none: account actions are post, advance, forecast, solve, property, date and override; the opening form asks for properties, dates and an opening transaction.

Done in 1e5c34a.

## 2026-12-17: Formula editors are squashed inside inline tables

**Observation.** Formula editors need space. They can't be squeezed into the cells of an inline table. The user sent a screenshot of the Schedule types table in Product Studio, calling it a mess.

**What the screenshot shows:**
- The "Every" editor's buttons run into the "Starts" column: "Insert" is drawn over "Show as text" on one row and is hidden behind "Show as chips" on the other.
- The formula `account.start_date days` is cut off at the edge of its cell.
- The same syntax error appears twice under one field.
- The Frequency choice is cut off ("Month e").

**What the code does today (read at 6f21fa9, nothing changed):**
- Two tables put formula editors in their cells: Schedule types (`src/components/studio/sections/schedules.tsx`, "Every" at 12% width and "Starts" at 20%) and Constraints (`src/components/studio/sections/instalment.tsx`, "Rule" at 45%).
- The error probably repeats because `src/components/studio/expression-field.tsx` shows its own check result and then a `DiagnosticBadge` for the same field.
- Schedule types already has a Details panel with the same fields, so the row could be read-only.

**Task:**
- [x] Show formulas in table rows as short, read-only text or chips, with no editing buttons.
- [x] Edit formulas at full width in the details modal (see "Product Studio should show details in a modal pop-up" above; do the two together).
- [x] Apply this to Schedule types and Constraints, and keep formula editors out of table cells from then on.
- [x] Show each error once per field.
- [x] Give the Frequency choice enough width for its longest option.
- [x] Move the tour anchors for "Every" and "Starts" to wherever the editors end up, and update the component tests.

Done in 096f87b (with 9f6057e).
