# E2E dispositions

## e2e/every-account-type.spec.ts (deleted)
- every bundled Account Type is covered → moved to engine/src/tests/every_account_type.rs::there_are_at_least_21_bundled_account_types
- every bundled Account Type is created in Product Studio and opens an account → moved to engine/src/tests/every_account_type.rs::every_bundled_account_type_is_published_as_a_new_lineage_and_opens_an_account (publish and open through the REST router, drafts being client-side only) and src/lib/bundled-fixtures.test.ts (Studio JSON paste/validate, draft store upgrade, assembly with bound calendars and the publish request, for every bundle); the Schedules bind/create-calendar UI stays covered by e2e/studio.spec.ts "a calendar made in a draft is published with it as revision 1" and e2e/studio-bind.spec.ts
# Test pyramid dispositions

## e2e/unsaved-guard.spec.ts (11 -> 2)

- a sidebar link leaves a draft with edits without asking, and the draft is kept → merged into "leaving a draft by every route asks nothing and keeps its edits"
- Back and Forward leave a draft with edits without asking, and it is kept → merged into "leaving a draft by every route asks nothing and keeps its edits"
- clean drafts and pages ask nothing → merged into "leaving a draft by every route asks nothing and keeps its edits"
- a new Account Type with a name is kept and found again in the catalog → merged into "leaving a draft by every route asks nothing and keeps its edits"
- a holiday changed in a draft is kept when the draft is left and opened again → merged into "leaving a draft by every route asks nothing and keeps its edits"
- a changed rate is kept when the draft is left, and publishing it asks nothing and removes the draft → merged into "leaving a draft by every route asks nothing and keeps its edits" (publish-removes-draft also asserted by src/lib/studio-publish.test.ts::a success removes the draft)
- an edit moves from one section to another and back without being lost → merged into "leaving a draft by every route asks nothing and keeps its edits"
- reloading a draft with edits raises no browser warning and keeps the edit → merged into "leaving a draft by every route asks nothing and keeps its edits"
- a page going into the back-forward cache leaves nothing to warn about, so restoring can reload it → kept
- two Backs at once end on an earlier page without a question, and the draft is kept → merged into "leaving a draft by every route asks nothing and keeps its edits"
- a link then Back straight away ends on the draft, with the edit, and asks nothing → merged into "leaving a draft by every route asks nothing and keeps its edits"
# Test pyramid: e2e dispositions

Class C (rendering only) tests are left unchanged for the component-test harness (coordinator, 2026-12-17).

## e2e/account-chart.spec.ts (10 → 8)
- the overview shows no chart, no skeleton and asks for none → merged into "the overview shows no chart, no skeleton and asks for none; ?charts=1 turns them on for later pages too, and ?charts=0 off again"
- ?charts=1 turns them on for later pages too, and ?charts=0 off again → merged into "the overview shows no chart, no skeleton and asks for none; ?charts=1 turns them on for later pages too, and ?charts=0 off again" (URL and storage logic also in src/lib/features.test.ts)
- a mortgage chart shows its past and projection, and clicks jump to the evidence → kept
- a card chart ends today and has a limit → left for component test; its engine part added as engine/src/tests/chart.rs::the_seeded_card_chart_ends_at_the_business_date_with_its_limit (summary wording: src/lib/chart.test.ts::the summary stops after the business date without projected points)
- the table lists every point → left for component test
- at 375 px the chart fits → merged into "at 375 px the chart fits, and reduced motion leaves no transitions on it"
- a forecast chart shows values without jumping, and an open-ended forecast has none → left for component test; its engine part added as engine/src/tests/chart.rs::an_open_ended_forecast_chart_is_its_opening_point_alone (TS: src/lib/chart.test.ts::a forecast account has no ledger or schedule to jump to, ::a chart needs two points to draw)
- a live chart points at what it leads to → left for component test (target logic: src/lib/chart.test.ts::posted points open the ledger for their period and projected points the schedule)
- reduced motion leaves no transitions on the chart → merged into "at 375 px the chart fits, and reduced motion leaves no transitions on it"
- the chart is one labelled group and announces the active point in a persistent live region → left for component test

## e2e/workspace.spec.ts (6 → 2)
- resetting the workspace restores the demo accounts → merged into "resetting the workspace restores the demo accounts, and exporting and importing restores the workspace"
- exporting and importing restores the workspace → merged into "resetting the workspace restores the demo accounts, and exporting and importing restores the workspace"
- cancelling a reset keeps the workspace → merged into "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing"
- importing a file that is not a workspace shows the error in the dialog and changes nothing → moved to engine/src/tests/service.rs::a_document_of_another_format_is_refused_as_not_a_workspace_export (the `{"format":"other"}` file) and src/lib/workspace-file.test.ts::a file that is not JSON is not a workspace export (the `not json` file); the dialog showing an import error and Cancel closing it stay in "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing"
- importing an export from an earlier release is refused with the reason and changes nothing → merged into "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing" (engine side: engine/src/tests/service.rs::importing_a_0_3_1_export_is_refused)
- every state-changing workspace and opening action opens a dialog → merged into "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing"

## e2e/intro.spec.ts (13 → 11)
- the intro plays on a first visit and stays closed after Esc → kept (autoplay rules: src/lib/intro.test.ts)
- Next walks all six scenes and Replay starts again → left for component test (headlines and credit: src/components/intro/intro-content.test.ts::headlines and credit)
- a tour card hands off to the guided tour → kept
- a concept page starts its own tour → left for component test
- the top bar replays the intro → left for component test
- keyboard: focus stays in the intro and arrows change scenes → merged into "keyboard: focus stays in the intro, arrows change scenes, and Esc still closes it after the focused control goes away"
- Esc still closes the intro after the focused control goes away → merged into "keyboard: focus stays in the intro, arrows change scenes, and Esc still closes it after the focused control goes away"
- a scene taller than a short screen scrolls from its top → merged into "on a short screen the next scene starts at its top after scrolling, and a tall scene scrolls from its top"
- the next scene starts at its top after scrolling → merged into "on a short screen the next scene starts at its top after scrolling, and a tall scene scrolls from its top"
- starting the tour from a draft with edits asks nothing and keeps the draft → kept
- reduced motion: nothing advances on its own → kept; now on Playwright's fake clock run 30 s instead of a 10 s real wait (the first scene lasts 21 s, so the old wait could not see an advance; see evidence)
- sound is fetched only when it is turned on → kept
- every scene fits 375 px → kept

## e2e/terms.spec.ts (1 → 1)
- the Terms tab has headed sections and rules grouped by kind with counts → left for component test

## e2e/calendar-layout.spec.ts (2 → 1)
- a holiday in the month grid is marked and named, unlike an ordinary day → merged into "at medium width a holiday in the month grid is marked and named, and the Holidays table sits beside or below the month and shows its dates"
- at medium width the Holidays table sits beside or below the month and shows its dates → merged into "at medium width a holiday in the month grid is marked and named, and the Holidays table sits beside or below the month and shows its dates"

## e2e/catalog.spec.ts (file deleted)
- each catalog account opens on its catalog outcome → deleted, covered by engine/src/tests/catalog/mod.rs::every_bundle_seeds_its_expected_outcome (the 17 position figures), engine/src/tests/catalog/mod.rs::every_instalment_account_leads_with_its_next_payment (new: the next payment, date and label each instalment account's list row and overview lead with), engine/src/tests/catalog/mod.rs::every_seeded_figure_is_featured_on_its_overview (new: each figure's position is on the overview) and engine/src/tests/catalog/mod.rs::a_paid_off_loan_has_no_open_instalment_to_lead_with (new); the overview UI wiring rests on e2e/smoke.spec.ts "lists the seeded demo accounts, each mortgage leading with its next payment" (Fixed Mortgage list row and overview) and the mortgage tests in e2e/presentation.spec.ts. The figures are pinned in Rust by the tests named above.

## e2e/catalog-opening.spec.ts (file deleted)
- a new balloon mortgage opens with its balloon as the fixed last instalment → deleted, figures covered by engine/src/tests/fixed_positions.rs::a_balloon_mortgage_opened_from_its_form_fixes_the_default_balloon_as_the_last_instalment (new: same form, 65 instalments, first 2025-02-28 6944.60 not fixed, last 2030-06-28 150000 fixed); the default field value and "Page 1 of 4" are kept in presentation.spec.ts "catalog openings prefill their negotiated defaults"
- a new revolving credit facility bills its negotiated interest and commitment fee → deleted, covered by engine/src/tests/catalog/opening.rs::a_facility_opened_with_the_negotiated_defaults_bills_its_interest_and_commitment_fee (new: the same form with the default rate 3.65 and fee 0.365, run through 2027-03-01: 2500.00, 672.00, 400000); the default field values are kept in presentation.spec.ts "catalog openings prefill their negotiated defaults".

## e2e/seed-coverage.spec.ts (file deleted)
- credit-card shows a posting of every transaction type → deleted, covered by engine/src/tests/coverage.rs::credit_card (every transaction type of the account has 2026 postings) and engine/src/tests/coverage.rs::every_bundled_presentation_labels_each_stored_transaction_type (new: the label the ledger shows exists)
- 01-everyday-checking shows a posting of every transaction type → deleted, covered by engine/src/tests/coverage.rs::everyday_checking and engine/src/tests/coverage.rs::every_bundled_presentation_labels_each_stored_transaction_type

## e2e/seed-timing.spec.ts (file deleted)
- first load seeds the demo workspace → deleted, not moved: it skips itself unless SEED_TIMING=1, so it never runs in any gate (it prints a timing and asserts only that the page loads, which every other spec does). It stays in git history.

## e2e/smoke.spec.ts
- lists the seeded demo accounts → merged into "lists the seeded demo accounts, each mortgage leading with its next payment"
- live mortgages list their next payment, not a paid-off balance → merged into "lists the seeded demo accounts, each mortgage leading with its next payment" (figures also in engine/src/tests/catalog/mod.rs::every_instalment_account_leads_with_its_next_payment; the Tracker Mortgage row's 2,463.01 is dropped from the browser)
- a forecast mortgage lists its first payment → merged into "lists the seeded demo accounts, each mortgage leading with its next payment"
- a live mortgage leads its overview with its next payment → merged into "lists the seeded demo accounts, each mortgage leading with its next payment"
- a forecast mortgage leads its overview with its first payment → deleted, covered by engine/src/tests/catalog/mod.rs::every_instalment_account_leads_with_its_next_payment (fixed-mortgage-forecast row) and the merged smoke test (the live overview and the forecast overview render through the same summaryInstalment in configured-accounts.tsx)
- a backdated deposit and a day end on savings survive a reload → kept
- a saved mortgage scenario and an account override survive a reload → kept
- a mortgage opens from its loan amount and term → kept
- mode and currency keep what is chosen at the keyboard → kept
- a second tab is locked out until the first closes and it is reloaded → kept

## e2e/live-instalments.spec.ts
- a live mortgage leads with its next payment and shows posted instalments → merged into e2e/presentation.spec.ts "a live mortgage opens with its solved schedule under the Schedule section" (the Schedule section's Posted row and unposted next slot), with the row label in the merged smoke test; engine/src/tests/live_instalments.rs::a_seeded_live_mortgage_lists_its_posted_history_and_its_next_slot_unposted (new) pins the data
- re-solving a live mortgage offers only future instalments → kept
- a forecast on a live account compares today with the projection and changes nothing → kept
- the schedule address of an account without a schedule shows its default section → kept
- a live forecast cannot end on or before the business date → kept

## e2e/presentation.spec.ts
- a live mortgage opens with its solved schedule under the Schedule section → kept, with its live-mode opening-preview checks restored (no Regular payment row, first instalment non-zero, 2027-04-15 row) plus the Schedule-section wiring (header line and buttons, schedule cell, posted row); the schedule values are also pinned by engine/src/tests/live_instalments.rs::a_live_mortgage_opened_from_its_form_lists_its_solved_schedule_from_the_next_month (new)
- (new e2e) catalog openings prefill their negotiated defaults in e2e/presentation.spec.ts → holds the browser-only checks from catalog-opening.spec.ts: Balloon payment 150000, drawn rate 3.65, utilisation fee 0.365, "Page 1 of 4"
- (the other presentation tests are untouched)
