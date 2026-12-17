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
