# Account overrides and forecast terms: completion design

Date: 2026-12-14
Status: approved (autonomous delivery)

## Goal

Finish the release: account-level Add rules, effective rate and calendar bindings in Terms, `check_rules_with_calendars` validation, and a deployed check of a mortgage re-solve after a dated terms change.

## Decisions

| Topic | Decision | Rejected |
|---|---|---|
| Add wire shape | New `change` variants on the existing override action: `add_rate`, `add_schedule`, `add_scheduled_transaction`, `add_trigger`. | A generic `changes[]` batch: the only pair the UI needs is schedule plus posting. |
| Schedule plus posting | `add_scheduled_transaction` takes `schedule` (existing) or `new_schedule` (definition), exactly one. The second attaches two rules in one `apply_changes` call. Ids are `<id>:schedule` and `<id>`. | Two applies, which can leave an orphan schedule. |
| Name collisions | The adapter rejects an added rule whose name the product already uses for that kind. | Two resolved rows with the same name. |
| Validation | After `apply_changes` on the candidate, call `check_rules_with_calendars(rules, account.calendar_names())`. It checks the whole resulting rule set, including evaluated schedules, which a pre-apply call cannot (they do not exist yet). `apply_changes` already enforces the same rules, so this is a second guard. | Calling it before apply: rejects every added schedule. |
| Calendars | `ProductConfiguration` gains optional `calendars` (the engine's `Calendar` serde). They are registered on the runtime, so they are bound to the product revision. `OpenInputs` gains optional `calendars` for the account selection. | Calendar storage of its own (Product Studio). |
| Demo data | New bundled type `calendar_mortgage` (`calendar-mortgage-v1`) with labelled fixture holidays. The existing `fixed-mortgage-v1` is unchanged so saved accounts keep their bindings. | Editing v1 in place. |

## Provenance in Terms

Only engine-reported values are shown.

- **Effective rate tables:** name and source from `resolved_on`. Tiers come from the product table's version on the date, or from the stored rule whose id the engine reported.
- **Calendar bindings,** per resolved schedule: the adjustment and the schedule's own `calendar_names` from its active definition; the account selection (`account.calendar_names()`); the runtime default (`default_calendar_names()`); and the engine's effective result (`effective_calendar_names`). The page states the engine's fixed order (schedule, then account, then runtime default). It does not add a "source" label the engine does not report.
- **Coverage:** first and last holiday date of each registered calendar.

`AccountTerms` gains `effectiveRates`, `calendars`, and new `overrideOptions` lists (`transactionTypes`, `schedules`). The type descriptor gains `calendars`.

## UI

- Account override form gains an "Add rule" type with four kinds. A new schedule takes name, frequency, interval, start expression, business-day adjustment, and optional calendars.
- Terms shows "Effective rates" and "Calendar bindings" for the selected date.
- The opening form shows calendar checkboxes when the type registers calendars.

## Errors

Engine and adapter rejections surface as `422 engine_rejected` through the existing path. Nothing is committed when any rule in the call is rejected.

## Testing

Engine cases in `scripts/check-wasm.mjs` (or `engine/src/tests/regression.rs` if the SQLite work has removed it): each Add kind on live and forecast accounts, inside and outside the period; atomic rejection; calendar precedence at all three levels; effective rate under a replacement; mortgage re-solve after a dated change. Browser verification on the deployed site, including reload.

## Out of scope

Editing or closing existing overrides, the calendar editor, date (maturity) changes, and Product Studio.
