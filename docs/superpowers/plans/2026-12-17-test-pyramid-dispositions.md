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
