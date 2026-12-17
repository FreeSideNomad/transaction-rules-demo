# Findings sweep: red and green evidence (2026-12-17)

Every fix in the [triage](findings-triage-2026-12-17.md) is proven by a test that fails without the fix (red) and passes with it (green). The fixes were written before the tests, so each red run undid one part of a fix, ran its test, and restored the fix:
- **Rust and Bun:** the part was reverted in the source.
- **e2e:** the part was undone by exact text, then the test ran in Chromium against a fresh `--mode e2e` build. The driver script is `mutate.py` in the session scratchpad.

A part whose test stayed green under its mutation had no failing test. It was given a new test, or taken back.

Green is the same test with the fix in place: the Chromium and Firefox runs of the touched specs, and `cargo test` and `bun test src` for the unit tests.

## Fixes, part by part

| Finding | Part | Test | Red (fix undone) |
|---|---|---|---|
| W1 | typed rates held back | Bun `heldBack › a rate row typed but not a number…` | Expected true, received false |
| W1 | JSON not applied held back | Bun `heldBack › JSON typed but not applied…` | Expected true, received false |
| W1 | the checkpoint reads `heldBack` | e2e "a checkpoint keeps waiting away from the Studio while a typed rate is not a number" | The card moved to 8 of 15 with "Draft is valid" |
| W1 | a workspace's own problems count | e2e "a checkpoint waits while the Studio refuses the draft's name" | The card moved to 8 of 15 with "Draft is valid" |
| W2a | Next routes back to the tour account | e2e "Next plays an action only on the tour account, never on another one" | No "Next went back to this tour's account": the play started on the other account |
| W2a | a playing action stops when the page leaves | e2e "an action that is playing stops when the page goes to another account" | "The tour could not find the action dialog" instead of "the page moved elsewhere" |
| W2b | the open play stops off the run's revision | e2e "the open step stops when the page goes to another product's opening form" | No stop: the play went on in the other product's form |
| W3 | a reload after a missed commit looks up the lineage | e2e "the publish step holds through a slow publish, resumes after a commit the page missed…" | Stayed on 12 of 15 (Publish) |
| W3 | only the draft's own configuration counts | e2e "a reload with a draft changed since its publish stays on Publish and keeps the draft" | Moved to 13 of 15 |
| W3 | the stale draft is removed | the publish e2e | The draft stayed stored (expected false, received true) |
| W4 | the lock holds while the request runs | the publish e2e | Exit enabled after the 30 s failure |
| W4 | Enter waits while locked | the publish e2e | Enter replayed the publish ("Publish stayed disabled. Publishing…") |
| W6 | every opening value has a browser value | Rust `every_opening_value_has_a_browser_value` | `left: []`, `right: ["…initial_deposit has no browser value…", "…opened_on has no browser value"]` |
| I2 | a gone revision is detected | e2e "a published product that is gone offers a reset" | No notice, still at 13 of 15 |
| I2 | Enter plays nothing while it is gone | the same e2e | Reset scenario disabled: Enter started a play |
| M1 | a differing opening stays on the open step | the publish e2e | Moved to 14 of 15 with the notice |
| M1 | the notice comes back after a reload | the publish e2e | No notice after the reload |
| M1 | Next is shut once the account is open | the publish e2e | Next enabled |
| M1 | Enter is shut too | the publish e2e | "Next went back to this tour's published product" |
| M1 | Back stops after the open step | Bun `studio run guards › Back stops at the step after publish…` | Expected false, received true |
| M4 | an action row begun by hand is reused | e2e "an action row begun by hand is finished by Next, not added again" | 4 action rows instead of 3 |
| M4 | an opening step begun by hand is reused | e2e "an opening step added by hand just before Next is not added again" | 2 solve steps instead of 1 |
| M6 | typing keeps focus | e2e "typing by hand keeps focus in the next field when the step moves on" | Version field not focused |
| M8 | schedule adjustment names | Rust `rate_tiers_and_schedule_adjustments_are_checked` | Test failed |
| M8 | a checkpoint after publishing | Rust `a_build_tour_publishes_and_opens_once_and_checks_only_its_draft` | Test failed |
| M8 | the tour opens twice | the same Rust test | Test failed |
| M8 | publishes and opens once per tour | the same Rust test | Test failed |
| F1 | tier from, to and rate are decimals | Rust `rate_tiers_and_schedule_adjustments_are_checked` | `left: 0`, `right: 2` |
| R2 | the reason shows beside Publish | e2e "Publish waits while the draft has problems and says why" | `.studio-publish-reason` not found |
| R3 | the JSON `pre` is named | e2e "the read-only JSON is named for a screen reader by its pane" | Accessible name "" |
| R5 | the calendar page reports in words | e2e "a calendar revision that does not exist is reported in words…" | One "Error: …" text |
| R6 | opening source properties | e2e "the sources name properties and dates by their labels while the draft is not valid" | `payment` with no "Regular payment" |
| R6 | opening source dates | the same e2e | `end_date` with no "Maturity date" |
| R6 | running-balance ledger columns | e2e "a running-balance column is named by its label while the draft is not valid" | "Running accrued" |

Before any part was undone, all three new Rust tests failed against the old `tours.rs` as a whole: 13 passed, 3 failed. With the fix: 16 passed.

## Taken back: no failing test possible

| Finding | Part | Why no test can fail |
|---|---|---|
| W5 | Reset takes its token before the account lookup | The lookup runs in the engine worker and cannot be delayed from Playwright, and there is no hook test harness. |
| R4 | Retry for a base revision that fails to load | Only a failure other than 404 triggers it, and the in-browser engine cannot be made to fail that way from e2e. The base-retry state, the bar's Retry and the gate message were all removed. |
| R5 | `requestFailure` on the catalog, the calendar list and the calendar's open-draft path | These listing calls cannot be made to fail from e2e. Only the calendar page's load, which a missing id reproduces, keeps the fix. |
| R2 | `aria-describedby` on Publish | The button's `title` already gives the same accessible description, so no test can tell them apart (the mutation stayed green). |
| W3 | Skipping the lookup while a publish runs or after a page change; requiring an unchanged `updated_at` during the lookup; not removing the draft while a publish runs | Each mutation stayed green. The configuration fingerprint already decides these cases, and the races they guard last milliseconds. |
| M4 | Judging an opening step begun by hand by its settings | The mutation stayed green: a step only differs inside the 300 ms autosave window. A step begun by hand now counts as the piece once saved. |

## Not product code

- **M7:** the finding was a missing test. The keyboard e2e now plays two build steps, so it is its own evidence.
- **M9:** step notes in the tour fixtures, a copy change.

## Test fixes found along the way

- **The checkpoint test raced its own play.** "Draft is not valid yet" already showed before Next, so the test went back to Rates while the play was still on its way to Rules. With four Chromium workers it failed 2 runs in 8 ("could not see the rules section"). The three checkpoint tests now wait for "2 of 3 done" first, and passed 15 of 15 under four workers. Their W1 mutations still fail.
- **In Firefox the tour card covered Add action.** The action-row test now reaches the button by keyboard.
