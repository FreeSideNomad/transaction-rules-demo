# E2E dispositions

## e2e/every-account-type.spec.ts (deleted)
- every bundled Account Type is covered → moved to engine/src/tests/every_account_type.rs::there_are_at_least_21_bundled_account_types
- every bundled Account Type is created in Product Studio and opens an account → moved to engine/src/tests/every_account_type.rs::every_bundled_account_type_is_published_as_a_new_lineage_and_opens_an_account (publish and open through the REST router, drafts being client-side only) and src/lib/bundled-fixtures.test.ts (Studio JSON paste/validate, draft store upgrade, assembly with bound calendars and the publish request, for every bundle); the Schedules bind/create-calendar UI stays covered by e2e/studio.spec.ts "a calendar made in a draft is published with it as revision 1" and e2e/studio-bind.spec.ts
