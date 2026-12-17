# Test pyramid: red-green evidence

| test | mutation | failure seen | green after revert |
|---|---|---|---|
| engine/src/repo/sqlite.rs::a_restored_snapshot_drops_every_later_write | `restore_snapshot` made a no-op (locks, returns Ok) | `assertion failed: block_on(store.account_type("reserve-v2")).unwrap().is_none()` | yes |
| e2e/isolation.spec.ts › the next test starts on the seeded workspace with empty local storage | `E2E_SKIP_RESTORE=1` (pages handed out without restoring the snapshot) | `Expected length: 11, Received length: 12` (the previous test's calendar revision) | yes |
| engine/src/tests/every_account_type.rs::there_are_at_least_21_bundled_account_types | raised the threshold from 21 to 99 (every_account_type.rs:104) | bundle count assertion failed | yes |
| engine/src/tests/every_account_type.rs::every_bundled_account_type_is_published_as_a_new_lineage_and_opens_an_account | published without binding calendars (create_and_open `skip_calendars` true) | calendar_mortgage: 422 configuration_invalid, unknown_calendar settlement_fixture | yes |
| engine/src/tests/every_account_type.rs::a_type_that_names_a_calendar_is_refused_when_none_is_bound | (negative test of the earlier red) publish without binding calendars | 422 unknown_calendar settlement_fixture | yes |
| src/lib/bundled-fixtures.test.ts::<each bundle> | src/lib/studio-publish.ts publishDraft: dropped the `calendars` from the publish request | Expected calendars list differs for calendar-mortgage.json and other calendar bundles | yes |
| engine/src/tests/chart.rs::the_seeded_card_chart_ends_at_the_business_date_with_its_limit | limit series label "Limit" → "Credit limit" (engine/src/chart.rs:238) | left: [{label: "Credit limit"}] right: [{label: "Limit"}] | yes |
| engine/src/tests/chart.rs::an_open_ended_forecast_chart_is_its_opening_point_alone | `now = business.unwrap_or(opened)` → opened's tomorrow (engine/src/service.rs:1451) | assertion `left == right` failed, left: 2 right: 1 | yes |
| engine/src/tests/service.rs::a_document_of_another_format_is_refused_as_not_a_workspace_export | message → "This is not a workspace." (engine/src/service.rs:897) | left: "This is not a workspace." right: "This file is not a workspace export." | yes |
| src/lib/workspace-file.test.ts::a file that is not JSON is not a workspace export | catch returns `{ document: null }` (src/lib/workspace-file.ts:10) | toEqual: Expected - 1 / Received + 1 | yes |
| src/lib/workspace-file.test.ts::a JSON file is handed on as it is, for the engine to judge | returns `{ document: {} }` after parsing (src/lib/workspace-file.ts:8) | (fail) a JSON file is handed on as it is | yes |
| e2e/intro.spec.ts::reduced motion: nothing advances on its own (fake clock, 30 s) | `useState(!reduced)` → `useState(true)` for playing (src/components/intro/intro-overlay.tsx:32); the old 10 s real wait passes this mutation, the first scene lasting 21 s | toHaveText Expected "1 / 6" Received "2 / 6" | yes |
