# Feedback

General observations from the user. Each entry becomes a task to do later; none of them has been actioned yet.

## 2026-12-17: Currency is repeated all over the UI

**Observation.** In the UI the currency code appears all over the place. Currency is a property of the account, and every amount on an account is in that currency, so there is no need to repeat it on every amount. The user hopes the database also stores the currency in one place, and that the repetition is only in the UI.

**Task (not started):**
- [ ] Check where the currency is stored in the engine and database: is it once per account (or Account Type), or on each posting, balance or amount?
- [ ] If it is stored per amount, plan how to move it to the account alone.
- [ ] UI: show the account's currency once, for example in the account header or next to the balance title. Show amounts without the code in tables, tiles, the ledger, schedules, dialogs and previews.
- [ ] Keep the code only where amounts in different currencies could appear side by side, such as the all-accounts list or comparisons between accounts.
- [ ] Update the tests that assert ISO-code amounts, for example `e2e/currency-display.spec.ts` and the money formatting unit tests.

## 2026-12-17: Product Studio should show details in a modal pop-up

**Observation.** In general, Product Studio should display details in a modal pop-up, not in a section below.

**Task (not started):**
- [ ] List every place in Product Studio where choosing an item opens its details in a section below the list.
- [ ] Prototype the modal pattern on one of them and agree it before changing the rest.
- [ ] Move the remaining details into the same modal, with one shared component.
- [ ] Decide how the modal works at phone width, and with the Studio tours, whose steps point at these details.
- [ ] Update the component tests and the Studio journeys that open details.

## 2026-12-17: Checkboxes are too large

**Observation.** The user doesn't like large checkboxes.

**Task (not started):**
- [ ] Find where checkboxes are drawn large, and which style sets their size.
- [ ] Use one smaller, standard checkbox size across the app.
- [ ] Keep the clickable area comfortable on a phone by making the label clickable too, not by enlarging the box.

## 2026-12-17: Positions are always currency amounts; only properties have data types

**Observation.** Positions can only be in the account's currency. Transactions manage them, so they cannot be edited. Properties can have different data types. The user hopes the problem is only in the UI.

**What the code does today (checked at c422f02, nothing changed):**
- The rules library stores a position as a name with a decimal balance. It has no unit or data type, and only transaction rules (credit, debit, set) move it.
- The unit is a display setting in the Account Type's presentation. Product Studio offers the same Unit list (currency, rate, percent, number, years, months, days) for positions and for properties.
- One bundled position is not money: `withdrew_this_month` in the Goal Saver type (`engine/fixtures/catalog/04-goal-saver.json`) has the unit `number`. It is a flag that decides whether the bonus interest is paid.
- The library holds every property as a decimal, with dates in a separate list. A property's "type" is also only its display unit.

**Task (not started):**
- [ ] Product Studio: remove the Unit choice from positions, and always show them as currency amounts.
- [ ] Presentation: stop accepting a unit on a position, and decide how saved types that have one are read.
- [ ] Goal Saver: decide how to model `withdrew_this_month`, since it is a flag and not a currency amount.
- [ ] Properties: decide which data types they need, and whether a display unit is enough or the engine must check the type.
- [ ] Check that no screen lets a user edit a position's value directly.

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

**Task (not started):**
- [ ] Show formulas in table rows as short, read-only text or chips, with no editing buttons.
- [ ] Edit formulas at full width in the details modal (see "Product Studio should show details in a modal pop-up" above; do the two together).
- [ ] Apply this to Schedule types and Constraints, and keep formula editors out of table cells from then on.
- [ ] Show each error once per field.
- [ ] Give the Frequency choice enough width for its longest option.
- [ ] Move the tour anchors for "Every" and "Starts" to wherever the editors end up, and update the component tests.
