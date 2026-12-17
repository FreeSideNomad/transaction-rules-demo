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
