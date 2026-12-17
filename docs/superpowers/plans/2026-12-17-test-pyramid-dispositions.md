# E2E dispositions

## e2e/every-account-type.spec.ts (deleted)
- every bundled Account Type is covered → moved to engine/src/tests/every_account_type.rs::there_are_at_least_21_bundled_account_types
- every bundled Account Type is created in Product Studio and opens an account → moved to engine/src/tests/every_account_type.rs::every_bundled_account_type_is_published_as_a_new_lineage_and_opens_an_account (publish and open through the REST router, drafts being client-side only) and src/lib/bundled-fixtures.test.ts (Studio JSON paste/validate, draft store upgrade, assembly with bound calendars and the publish request, for every bundle); the Schedules bind/create-calendar UI stays covered by e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its draft creates the studio_us calendar) and e2e/studio-bind.spec.ts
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

## e2e/account-chart.spec.ts (10 → 3)
- the overview shows no chart, no skeleton and asks for none → merged into "the overview shows no chart, no skeleton and asks for none; ?charts=1 turns them on for later pages too, and ?charts=0 off again"
- ?charts=1 turns them on for later pages too, and ?charts=0 off again → merged into "the overview shows no chart, no skeleton and asks for none; ?charts=1 turns them on for later pages too, and ?charts=0 off again" (URL and storage logic also in src/lib/features.test.ts)
- a mortgage chart shows its past and projection, and clicks jump to the evidence → kept, retitled "a mortgage chart shows its past and projection, clicks jump to the evidence, and a forecast chart does not jump" (receives the forecast chart's real-click step)
- a card chart ends today and has a limit → component test src/components/account-chart.test.tsx::a card chart ends today and has a limit; its engine part added as engine/src/tests/chart.rs::the_seeded_card_chart_ends_at_the_business_date_with_its_limit (summary wording: src/lib/chart.test.ts::the summary stops after the business date without projected points)
- the table lists every point → component test src/components/account-chart.test.tsx::the table lists every point
- at 375 px the chart fits → merged into "at 375 px the chart fits, and reduced motion leaves no transitions on it"
- a forecast chart shows values without jumping, and an open-ended forecast has none → component test src/components/account-chart.test.tsx::a forecast chart shows values without jumping, and an open-ended forecast has none (the keys, the click event and the page without a chart); the real mouse click at the middle of the drawn chart moved as a step into "a mortgage chart shows its past and projection, clicks jump to the evidence, and a forecast chart does not jump"; its engine part added as engine/src/tests/chart.rs::an_open_ended_forecast_chart_is_its_opening_point_alone (TS: src/lib/chart.test.ts::a forecast account has no ledger or schedule to jump to, ::a chart needs two points to draw)
- a live chart points at what it leads to → component test src/components/account-chart.test.tsx::a live chart points at what it leads to (target logic: src/lib/chart.test.ts::posted points open the ledger for their period and projected points the schedule)
- reduced motion leaves no transitions on the chart → merged into "at 375 px the chart fits, and reduced motion leaves no transitions on it"
- the chart is one labelled group and announces the active point in a persistent live region → component test src/components/account-chart.test.tsx::the chart is one labelled group and announces the active point in a persistent live region

## e2e/workspace.spec.ts (6 → 2)
- resetting the workspace restores the demo accounts → merged into "resetting the workspace restores the demo accounts, and exporting and importing restores the workspace"
- exporting and importing restores the workspace → merged into "resetting the workspace restores the demo accounts, and exporting and importing restores the workspace"
- cancelling a reset keeps the workspace → merged into "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing"
- importing a file that is not a workspace shows the error in the dialog and changes nothing → moved to engine/src/tests/service.rs::a_document_of_another_format_is_refused_as_not_a_workspace_export (the `{"format":"other"}` file) and src/lib/workspace-file.test.ts::a file that is not JSON is not a workspace export (the `not json` file); the dialog showing an import error and Cancel closing it stay in "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing"
- importing an export from an earlier release is refused with the reason and changes nothing → merged into "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing" (engine side: engine/src/tests/service.rs::importing_a_0_3_1_export_is_refused)
- every state-changing workspace and opening action opens a dialog → merged into "every state-changing workspace and opening action opens a dialog, and cancelling or a refused import changes nothing"

## e2e/intro.spec.ts (13 → 8)
- the intro plays on a first visit and stays closed after Esc → kept (autoplay rules: src/lib/intro.test.ts)
- Next walks all six scenes and Replay starts again → component test src/components/intro/intro-host.test.tsx::Next walks all six scenes and Replay starts again (headlines and credit: src/components/intro/intro-content.test.ts::headlines and credit)
- a tour card hands off to the guided tour → kept
- a concept page starts its own tour → component test src/components/intro/intro-host.test.tsx::a concept page starts its own tour (the tour's account request and the card's "1 of 8"; the real hand-off across a reload stays in "a tour card hands off to the guided tour")
- the top bar replays the intro → component test src/components/intro/intro-host.test.tsx::the top bar replays the intro (the replay event); the top bar's Intro button itself moved as a step into "the intro plays on a first visit and stays closed after Esc"
- keyboard: focus stays in the intro and arrows change scenes → merged into "keyboard: focus stays in the intro, arrows change scenes, and Esc still closes it after the focused control goes away"
- Esc still closes the intro after the focused control goes away → merged into "keyboard: focus stays in the intro, arrows change scenes, and Esc still closes it after the focused control goes away"
- a scene taller than a short screen scrolls from its top → merged into "on a short screen the next scene starts at its top after scrolling, and a tall scene scrolls from its top"
- the next scene starts at its top after scrolling → merged into "on a short screen the next scene starts at its top after scrolling, and a tall scene scrolls from its top"
- starting the tour from a draft with edits asks nothing and keeps the draft → kept
- reduced motion: nothing advances on its own → kept; now on Playwright's fake clock run 30 s instead of a 10 s real wait (the first scene lasts 21 s, so the old wait could not see an advance; see evidence)
- sound is fetched only when it is turned on → kept
- every scene fits 375 px → kept

## e2e/terms.spec.ts (1 → 1)
- the Terms tab has headed sections and rules grouped by kind with counts → superseded, see below (moved to src/components/terms.test.tsx)

## e2e/calendar-layout.spec.ts (2 → 1; the remaining test stays e2e: month-grid and Holidays table geometry, computed background colour and scroll width at 800 px are layout, with no class C test left to port)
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
- re-solving a live mortgage offers only future instalments → superseded, see the later live-instalments section (component test src/components/account-dialogs.test.tsx)
- a forecast on a live account compares today with the projection and changes nothing → kept (later merged into a journey by Task 6b/6c; see its entry below)
- the schedule address of an account without a schedule shows its default section → superseded, see the later live-instalments section (component test src/components/account-dialogs.test.tsx)
- a live forecast cannot end on or before the business date → superseded, see the later live-instalments section (component test src/components/account-dialogs.test.tsx)

## e2e/presentation.spec.ts
- a live mortgage opens with its solved schedule under the Schedule section → kept, with its live-mode opening-preview checks restored (no Regular payment row, first instalment non-zero, 2027-04-15 row) plus the Schedule-section wiring (header line and buttons, schedule cell, posted row); the schedule values are also pinned by engine/src/tests/live_instalments.rs::a_live_mortgage_opened_from_its_form_lists_its_solved_schedule_from_the_next_month (new) (later merged into a journey by Task 6b/6c; see its entry below)
- (new e2e) catalog openings prefill their negotiated defaults in e2e/presentation.spec.ts → holds the browser-only checks from catalog-opening.spec.ts: Balloon payment 150000, drawn rate 3.65, utilisation fee 0.365, "Page 1 of 4"
- (the other presentation tests are untouched)
# Test pyramid: dispositions

## Task 4: tour dedupe

New journeys (titles as they are now):
- J1 = "the deposit tour plays end to end with Next and the keyboard, and a reload resumes it"
- J2 = "a visitor walks the deposit tour by hand, different values offer a reset, and Escape exits keeping the account"
- J3 = "Exit while a step plays leaves nothing behind, and a workspace reset mid-tour says the account is gone"
- JM = "the mortgage tour plays with Next, resumes on its schedule step after a reload, and prefills the payment holiday"
- JC = "the card tour plays with Next and prefills the late-fee waiver"
- S1 = "Simple Savings plays end to end with Next: featured order, a reload mid-publish, the refusal, then a reset keeps the product"
- S2 = "a visitor builds the first steps by hand and from the keyboard, a reload resumes, and Next brings them back to the draft"

Not every assertion is kept exactly as it was. In JM and JC, the by-hand payment-holiday and waiver steps now check the prefill and preview by hand, then close the dialog and let Next play the step: applying them by hand is no longer done, and applying from a dialog by hand is covered by J2's deposit. In J1, two steps are played with Enter instead of the Next button (both call the same `onNext`).

Unit tests added: `src/lib/tour.test.ts::what an applied action does to the step > *` (3) and `src/lib/tour.test.ts::a build step moving on by itself > *` (4), on `appliedOutcome`, `buildState` and `buildStepMove`, extracted unchanged from `tour-provider.tsx`.

### e2e/tour.spec.ts
- the account screen carries tour anchors → component test src/components/account-anchors.test.tsx::the account screen carries tour anchors (same six anchors and the deposit dialog's three, on the engine's fixture of a live tiered-savings account; the e2e used the seeded account, the component test a freshly opened one of the same type)
- a visitor starts a tour and walks it by hand → merged into J2
- a reload resumes the tour and exit keeps the account → merged into J1 (reload resumes at 2 of 6) and J2 (exit, by Escape, keeps the account); Exit and Escape call the same `exit`
- different values bring up the mismatch notice and reset opens a fresh account → merged into J2; the decision itself also moved to src/lib/tour.test.ts::what an applied action does to the step > the values the tour asks for move the step on; different values bring up the mismatch notice
- at 375 px the card stays clear of the open action dialog → kept, in `test.describe('375 px')` (for Task 5)
- at 1280 px the card stays clear of the open action dialog → merged into J2 (J2 runs at the default 1280 × 720 and makes the same clearance check before Apply)
- after a played step the next anchor is scrolled into view → merged into J1 (J1 runs at 800 × 600 with reduced motion)
- a workspace reset mid-tour brings up the missing-account notice → merged into J3
- Next plays an action step through the real dialog → merged into J1
- the whole tour plays with Next alone → merged into J1 (spotlight checked on every step, Finish closes the card; step 2 is played with Enter, which runs the same `onNext`)
- exit while a step plays stops it and leaves no progress or posting behind → merged into J3
- the tour works from the keyboard → merged into J1 (Enter on Start, card focused, Enter plays Next) and J2 (Escape exits)
- at 375 px the card docks to the bottom and the anchor stays visible → kept, in `test.describe('375 px')`
- the mortgage tour plays with Next alone → merged into JM
- a visitor takes the payment holiday by hand through the prefilled dialog → merged into JM (prefill and preview by hand, then the dialog is closed and Next plays the step; applying from a dialog by hand is in J2)
- the card tour plays with Next alone → merged into JC
- a visitor adds the late-fee waiver by hand through the prefilled override form → merged into JC (same pattern as the payment holiday)
- the tour list offers every tour in order, account tours first → component test src/components/tour/tour-list.test.tsx::the tour list offers every tour in order, account tours first, which renders the engine's own GET /tours answer (src/test/fixtures/tours.json), so it checks the list keeps the order it is given (the order itself is engine/src/tests/tours.rs::tours_are_listed_in_order_and_found_by_id)
- a reload on the mortgage schedule step resumes there → merged into JM
- at 375 px the compare step keeps its anchor visible above the docked card → kept, in `test.describe('375 px')`
- an unrelated write on the forecast step leaves the tour there and Next still plays the forecast → moved to src/lib/tour.test.ts::what an applied action does to the step > an unrelated write on a forecast step leaves the step there with no notice (also src/lib/tour.test.ts::completesOnApply > a preview-only step does not: an unrelated write must not advance it); "Next still plays the forecast" is in JM, step 3
- at 375 px the waterfall step leaves the ledger pager reachable above the docked card → kept, in `test.describe('375 px')`

### e2e/tour-list.spec.ts
Not changed.
- the tour list groups account and studio tours → component test src/components/tour/tour-list.test.tsx::the tour list groups account and studio tours. Its last step, that every row sits inside the card (`expectInside`, desktop width), is not ported: the kept phone test "both entry points keep their tours inside the card on a phone" makes the same check at 375 px
- the Studio catalog offers the studio tours and starting one opens its draft → component test src/components/tour/tour-list.test.tsx::the Studio catalog offers the studio tours and no account tour (the card, its studio tours, no account tour, no group headings); starting a tour from the catalog and the draft URL moved into the first steps of "Term Loan plays end to end with Next, its checkpoint waits for a valid draft, and Reset after the loan opens keeps the product" in e2e/studio-tour-loan.spec.ts, which now starts from the Studio catalog card instead of the accounts page (its other start, in the later reset step, still uses the accounts page)
- both entry points keep their tours inside the card on a phone → kept (375 px geometry, for Task 5)

### e2e/studio-tour.spec.ts
- the checklist ticks as the visitor types, and a wrong value keeps the step → merged into S2
- a reload mid-build resumes the same step on the same draft → merged into S2
- reset starts run 2 and removes run 1’s draft; exit keeps the draft → merged into S1 (its tail: run 2 is reset to run 3, run 2's draft is removed, Exit keeps run 3's draft)
- the card docks at 375 px and the spotlit table stays visible → kept, in `test.describe('375 px')`
- with reduced motion the ticks do not animate → kept (real reduced-motion media query)
- keyboard only: Enter plays Next and Escape exits → merged into S2

### e2e/studio-tour-savings.spec.ts
- Simple Savings plays end to end with Next only → merged into S1 (figures also pinned by engine/src/tests/studio_tours.rs::every_studio_tour_reaches_its_expected_figures). The account is checked at 15,032.97 after the refusal, not 15,033.97, because S1 first makes an accepted 1.00 withdrawal (from the next test)
- a build step typed by hand ticks and moves on → merged into S2
- after publishing: Back stays shut, a reload mid-publish resumes, and only the refusal ends the tour → merged into S1, with the by-hand refusal as before (Preview on the prefilled 20000, `dialog:error` shows "Insufficient funds", the tour ends). S1 then restores the run's progress on the refusal step and lets Finish play the refusal, which was the end-to-end test's ending
- Next puts featured positions back in order → merged into S1, step 11 (the repair plan is also src/lib/studio-pieces.test.ts::playback repairs a featured list with the right positions in the wrong order)
- Next goes back to the tour draft before it plays, and never edits another page → merged into S2 (on step 3 instead of 2)

### e2e/studio-tour-loan.spec.ts
Review follow-up: one journey is restored. It is the only e2e that builds an instalment product in the Studio, publishes it, opens it and checks the figures, which guards against drift between the TS piece player and Rust `tours::fold`. JL = "Term Loan plays end to end with Next, its checkpoint waits for a valid draft, and Reset after the loan opens keeps the product".
- Term Loan plays end to end with Next only → merged into JL (the figures are also pinned by engine/src/tests/studio_tours.rs::every_studio_tour_reaches_its_expected_figures)
- a checkpoint waits for a valid draft → merged into JL; JL also presses Back to the finished checkpoint and checks that it stays there. The decision is also in src/lib/tour.test.ts::a build step moving on by itself > a checkpoint with every piece held waits for a valid draft
- Reset after the loan opens starts a fresh run and keeps the published product → merged into JL. After Finish, the run's saved progress from the last step is restored and the page reloaded, as a reload before Finish would leave it. Reset there starts run 2, and run 1's product is still listed.

### e2e/studio-play.spec.ts
- every kind of piece plays through the real Studio controls → kept
- a studio tour starts a draft, ticks its checklist from Next and moves on by itself → merged into S1 (the draft URL; step 2 played by Next moves on to 3 by itself, and the description is checked there)
- Back from an unfinished build step to a finished one stays there → moved to src/lib/tour.test.ts::a build step moving on by itself > Back to a finished step stays there: a complete step moves on only after it was seen waiting; in the browser, JL presses Back to a finished step (the checkpoint) and checks that it stays there

### e2e/studio-walkthrough.spec.ts
- the Studio tour path works through drivers and every anchor it names exists → deleted, covered by e2e/studio-drivers.spec.ts "the tour drivers perform a whole change through the Studio controls" (duplicate, openSection, setRateTier, setRuleAmount, validate, publish, openAccount, and the studio:duplicate/rate/rule/draft-state anchors) and "compare runs from the draft workspace and the form shows what was run" (compare, compare:form/through/diff); studio:new is in "a driver whose component is not on screen rejects naming itself", studio:open-account in e2e/studio-publish.spec.ts
- a calendar holiday is toggled by the tour, compared and published → kept (the only e2e for the toggleHoliday driver)

## e2e/studio-json.spec.ts (task 6a)
- JSON is read-only until advanced editing is switched on, and bad text cannot be applied → moved to src/components/studio/studio-json.test.tsx::JSON is read-only until advanced editing is switched on, and bad text cannot be applied (its logic: src/components/studio/sections/json-check.test.ts::text started before the draft changed cannot be applied over the change, src/components/studio/publish-gate.test.ts::one check serves the bar and the dialog)
- text typed just before a reload is still there afterwards → merged into "unapplied text survives a change of section and a reload, holds Publish back until it is reverted, and cannot be applied over a later change"
- a presentation the sections could not show is refused → moved to src/components/studio/studio-json.test.tsx::a presentation the sections could not show is refused (the pane's alert, Apply disabled and the heading still rendering; the check itself: src/components/studio/sections/json-check.test.ts::a presentation the sections could not show is refused)
- applying valid JSON edits the draft → merged into "applying valid JSON edits the draft: the presentation reaches the heading and the configuration the stored draft"
- the read-only revision view shows JSON without an Edit button → moved to src/components/studio/studio-json.test.tsx::the read-only revision view shows JSON without an Edit button
- a valid configuration applies and lands in the draft → merged into "applying valid JSON edits the draft: the presentation reaches the heading and the configuration the stored draft"
- the name of an edit draft cannot be changed from the JSON → moved to src/components/studio/sections/json-check.test.ts::the name of an edit draft cannot be changed from the JSON
- pasted calendars that differ from the chosen ones are refused → moved to src/components/studio/sections/json-check.test.ts::pasted calendars that differ from the chosen ones are refused, the same ones pass
- unapplied text survives a change of section and still holds Publish back → merged into "unapplied text survives a change of section and a reload, holds Publish back until it is reverted, and cannot be applied over a later change"
- a revision shows its calendars in the configuration JSON → moved to src/components/studio/studio-json.test.tsx::a revision shows its calendars in the configuration JSON
- a configuration without its name is refused → moved to src/components/studio/sections/json-check.test.ts::a configuration without its name is refused
- text started before the draft changed cannot be applied over the change → merged into "unapplied text survives a change of section and a reload, holds Publish back until it is reverted, and cannot be applied over a later change" (the live staleness guard; the rule also in src/components/studio/sections/json-check.test.ts::text started before the draft changed cannot be applied over the change)

## e2e/studio-workspace.spec.ts (task 6a)
- the legacy edit route opens a draft that survives reload → kept
- validation counts problems per section → merged into "validation counts problems per section, shows them at their field, and holds Publish back"
- a position that rules use cannot be deleted, and the menu says why → moved to src/components/studio/studio-workspace.test.tsx::a position that rules use cannot be deleted, and the menu says why (its logic: src/lib/configuration-rename.test.ts::usesOf lists what mentions a position, through rules and expressions, once each)
- a problem the engine reports is counted on its section and shown at its field → merged (the bar problem button, "1 problem" on the Overview nav, the field error and a visible Problems list are asserted; the bar count itself is not, as it stays at "1 problem" with a second problem) into "validation counts problems per section, shows them at their field, and holds Publish back"

## e2e/studio-publish.spec.ts (task 6a)
- publishing an edit lands on the new revision and removes the draft → kept
- the revision view keeps working with both published and section in the address → deleted, covered by src/components/studio/studio-routes.test.ts::a published notice rides in the query next to the section (the Published status itself stays asserted by "publishing an edit lands on the new revision and removes the draft")
- a stale base keeps the draft and offers rebasing → kept
- a draft whose base was removed can be kept as a new Account Type → kept
- Publish waits while the draft has problems and says why → merged into "validation counts problems per section, shows them at their field, and holds Publish back" (e2e/studio-workspace.spec.ts; the rule: src/components/studio/publish-gate.test.ts::one check serves the bar and the dialog)
- a calendar changed elsewhere stops publishing and can be reloaded from its latest revision → kept
- Keep refuses a name that only another draft uses → moved to src/lib/studio-drafts.test.ts::a name only another new or copied draft uses is in use, the draft's own and an edit draft's are not (KeepAsNewDialog now asks namesInUse; the "already exists" refusal in the dialog stays asserted by "a draft whose base was removed can be kept as a new Account Type")
- a new draft named like a published type cannot be published → moved to src/components/studio/studio-publish.test.tsx::a new draft named like a published type cannot be published (its logic: src/lib/studio-drafts.test.ts::a duplicate name must be a new, valid lineage)
- a draft being published is locked, also when reopened, and the page moves on when it finishes → merged into "a draft being published is locked, against a tour driver too and also when reopened, and the page moves on when it finishes"
- nothing changes a draft being published, whatever asks: a tour driver is refused → merged into "a draft being published is locked, against a tour driver too and also when reopened, and the page moves on when it finishes"
- a calendar cannot be bound into a draft that is being published → kept
- a failed publish shows the draft the outcome left, without the calendar edit that was published → kept
- a change that cannot be saved because the draft is gone is reported → kept

## e2e/configuration-editor.spec.ts (task 6a)
- a transaction type is added with a rule and appears in the JSON and the suggested note → moved to src/components/studio/configuration-editor.test.tsx::a transaction type is added with a rule and appears in the JSON and the suggested note (its logic: src/lib/configuration-note.test.ts::configuration note added, removed and changed, matched by name; src/lib/configuration-edit.test.ts::configuration edits addItem appends blank items and keeps unknown members)
- valid JSON with the wrong shape is refused with a problem and the sections still show the draft → moved to src/components/studio/configuration-editor.test.tsx::valid JSON with the wrong shape is refused with a problem and the sections still show the draft (the sections still showing the draft while bad text is pending; the check: src/components/studio/sections/json-check.test.ts::valid JSON with the wrong shape is refused before anything else is checked, src/lib/configuration-doc.test.ts::configurationProblem reports a type without rules)
- an expression is built from the Insert menu, validated, then broken → merged into "an unreachable server is named as such, the palette can be retried, and then an expression is built from the Insert menu, validated and broken"
- the palette and validation show why the server rejected the names → kept (a 422 with diagnostics mapped through the worker)
- an unreachable server is named as such, and the palette can be retried → merged into "an unreachable server is named as such, the palette can be retried, and then an expression is built from the Insert menu, validated and broken"
- renaming a position follows its rules, expressions and labels, publishes and opens an account → kept
- a refused rename names the problem and leaves the draft unchanged → moved to src/components/studio/configuration-editor.test.tsx::a refused rename names the problem and leaves the draft unchanged (alert, Escape cancels, JSON unchanged; the rule: src/lib/configuration-rename.test.ts::rename refusals leave the documents alone)
- names, replay minimums and settings are edited in Overview → moved to src/components/studio/configuration-editor.test.tsx::names, replay minimums and settings are edited in Overview (the commits from the cells, "Enter a whole number." and the row-menu Delete; the parsing: src/components/studio/sections/overview-values.test.ts::a whole-number setting takes digits, is removed when cleared, and refuses a minus sign or a fraction; the edits: src/lib/configuration-edit.test.ts::configuration edits replay minimums: set, delete, empty map removed and ::settings: set, null deletes, absent keeps)
- a property rename reaches the presentation labels → moved to src/lib/configuration-rename.test.ts::rename property renames its presentation label
- a name the engine refuses is counted on Overview and listed in the problems → moved to src/components/studio/configuration-editor.test.tsx::a name the engine refuses is counted on Overview and listed in the problems (engine: engine/src/tests/service.rs::a_duplicate_name_is_reported_and_expressions_are_skipped)
- a month-end interest schedule and a savings constraint publish and read back → kept
- a new Account Type is named in Overview and an existing one cannot be renamed → moved to src/components/studio/configuration-editor.test.tsx::a new Account Type is named in Overview and an existing one cannot be renamed
- renaming a transaction type follows the instalment and the presentation label without JSON → deleted, covered by src/lib/configuration-rename.test.ts::rename transaction type
- a trigger cycle, and a type that is frozen and internal, are counted and marked where they are fixed → moved to src/components/studio/configuration-editor.test.tsx::a trigger cycle, and a type that is frozen and internal, are counted and marked where they are fixed (engine: engine/src/tests/service.rs::schedules_kinds_and_cycles_are_checked)
- the header badge keeps the page-chrome style, not the Terms badge style → moved to src/components/studio/configuration-editor.test.tsx::the header badge keeps the page-chrome style, not the Terms badge style (the badge carries only the `badge` class, the one `.badge` rule in the stylesheets gives border-radius 5px and font-weight 740, read from the CSS; the computed style itself is asserted in e2e/studio-workspace.spec.ts "the legacy edit route opens a draft that survives reload")
- studio-publish "Publish waits while the draft has problems and says why" (extended on main with the page reason text and accessible description) → merged into studio-workspace "validation counts problems per section…", which now asserts both

## e2e/terms.spec.ts (file deleted)
- the Terms tab has headed sections and rules grouped by kind with counts → moved to src/components/terms.test.tsx::the Terms tab has headed sections and rules grouped by kind with counts (headings, counts, row total, Product badge, no " · ", the property row opening to its timeline) and src/components/terms.test.tsx::a property row draws its own disclosure marker in place of the hidden native one (the `summary::before` marker, which the test DOM cannot compute, checked in src/styles.css)

## e2e/studio-anchors.spec.ts (file deleted)
- a blank draft carries the anchors the tours build with → moved to src/components/studio/studio-anchors.test.tsx::a blank draft carries the anchors the tours build with
- the open account page and the action dialog carry their anchors → moved to src/components/account-anchors.test.tsx::the open account page carries its anchors (mode select, review, confirm, both Open account buttons, the move to the new account) and src/components/account-anchors.test.tsx::the action dialog carries its anchors (on the account that opening makes, from engine fixtures; also checks the engine's refusal text)
- an edit draft of a seeded type carries the row, panel and menu anchors → moved to src/components/studio/studio-anchors.test.tsx::an edit draft of a seeded type carries the row, panel and menu anchors
- Note (both files): the ports check headings and anchors with `toBeInTheDocument`/`toBeVisible` in a DOM with no stylesheet, where the e2e tests used Playwright's `toBeVisible`. An element hidden by CSS alone would pass the component test (see docs/testing.md, "No stylesheet applies").
## Task 6b: presentation, presentation-editor, action-dialog, currency-display, credit-card, live-instalments (38 → 18)
## Task 6b: presentation, presentation-editor, action-dialog, currency-display, credit-card, live-instalments (38 → 19)

Class C (rendering only, or logic read back through UI wiring such as an alert, a field value, an attribute or a disabled button) is left unchanged for the component-test harness. Kept D checks were folded into the journey that already passes through their screen (user rule, 2026-12-17); the separate D tests carry their reason as a comment above them.

Journeys after this task:
- MJ = "mortgages open from their forms in forecast and live mode with their schedules, catalog openings prefill their defaults, and a live mortgage forecasts and re-solves at the keyboard without changing" (e2e/presentation.spec.ts)
- SJ = "savings posts a deposit that survives a reload, sends a margin percentage as a fraction, a changed as-of date drops the preview, and an override type chosen at the keyboard drops it too" (e2e/presentation.spec.ts)
- EJ = "the mortgage recipe is edited through its JSON and without it, holds Publish back while the JSON or the engine finds a problem, and opens an account with the new form" (e2e/presentation-editor.spec.ts)
- CJ = "the revolving card shows its figures as right-aligned ISO-code amounts, takes a payment through a dialog that traps focus and shows a refusal, lists what the payment triggered, keeps it after a reload and runs day ends" (e2e/credit-card.spec.ts)

Earlier citations of "a live mortgage opens with its solved schedule under the Schedule section" and "catalog openings prefill their negotiated defaults" (Task 3, smoke, live-instalments, catalog-opening above) now point at MJ, which keeps every one of their checks.

### e2e/presentation.spec.ts (11 → 6)
- a mortgage opens from its loan amount and term with its labels and schedule → merged into MJ (first: the list search must find this account alone)
- a live mortgage opens with its solved schedule under the Schedule section → merged into MJ
- catalog openings prefill their negotiated defaults → merged into MJ
- savings shows its actions, ledger columns and filters without changing the totals → component tests src/components/account-ledger.test.tsx::savings shows its actions, ledger columns and filters without changing the totals (header actions, six column headers, Deposit and Daily interest cells, Show accruals and origin filters, totals unchanged, the empty message; filter logic stays in src/lib/ledger-view.test.ts) and ::the Terms tab of savings has its own and the account override actions (the Terms-tab buttons, split off); the fixture spans 2026-01-02 to 2026-01-12, so ledger pagination is left to src/lib/ledger-view.test.ts and PostingTable, not covered here; the focus a Terms-tab action hands back stays e2e (SJ, Cancel and Escape on Change margin); the accounts list row leading with `Balance` (src/main.tsx, no component test renders it) moved to the first step of SJ
- tracing a position shows the accruals that move it → component test src/components/account-ledger.test.tsx::tracing a position shows the accruals that move it (all assertions)
- a deposit posts through its own action and survives a reload → merged into SJ
- a percentage is sent as a fraction and a changed as-of date drops the preview → merged into SJ
- selects keep what is chosen at the keyboard while a preview is open → merged: the savings override half into SJ, the Fixed Mortgage re-solve half into MJ (opened by URL instead of from the list; Escape then closes the dialog); the selectOption comment is kept at both
- a type without instalment fixing re-solves without the fixes an account already has → moved to engine/src/tests/router.rs::a_type_without_instalment_fixing_still_takes_a_fix_and_a_solve_without_one_releases_it (publishing with `schedule.fixable: false` gives a display with fixing off; a fix through the API with If-Match; a solve with no fixes releases it; 201/200 statuses) and src/lib/instalments.test.ts::instalments > the fixes a Re-solve dialog starts with > * (`initialFixes`, extracted unchanged from account-action-dialog.tsx: such a type's dialog starts with no fixes); the dialog hiding its "Fix an instalment" button for such a type → component test src/components/account-dialogs.test.tsx::a type without instalment fixing offers no fixing when it re-solves (on an engine fixture of a forecast of a type published with fixing off, engine/src/tests/ui_fixtures.rs); the e2e test is deleted
- an unknown position is rejected with its path → deleted, covered by engine/src/tests/router.rs::a_document_with_problems_is_refused_with_diagnostics (POST /account-type-revisions with an unknown position: 422 `presentation_invalid`, diagnostics[0].path `/positions/nope`) and engine/src/presentation/tests.rs (`pair("/positions/balanse", "unknown_position")`); the worker's error mapping stays in e2e through CJ's refused payment and studio-publish
- an Account Type without a document opens and works with engine names → kept, separate: it needs an Account Type published without a presentation document, which no journey reaches

### e2e/presentation-editor.spec.ts (9 → 2)
- the mortgage revision reads without JSON → component test src/components/studio/presentation-editor.test.tsx::the mortgage revision reads without JSON (every assertion; the engine's describe is the stored fixture)
- the presentation JSON and the opening preview stay in step → merged into EJ (the JSON rename is now to "Mortgage principal", so the later table edit to "Mortgage amount" is still seen by the note; after the invalid JSON, Revert drops it)
- the mortgage recipe is edited without JSON and opens an account with the new form → merged into EJ
- a problem the engine finds is listed with its section and holds Publish back → merged into EJ (same draft and an unused added field: Problems button and list naming Opening form, the engine's message in the field's panel, Publish disabled with its title, the heading; the field is extra_months instead of field_1)
- a field id must be unique and not empty → component test src/components/studio/presentation-editor.test.tsx::a field id must be unique and not empty (every assertion, the alert texts and Escape included)
- savings labels and actions are edited without JSON → kept, separate: it starts from a Tiered savings draft, which no journey in this file passes through
- the mortgage configuration reads without JSON → component test src/components/studio/presentation-editor.test.tsx::the mortgage configuration reads without JSON (every assertion; the vocabulary of the rule's expression field is the engine fixture vocabulary-fixed-mortgage-v1.json)
- the pickers follow the draft while the configuration has problems → moved to src/lib/studio-describe-draft.test.ts::describeDraft > * (`describeDraft`, moved unchanged from hooks/use-draft.ts to src/lib/studio-describe.ts: a refused configuration still gives the sections the draft's names, extra_prop included) and the browser path folded into EJ (after the invalid presentation JSON is reverted: a configuration with a bad rule and an extra_prop property lists extra_prop in the Where values come from table, then the original configuration is put back)
- the balloon recipe edits its fixed instalment and an override step without JSON → component test src/components/studio/presentation-editor.test.tsx::the balloon recipe edits its fixed instalment and an override step without JSON (every assertion; the last one, an override without an id shown at its step, is answered by the engine's own refusal, validation-balloon-mortgage-v1-override-without-id-refused.json, made from the draft the controls build; the defaults are src/lib/override-template.test.ts)

### e2e/action-dialog.spec.ts (6 → 2)
- a payment posts through a dialog that traps focus and hands it back → merged into CJ (the payment there is previewed before Post)
- the summary reads the prefilled inputs before anything is typed → component test src/components/account-dialogs.test.tsx::the summary reads the prefilled inputs before anything is typed (all five assertions, on the seeded card's fixture; strings: src/lib/action-summary.test.ts); e2e deleted
- a rejected post shows its error inside the dialog → merged into CJ
- run day ends goes through a dialog that says what it will run → merged into CJ (Run without a preview)
- a deposit previews inside the dialog and an edit drops the preview → deleted, covered by SJ (same Deposit dialog: Preview shows the Deposit row, an amount edit drops the preview heading and its table, then Post closes it) and CJ (a primary button without a preview: Run day ends)
- every account action opens a dialog → component test src/components/account-dialogs.test.tsx::every account action opens a dialog (one fresh account of each distinct set of actions, header and Terms tab, each button opens its dialog and Escape closes it; the focus handed back stays e2e: CJ already checks it for Payment, and a step in CJ now checks it for Run day ends). The e2e file is deleted

### e2e/currency-display.spec.ts (5 → 0, file deleted)
- credit-card overview tiles show ISO-code amounts on one right-aligned line → merged into CJ
- a 15-digit negative amount stays on one line, also on a phone → merged into CJ (at its end, after the day ends)
- the accounts list right-aligns its amounts as tabular figures → merged into CJ (its first step)
- the credit-card history right-aligns amounts and shows no dollar sign → merged into CJ
- a 15-digit amount in the opening preview facts reflows instead of overflowing, also on a phone → merged into MJ (its last step, on a fresh opening review)

### e2e/credit-card.spec.ts (3 → 2)
- the revolving card opens with its figures, takes a payment and keeps it after a reload → merged into CJ
- a payment lists the postings it triggered, and each of them names the payment → merged into CJ (same payment of 100 on 2026-12-31)
- a late-fee waiver on one card shows up when it is compared with its twin → kept, separate: CJ pays the card and runs its day ends, which would change the January statement this compares with the untouched twin

### e2e/live-instalments.spec.ts (4 → 3)
- re-solving a live mortgage offers only future instalments → component test src/components/account-dialogs.test.tsx::re-solving a live mortgage offers only future instalments (a live mortgage fixture with a posted instalment on 2026-12-15; its rows are also src/lib/instalments.test.ts::instalments > the Fix an instalment choices leave out every posted row, fixed or not)
- a forecast on a live account compares today with the projection and changes nothing → merged into MJ
- the schedule address of an account without a schedule shows its default section → component test src/components/account-dialogs.test.tsx::the schedule address of an account without a schedule shows its default section (fresh Everyday Checking fixture)
- a live forecast cannot end on or before the business date → component test src/components/account-dialogs.test.tsx::a live forecast cannot end on or before the business date (the input's `min`; the engine's refusal itself is a router test)

## e2e/studio.spec.ts (10 -> 2)

(The savings journey also took in e2e/studio-compare.spec.ts "a draft compares with its base on the same inputs", see that file.)

- a relabelled savings revision opens new accounts while the seeded forecast stays on revision 1 → merged into "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1"
- a rate change publishes a new savings revision with a rates note → merged into "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (the tier is set to 4.65 instead of 4; the heading is the relabelled one)
- a rate that is not a number waits in its cell and holds Publish back → deleted, covered by src/lib/rate-tables.test.ts::problems name the table, date and row ("Enter a number."), src/lib/rate-tables.test.ts::collapseFieldProblems > three empty fields of one tier read as one problem (a new tier listed once), src/components/studio/publish-gate.test.ts::one check serves the bar and the dialog (local problems block Publish), and the component test src/components/studio/studio-rates.test.tsx "a half-typed tier is marked in its cell, counted once, listed in the draft bar and holds Publish back, and an open-ended top tier is reported in place" (aria-invalid, the card's "Enter a number." alert, the draft bar's problem and Publish disabled, asserted there since the review)
- a holiday edited in a draft reaches a new calendar revision and a new Account Type revision, and the seeded account stays → merged into "a holiday and a new default made in a draft publish as calendar revisions with the Account Type, and the seeded account stays"
- a calendar made in a draft is published with it as revision 1 → merged into "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (still on a Tiered savings draft, a type that binds no calendar)
- a seeded calendar has holidays through 2066 → deleted, covered by engine/src/holidays/mod.rs::tests::every_set_is_sorted_unique_and_reaches_2066, engine/src/tests/holiday_fixtures.rs::bundled_calendars_follow_their_holiday_sets (bank_fixture is the target2 set through DEFAULT_THROUGH 2066) and src/lib/calendar-days.test.ts::holidayYears groups by year (the Year list)
- a rate revision is compared on the same inputs and opens a new account while the old one keeps its bindings → merged into "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (opening on revision 2, the old account on revision 1, and the revision-to-revision comparison through the Compare with control: the diff, the right side's Revision 2 and its Differences note); also covered by engine/src/tests/service.rs::comparing_two_savings_rates_shows_the_interest_difference, engine/src/tests/router.rs::comparing_revisions_answers_200_and_names_bad_fields, src/lib/comparison.test.ts::differenceNote > says which side holds more, and the component test src/components/studio/studio-revision.test.tsx::an older revision links to the latest, and Compare and Open account work
- a draft leaves calendars to Schedules: its JSON shows them but they are chosen there → component test src/components/studio/studio-schedules.test.tsx::a draft leaves calendars to Schedules: its JSON shows them but they are chosen there (its refusal is also unit-tested by src/components/studio/sections/json-check.test.ts)
- a bound calendar is ticked on the schedule that uses it → deleted, covered by src/lib/configuration-edit.test.ts::schedule calendars > choices are the union of bound, inside and already named calendars and ::schedule calendars > unticking the last calendar removes calendar_names
- a revision reads as headed lists with their counts → component test src/components/studio/studio-revision.test.tsx::a revision reads as headed lists with their counts

## e2e/studio-schedules.spec.ts (7 -> 1)

- toggling a holiday edits the calendar inside the draft and moves the preview → deleted, covered by src/lib/studio-calendar-edits.test.ts::the first toggle copies the bound body into an edit based on the bound revision, the kept e2e/unsaved-guard.spec.ts "leaving a draft by every route asks nothing and keeps its edits" (a holiday edit stored as calendar_edits, kept across leaving and a reload) and e2e/studio.spec.ts "a holiday and a new default made in a draft publish …" ("edited in this draft")
- a schedule row opens its side panel and previews dates → component test src/components/studio/studio-schedules.test.tsx::a schedule row opens its side panel and previews dates (every assertion)
- a business-day rule is chosen by its readable name → moved to src/lib/configuration-doc.test.ts::every business-day rule has a readable name, and no adjustment says so
- the preview starts from a chosen date → deleted, covered by src/lib/schedule-preview.test.ts::month end and daily (daily dates from the given start) and the component test src/components/studio/studio-schedules.test.tsx::a published revision shows its bound calendars and previews with them (typing Preview from)
- a holiday toggle moves a previewed date → moved to src/lib/studio-calendar-edits.test.ts::a calendar edited in the draft previews with the edit, an unedited one with its bound revision, an unbound one with nothing (the preview's calendar, extracted from SchedulesSection as `calendarBody`), with src/lib/schedule-preview.test.ts::monthly dates move past weekends and holidays and src/lib/calendar-resolve.test.ts::a schedule that names calendars uses all of them together
- a calendar is made the default in its edit panel, published with the type, and shown on the calendar page → merged into e2e/studio.spec.ts "a holiday and a new default made in a draft publish as calendar revisions with the Account Type, and the seeded account stays"
- a published revision shows its bound calendars and previews with them → component test src/components/studio/studio-schedules.test.tsx::a published revision shows its bound calendars and previews with them (the dates come from the engine's seeded calendar fixtures) — was: kept, left for component test (its date figures depend on the bundled calendars)

## e2e/studio-rates.spec.ts (7 -> 1)

- edit a tier on a new effective date and preview it → moved to src/lib/rate-tables.test.ts::withEffectiveDate > a new date starts as a copy of the nearest earlier date and is kept in date order, ::withEffectiveDate > with no earlier date it copies the first, and with no dates it starts one open tier and ::withEffectiveDate > a date that is not real, or is already there, is refused (`withEffectiveDate` extracted from the Rates section), with src/lib/rate-preview.test.ts::picks the latest effective date on or before the date, then the tier; typing a new effective date and Enter stays in the kept e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rates step), and the preview text in the kept e2e/studio-drivers.spec.ts "the tour drivers perform a whole change through the Studio controls"
- an open-ended top tier is reported in place → moved to src/lib/rate-tables.test.ts::an open-ended top tier is a problem at that tier's upper bound; its in-place alert ("tier 2") is asserted in the component test src/components/studio/studio-rates.test.tsx "a half-typed tier is marked in its cell, counted once, listed in the draft bar and holds Publish back, and an open-ended top tier is reported in place", the nav's "1 problem" in the savings journey's Rates step
- an edit draft compares the preview with the revision it was made from → kept, left for component test
- an open-ended top tier is reported in place → moved to src/lib/rate-tables.test.ts::an open-ended top tier is a problem at that tier's upper bound; its in-place alert ("tier 2") is asserted in the kept "a half-typed tier is marked in its cell, counted once, listed in the draft bar and holds Publish back, and an open-ended top tier is reported in place", the nav's "1 problem" in the savings journey's Rates step
- an edit draft compares the preview with the revision it was made from → component test src/components/studio/studio-rates.test.tsx::an edit draft compares the preview with the revision it was made from
- a new rate table can be added and a used one cannot be deleted → deleted, covered by src/lib/configuration-edit.test.ts::configuration edits > rates: add and remove (rate1) and src/lib/configuration-rename.test.ts::usesOf > finds the transactions that read a rate table (what disables Delete)
- a half-typed tier is marked in its cell, counted once and listed in the draft bar → component test src/components/studio/studio-rates.test.tsx::a half-typed tier is marked in its cell, counted once, listed in the draft bar and holds Publish back, and an open-ended top tier is reported in place (every assertion, the Problems list and Escape included; renamed as the e2e test was; its reload half is the savings journey's Rates step)
- a half-typed tier survives a change of section and a reload, and keeps counting meanwhile → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rates step, on revision 2's edit draft; the step also checks Delete interest is disabled and the new effective date's tab is selected)
- removing an effective date asks first and the last one stays → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rates step) (same draft, same Rates section)

## e2e/studio-drivers.spec.ts (4 -> 1)

- the tour drivers perform a whole change through the Studio controls → kept as the Studio driver journey, renamed "duplicate asks for a new lineage name, and the tour drivers perform a whole change through the Studio controls" (it now starts with the catalog's Duplicate dialog journey)
- compare runs from the draft workspace and the form shows what was run → component test src/components/studio/studio-compare.test.tsx::compare runs from the draft workspace and the form shows what was run
- a rate written with trailing zeros settles on the value the table shows → moved to src/lib/rate-tables.test.ts::a rate written with trailing zeros is the same as the value shown (`sameRateText`, extracted from the setRateTier driver)
- a driver whose component is not on screen rejects naming itself → deleted, covered by src/components/studio/tour-drivers.test.ts::a driver with no handler rejects naming itself once the wait is over

## e2e/studio-opening.spec.ts (8 -> 1)

- adding a field shows it in the real opening form preview → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Opening step)
- modes offered are the engine modes, both for an instalment type → deleted, covered by engine/src/tests/regression.rs::engine_regression (describe_account_type of the mortgage answers modes ["live", "forecast"]) and src/lib/presentation-doc.test.ts (draftNames carries the descriptor's modes); the boxes' enabling moved with the next line
- the last mode cannot be unchecked → moved to src/lib/presentation-edit.test.ts::opening modes > the last mode chosen cannot be unticked, and either can be once both are chosen and ::opening modes > unticking one of two leaves the other; ticking it back leaves modes out, as every mode is offered (`modeLocked`, `toggleMode` extracted from the Opening card)
- a property gets its value from a field → deleted, covered by src/lib/presentation-edit.test.ts::opening edits > sources, groups, steps and opening settings (setSource) and the merged journey, which sets the margin from a field through the same controls
- a field moves between groups and the preview follows → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Opening step)
- a form the engine cannot describe says so and the link lists the problems → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Opening step) (the unused field is the Referral code field, before it becomes the margin's source)
- a step is a card whose panel edits it and keeps the change in the draft → component test src/components/studio/studio-opening.test.tsx::a step is a card whose panel edits it and keeps the change in the draft (every assertion, the stored draft read from localStorage)
- a new step can be added and moved → moved to src/lib/override-template.test.ts::newStep > an advance step runs day ends up to the opening date, and a solve step solves from it adjusting the final instalment and ::newStep > an override step takes the next free id and the default rate change (`newStep` extracted from the Steps card; moving is src/lib/presentation-edit.test.ts::label and screen edits > overview, ledger, schedule and moveItem)

## e2e/studio-rules.spec.ts (8 -> 0, file removed)

- a rule card opens its panel and the amount can be changed and tried → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rules step)
- a wrong amount is reported by the engine, and the insert menu adds a name → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rules step)
- on a narrow screen the insert menu opens above the sheet and an entry can be picked → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rules step) (the viewport narrows, the sheet is closed and the rule card opened again as a sheet)
- Enter in the expression box commits without leaving the page, and so does leaving the box → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rules step)
- an inserted name goes at the caret of an existing expression → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (its Rules step) (its splice is also src/lib/expression-text.test.ts::expression text > insert replaces the selection and selects the first parameter of a call)
- transaction type labels are edited next to the type → component test src/components/studio/studio-rules.test.tsx::transaction type labels are edited next to the type (every assertion; the reload is the draft's localStorage entry plus opening the draft again by its id from what was stored, a fresh render rather than a browser reload)
- a transaction type opens its details and a rule is added to it → component test src/components/studio/studio-rules.test.tsx::a transaction type opens its details and a rule is added to it (every assertion)
- a scheduled rule can be added and its schedule start is an expression field → component test src/components/studio/studio-rules.test.tsx::a scheduled rule can be added and its schedule start is an expression field (every assertion); e2e/studio-rules.spec.ts is gone, the rules section stays in e2e through the savings journey's Rules step and e2e/studio-no-json.spec.ts

## e2e/studio-catalog.spec.ts (7 -> 0)

- drafts are listed above the published types → component test src/components/studio/studio-catalog.test.tsx::drafts are listed above the published types
- with no drafts the drafts region is absent → component test src/components/studio/studio-catalog.test.tsx::with no drafts the drafts region is absent
- duplicate asks for a new lineage name and opens the copy → merged into e2e/studio-drivers.spec.ts "duplicate asks for a new lineage name, and the tour drivers perform a whole change through the Studio controls"
- Enter in the duplicate name does not submit → merged into e2e/studio-drivers.spec.ts "duplicate asks for a new lineage name, and the tour drivers perform a whole change through the Studio controls"
- New Account Type opens a blank draft → component test src/components/studio/studio-catalog.test.tsx::New Account Type opens a blank draft
- recording a validation is not an edit → component test src/components/studio/studio-catalog.test.tsx::recording a validation is not an edit (with the store half src/lib/studio-drafts.test.ts::draft store > recording a validation keeps updated_at, the order and persists) — was: kept, left for component test (the store half is src/lib/studio-drafts.test.ts::draft store > recording a validation keeps updated_at, the order and persists; what stays is that the workspace records rather than saves, and the bar's Saved)
- two copies of one type are told apart by name, and cannot share a new name → merged into e2e/studio-drivers.spec.ts "duplicate asks for a new lineage name, and the tour drivers perform a whole change through the Studio controls" (both copies are labelled Bonus Saver; the name check itself is src/lib/studio-drafts.test.ts::draft store > a duplicate name must be a new, valid lineage)

## e2e/studio-revision.spec.ts (6 -> 3)
## e2e/studio-revision.spec.ts (6 -> 2)

- a revision renders read-only sections, history and actions → component test src/components/studio/studio-revision.test.tsx::a revision renders read-only sections, history and actions
- the section in the query, and the old path form, both open a revision section → deleted, covered by src/components/studio/studio-routes.test.ts (the rows "#/studio/account-types/r1?section=rates" and "#/studio/account-types/tiered-savings-v2/rates") and the kept e2e that open those routes: e2e/studio-schedules.spec.ts "a published revision shows its bound calendars and previews with them" (?section=), e2e/studio-rates.spec.ts (…/rates), and "Edit as draft reuses the lineage edit draft, and the account screen previews a revision" (the screen preview of a revision)
- Edit as draft reuses the lineage edit draft, and the account screen previews a revision → kept, left for component test
- an older revision links to the latest, and Compare and Open account work → kept, left for component test
- a chart line keeps every position it sums, and they are edited as a list → component test src/components/studio/studio-revision.test.tsx::a chart line keeps every position it sums, and they are edited as a list (every assertion; "no problem" is the engine's answer to the edited credit card presentation, describe-credit-card-v1-fees-off-the-line.json, made from the request the component sends)
- with charts off, the overview editor has no chart lines → component test src/components/studio/studio-revision.test.tsx::with charts off, the overview editor has no chart lines (every assertion)
- Edit as draft reuses the lineage edit draft, and the account screen previews a revision → component test src/components/studio/studio-revision.test.tsx::Edit as draft reuses the lineage edit draft, and the account screen previews a revision (the sample account is the engine's comparison fixture src/test/fixtures/comparison-sample-tiered-savings-v2.json, asked for with the clock at 2026-12-17)
- an older revision links to the latest, and Compare and Open account work → component test src/components/studio/studio-revision.test.tsx::an older revision links to the latest, and Compare and Open account work (the second revision is the engine fixture src/test/fixtures/account-type-fixed-mortgage-v2.json; the browser Back after Compare stays covered by the savings journey in e2e/studio.spec.ts, which picks revision 1 in Compare with, goes Back and opens an account)
- a chart line keeps every position it sums, and they are edited as a list → kept, left for component test
- with charts off, the overview editor has no chart lines → kept, left for component test

## e2e/studio-compare.spec.ts (4 -> 0)

- a draft compares with its base on the same inputs → merged into e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1" (that journey already holds a tiered-savings draft with tier 2 at 4.65; the compare's engine side is engine/src/tests/service.rs::comparing_a_draft_with_its_revision_shows_the_rate_change)
- two revisions compare by URL → deleted, covered by engine/src/tests/service.rs::comparing_two_savings_rates_shows_the_interest_difference, engine/src/tests/router.rs::comparing_revisions_answers_200_and_names_bad_fields, src/components/studio/studio-routes.test.ts (the row "#/studio/compare?left=a&right=b"), and the kept "a side that cannot load shows its error and the other side still renders" (a compare opened by URL, its Revision 1 side)
- a side that cannot load shows its error and the other side still renders → component test src/components/studio/studio-compare.test.tsx::a side that cannot load shows its error and the other side still renders
- each side shows its payment amounts even when they are equal, and a new run date clears the result → component test src/components/studio/studio-compare.test.tsx::each side shows its payment amounts even when they are equal, and a new run date clears the result

## e2e/studio-instalment.spec.ts (3 -> 0, file removed)

- the mortgage instalment fields are labelled inputs → component test src/components/studio/studio-instalment.test.tsx::the mortgage instalment fields are labelled inputs (every assertion); the Instalment section stays in e2e through e2e/configuration-editor.spec.ts, and e2e/studio-instalment.spec.ts is gone
- savings shows instalment off and a constraint can be added and edited → component test src/components/studio/studio-instalment.test.tsx::savings shows instalment off and a constraint can be added and edited (every assertion; the reload is the draft's localStorage entry plus opening the draft again by its id from what was stored, a fresh render rather than a browser reload)
- turning instalment on fills the fields and off removes them → moved to src/lib/configuration-edit.test.ts::configuration edits > instalment turned on starts from the first schedule, transaction type, position and date, at the end of the day (`defaultInstalment`, extracted from the Instalment section), with ::configuration edits > instalment: set and null (off)

## e2e/studio-screen.spec.ts (4 -> 1)

- reordering featured positions and relabelling an action shows in the preview → component test src/components/studio/studio-screen.test.tsx::reordering featured positions and relabelling an action shows in the preview (every assertion; the preview's buttons and first position come from the engine's describe and sample account of the edited draft, fixtures describe-tiered-savings-v2-pay-in*.json and sample-tiered-savings-v2-pay-in-accrued-first.json, the sample opened on a pinned date)
- the schedule card and the summary instalment follow the engine, not the product kind → component test src/components/studio/studio-screen.test.tsx::the schedule card and the summary instalment follow the engine, not the product kind (every assertion; the mortgage's sample account is the engine fixture sample-fixed-mortgage-v1.json)
- the sample account never opens a real account → moved to engine/src/tests/service.rs::a_sample_account_opened_by_comparing_a_draft_with_itself_stores_no_account (the preview's only engine call is `api.compareTypes(side, side, …)`, src/components/studio/hooks/use-sample-account.ts:58)
- the preview ledger follows the default filters, as the real account screen does → deleted, covered by src/lib/ledger-view.test.ts::the default origins decide which rows the preview takes and src/lib/presentation-edit.test.ts::label and screen edits > overview, ledger, schedule and moveItem (setLedger)

## e2e/studio-bind.spec.ts (2 -> 1)

- a calendar revision opened for a new Account Type revision is bound in the edit draft → merged into "a newer calendar revision is bound in the type's one edit draft on request, and binding an older one again asks before dropping the draft's edits"
- ?bind= on a type with no draft makes its edit draft and binds the revision → merged into e2e/studio-bind.spec.ts "a newer calendar revision is bound in the type's one edit draft on request, and binding an older one again asks before dropping the draft's edits" (its last step clears the drafts, then checks the empty store, the /drafts/<id> URL and Bound: revision 2)

## e2e/studio-calendars.spec.ts (4 -> 0)

- the calendar catalog lists lineages and the types bound to them → component test src/components/studio/studio-calendars.test.tsx::the calendar catalog lists lineages and the types bound to them (the shell's Calendars nav item marked active moved into e2e/studio.spec.ts, the savings journey's calendars step)
- the Used by cell links to the revision of each bound type → component test src/components/studio/studio-calendars.test.tsx::the Used by cell links to the revision of each bound type
- a calendar revision shows a read-only month grid, holidays by year and the weekend in words → component test src/components/studio/studio-calendars.test.tsx::a calendar revision shows a read-only month grid, holidays by year and the weekend in words, including its last step, a missing calendar reported in words (the shell's active Calendars nav item on a calendar revision moved into e2e/studio.spec.ts, the calendar journey's Bank fixture step)
- Edit in a draft reuses the type's one edit draft and binds a newer calendar revision on request → merged into e2e/studio-bind.spec.ts "a newer calendar revision is bound in the type's one edit draft on request, and binding an older one again asks before dropping the draft's edits"

## Separate journeys kept in Task 6c's group, and why (the fold-into-a-journey rule)

The Rates, Opening and Rules journeys now run as steps of the savings journey, on revision 2's edit draft after it is published (Rules last, as it narrows the viewport).

- e2e/studio.spec.ts "a savings draft is relabelled, re-rated, given a new calendar, compared and published; the new revision compares, opens accounts and is edited again in a new draft, while the seeded forecast stays on revision 1": the savings journey; (c) against the calendar journey below
- e2e/studio.spec.ts "a holiday and a new default made in a draft publish as calendar revisions with the Account Type, and the seeded account stays": (c) it publishes Calendar mortgage, which the savings journey does not touch, and the bind journey's API-made calendar revision would renumber what it checks
- e2e/studio-drivers.spec.ts "duplicate asks for a new lineage name, and the tour drivers …": (c) the drivers make and publish a new lineage; in the savings journey that copy and its drafts would be unrelated state, and the savings journey's edit draft would be in the drivers' way
- e2e/studio-bind.spec.ts "a newer calendar revision is bound in the type's one edit draft on request, and binding an older one again asks before dropping the draft's edits": (c) its API-made bank_fixture revision 2 would renumber what the calendar publish journey checks
- studio-calendars "a calendar revision that does not exist is reported in words, not as an error object" (added on main) → folded as the last step of "a calendar revision shows a read-only…", now in the component test src/components/studio/studio-calendars.test.tsx
- studio "a draft leaves calendars to Schedules: its JSON shows them but they are chosen there" → component test src/components/studio/studio-schedules.test.tsx::a draft leaves calendars to Schedules: its JSON shows them but they are chosen there (the check itself: src/components/studio/sections/json-check.test.ts::pasted calendars that differ from the chosen ones are refused)
- studio-play "on a narrow screen a section change plays on the section picker the screen shows" (added on main with the docked tour panel) → kept as a separate test: it needs a narrow screen from the draft's start

The Terms tab entry ("the Terms tab has headed sections and rules grouped by kind with counts") was ported earlier to src/components/terms.test.tsx; no e2e test of that name remains.
