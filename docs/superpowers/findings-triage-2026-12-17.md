# Logged review findings: triage (2026-12-17)

This is a sweep of every review finding that was logged as deferred, minor or a follow-up and never fixed, checked against main at `6f7d858`.

**Sources**
- `PLAN.md`: the known-gaps lists and the follow-up paragraph.
- The controller's overnight log and its SDD ledgers, including the final-review and Codex reports.
- The SDD ledgers of the other worktrees (`progress.md`).
- The plans and specs in `docs/superpowers/`.
- `git log` on main.

The account charts work (`claude/account-charts-c04da4`) is excluded; that session handles its own minors.

**Columns**
- **Reproduces**: whether the finding still holds on `6f7d858`. *Yes* and *No* were checked by reading the current code, and by a test where the Fix column names one. *Not re-checked* marks a test-coverage or wording note: it was triaged on its description.
- **Severity**: *Medium* is a visible wrong result that a reasonable visitor can reach. *Low* needs deliberate or unlikely steps. *Nit* covers tests, wording and code tidiness.

**Counts:** 71 findings.
- **Fix:** 18, all fixed in this sweep, each proven red-green ([evidence](findings-red-green-2026-12-17.md)). Four cover part of their finding: M9 (content gaps), R6 (the label sweep), R2 and R5 (the parts a test can fail).
- **No failing test possible:** 2 (W5, R4). Their fixes were taken back, as were the parts of W3, M4, R2 and R5 that no test could fail.
- **Already fixed:** 14.
- **Won't fix:** 36, each with its reason.
- **Excluded:** 1 (owned by the account charts session).

## Studio walkthroughs (PLAN.md known gaps; Opus final review; Codex passes 1 and 2)

| # | Finding | Source | Reproduces | Severity | Decision |
|---|---|---|---|---|---|
| W1 | A checkpoint reads the saved draft, so a rate typed but not a number (kept unsaved by the Rates section) still passes "Draft is valid" while Studio blocks Publish | Codex pass 1 P2, PLAN.md | Yes | Medium | **Fix.** The checkpoint also counts rate rows and JSON that the stored draft keeps unapplied (`typed_rates`, `json_pending`), and any problem a workspace on the draft reports (`draftSession.markUnfinished`, counted per workspace), such as a name a published type has. Bun tests for `heldBack`; e2e: "a checkpoint keeps waiting away from the Studio…" and "a checkpoint waits while the Studio refuses the draft's name". |
| W2a | Next after going to another account during an account step plays the action there (any account with the same action id) | Codex pass 2 P2 | Yes | Medium | **Fix.** An action step plays only on the tour's account. Elsewhere, Next routes back first and says so. During play, `whileHere` stops the play when the hash leaves the account. e2e: "Next plays an action only on the tour account" and "an action that is playing stops…". |
| W2b | Next on the open step, then going to another product's opening form while it waits, can open an account on that product | Codex pass 2 P2 | Yes | Low | **Fix.** `playOpen` runs under `whileHere(onRevision)`: it stops once the hash leaves the run's revision view and its opening form. e2e: "the open step stops when the page goes to another product's opening form". |
| W3 | A reload after the engine committed a publish but before the page removed the draft leaves the tour on Publish, and a retry is refused because the name is taken | Codex pass 2 P2, PLAN.md | Yes | Low | **Fix.** At the publish step, with the draft still stored, the tour looks up the run's lineage. It moves on only if that lineage's revision holds the draft's own configuration (calendars aside), and then removes the stale draft. e2e: "the publish step holds through a slow publish, resumes after a commit the page missed…" and "a reload with a draft changed since its publish stays on Publish". Three narrower guards (skipping the lookup during a publish or a page change, an unchanged `updated_at`, no removal during a publish) were taken back: no test could fail them. |
| W4 | A publish slower than the driver's 30 s wait releases the lock: Escape and Exit leave the tour while the request can still commit | Codex pass 2 P2, PLAN.md | Yes | Low | **Fix.** The lock also holds while `draftSession` says the draft is publishing, and Back, Next and Reset wait too. Same e2e test: a held publish shows the 30 s failure with Exit disabled, and Escape and Enter ignored. |
| W5 | An account tour's Reset takes its token after the account lookup, so Exit during that lookup is undone | Codex pass 2 P2, PLAN.md | Yes | Low | **No failing test possible.** The worker's lookup cannot be delayed from Playwright, and there is no hook test harness. The fix was taken back. |
| W6 | The native check does not require each opening field to have a browser value: native replay opens with 15,000 while the browser leaves the field blank | Codex pass 2 P3, PLAN.md | Yes | Low | **Fix.** `studio_problems` requires `value:<field>` for every `action.form.values` field. Rust test `every_opening_value_has_a_browser_value`. |
| I2 | A published revision that is gone (workspace reset or import) before the open step is not detected; Next times out after 10 s | Opus I2, PLAN.md | Yes | Low | **Fix.** Between publish and open, the provider checks the revision (again on a workspace replace). A 404 shows "This tour's published product is gone" and shuts Next, Enter included. e2e: "a published product that is gone offers a reset". |
| M1 | The open step's mismatch shows on the next step, where Continue anyway skips the month end | Opus M1 | Yes | Low | **Fix.** An opening that differs stays on the open step with the notice, which also comes back after a reload. Next and Enter are shut there, so it never opens a second account. Continue anyway moves to the next step. Back stops after the open step once the account is open (Bun test). e2e (in the publish test): opened by hand with 1,000. |
| M4 | `opening_step` and `action` pieces are not idempotent: a step or action begun by hand (or not yet saved) is added twice | Opus M4 | Yes | Low | **Fix.** An opening step on screen that is not saved yet waits for the autosave and then counts as the piece. An authored action row of the piece's kind, with its label or none yet and no other transaction type, is finished rather than added again. Step cards now carry `data-kind`. e2e: "an action row begun by hand is finished by Next…" and "an opening step added by hand just before Next…". Judging the begun step by its settings was taken back: no test could fail it. |
| M6 | Auto-advance takes focus from the visitor typing into the next field | Opus M6 | Yes | Low | **Fix.** A step that advances without a dialog leaves focus in an editable field outside the card. e2e: "typing by hand keeps focus in the next field when the step moves on". |
| M7 | The keyboard e2e plays no build step | Opus M7 | Yes | Nit | **Fix.** The keyboard test plays the identity and positions steps with Enter, Tab and Enter, and focus stays on the card. |
| M8 | Native checks miss `adjustment` values, a checkpoint after publish, and one publish and one open per tour (value names were added in `73827ac`) | Opus M8 | Yes (except value names) | Nit | **Fix.** Added the adjustment list, "a checkpoint after publishing", "the tour opens twice", and "publishes its product" / "opens an account" on the whole tour. Rust test `a_build_tour_publishes_and_opens_once_and_checks_only_its_draft`. |
| M9 | Content: the savings rate step does not end on the preview at 15,000; most loan steps have no `why`; the savings accrual `why` glosses `get_fee` only in part | Opus M9 | Yes | Nit | **Fix, in part.** Eight loan steps gained a `why`, and the accrual `why` now says what `get_fee` computes. Won't fix the rate preview ending: the step's anchor must stay on Add rate table, and the text already points at the preview. |
| F1 | The tour fold's `fraction` panics on a non-decimal tier rate; `problems()` does not check tier decimals | recipe-editor ledger F1, Opus triage ("recommended, cheap") | Yes | Low | **Fix.** `piece_problems` checks each tier's from, to and rate as a decimal. Rust test `rate_tiers_and_schedule_adjustments_are_checked`. |
| F3a | Rate tiers are matched with `some()` and a length check, not pairwise by `from` | recipe-editor ledger F3 | No | Nit | **Won't fix.** With equal lengths, every wanted tier must be present, so a wrong set fails. Only a piece listing the same tier twice could pass, and F1's checks would reject that tour first. |
| F3b | Bun tests cover 7 of 19 piece kinds | recipe-editor ledger F3 | Not re-checked | Nit | **Won't fix.** `studio-play.spec.ts` plays every kind in the browser, and the native fold test checks every kind's result. |
| F3c | `readProgress` accepts any object as `controls`; `completesOnApply` for open untested | recipe-editor ledger F3 | Yes | Nit | **Won't fix.** `controls` is only read by key and falls back to the key itself. `completesOnApply` for open is covered by the publish and open e2e. |
| F4 | Constraint key unguarded against empty or duplicate names; `where_` parameter name | recipe-editor ledger F4 | Not re-checked | Nit | **Won't fix.** Duplicate and empty names are already engine diagnostics on the draft. The parameter name is cosmetic. |
| C2-1 | Next reruns the preview after a manual forecast (preview-only) | slice 2 controller log | Yes | Nit | **Won't fix.** Preview only and harmless, as logged. |
| C2-2 | A visitor who edits the waiver to cover February still matches the card tour's figures | slice 2 Codex pass 2 | Yes | Low | **Won't fix.** Needs a posting's value date in `expect`, a new document shape. Deviation detection is best effort, and this needs a deliberate edit. |
| C2-3 | `INPUTS` duplicates `kindInputs`; `problems()` does not check values against the action | slice 2 controller log | No | Nit | **Already fixed.** Only `kindInputs` remains (`account-actions.tsx`). Values against actions arrived in `73827ac`. |
| X1 | `studioDrivers.publish` waits up to 10 s for the gate after the draft guard passed, so switching drafts in that window could publish another draft | walkthroughs fix report, "small remaining window" | Yes | Low | **Won't fix.** The window is the gate wait inside a visible play, and the publish dialog publishes the draft its workspace shows. Closing it needs the driver to take a draft id, a driver API change for a deliberate race. |

## Guided tour slices 1 and 2 (ledgers and final review)

| # | Finding | Source | Reproduces | Severity | Decision |
|---|---|---|---|---|---|
| T1 | No visible Exit during an animated play | slice 1 final review | No | Low | **Already fixed.** Exit is enabled during play, and disabled only while a publish runs. |
| T2 | Esc on the failure card in a locked second tab clears the shared progress | slice 1 T8 | No | Low | **Already fixed.** Escape is only bound while a tour is active, and the failure card's Exit is explicit. |
| T3 | No retry when the tour fails to load; `resetFailure` lingers across steps | slice 1 T8 | Partly | Nit | **Won't fix.** The failure card keeps progress, and a reload retries. `resetFailure` clears on the next Reset. |
| T4 | Extra `getAccount` per step; rAF layout every frame; card can overlap a tall anchor on short viewports | slice 1 final review, T8 | Yes | Nit | **Won't fix.** Measured cost is negligible, and the card docks below 640 px. Overlap on short desktop viewports is a layout trade-off. |
| T5 | `preventScroll` on all ActionDialog closes; Enter-on-button double trigger untested; old play not aborted on step advance | slice 1 T9, T10 | Partly | Nit | **Won't fix.** Plays now check `where` before reporting (I4 fix). The others have no visible effect. |
| T6 | Untested branches: 404 vs transient, Esc in field, reset deleting the old account, horizontal scroll at 375 px, list aria-labels in order | slice 1 and 2 ledgers | Not re-checked | Nit | **Won't fix.** Test-only notes. 375 px and order are covered by `tour-list.spec.ts` and the narrow-layout suite. |
| T7 | Step texts hard-code figures that are not asserted (13, 18–30 Dec, 0.10); fees regex loose; step 3 could pin more counts | slice 1 T4, slice 2 S2T5, S2T7 | Not re-checked | Nit | **Won't fix.** The native runner pins every `expect` figure. Text figures were reviewed by hand at ship time. |
| T8 | `initial.expression` reapplies after a rule switch; override type accepted with no options; Rate table select unnamed | slice 2 S2T6 | Not re-checked | Nit | **Won't fix.** Minor editor behaviour in the overrides form, outside the tours, with no reported effect. |

## Product Studio revamp (PLAN.md follow-ups; final reviews)

| # | Finding | Source | Reproduces | Severity | Decision |
|---|---|---|---|---|---|
| R1 | The engine should refuse a publish that creates a lineage when one exists already (create-only publish) | PLAN.md, revamp final review | Yes | Low | **Won't fix.** It changes the REST contract: 29 engine tests and API clients publish successive revisions without a base. The Studio's name check before publish closes the reachable path, as decided at ship. |
| R2 | The Publish… button's reason is only in its `title`, out of reach for keyboard and screen-reader users | PLAN.md | Yes | Medium | **Fix, in part.** The reason now shows beside the button. The button's `title` already gives the accessible description, so `aria-describedby` was taken back: no test could fail it. |
| R3 | The JSON `<pre>` has no accessible name | PLAN.md | Yes | Nit | **Fix.** It takes the pane's title as its `aria-label`. e2e: "the read-only JSON is named for a screen reader by its pane". |
| R4 | A base revision that fails to load for a reason other than 404 leaves Publish at "Loading…" with no retry | PLAN.md, Task 18 | Yes | Low | **No failing test possible.** Only a failure other than 404 reaches it, and the in-browser engine cannot be made to fail that way. The fix was taken back. |
| R5 | Some messages still show `String(failure)` instead of `requestFailure` | PLAN.md, Task 9 | Yes | Nit | **Fix, in part.** The calendar page reports a missing revision through `requestFailure` (e2e). The catalog, the calendar list and the open-draft path cannot be made to fail from e2e, so their change was taken back. Account screens are left to the charts session. |
| R6 | `labelWithin` against `labelOf`: labels fall back to names while a draft is invalid | PLAN.md, Task 15/24 | Yes | Low | **Fix, in part.** Opening sources (properties and now dates) and ledger running-balance columns use `labelWithin` (e2e with a broken rule). The summary-position default in `screen/overview.tsx` is left: the charts branch rewrites that file. |
| R7 | The publish lock is per tab: a second tab can edit or publish a draft that another tab is publishing | PLAN.md | Yes | Low | **Won't fix.** Needs a storage marker protocol (tab id, timestamp, `storage` event). Today the second tab is told its change was lost. Recorded as a follow-up. |
| R8 | The compare view shows raw pointers and JSON values for non-rate changes | PLAN.md, Task 24 | Yes | Low | **Won't fix in this sweep.** It needs plain-word wording per kind of change, which is design work. Stays in PLAN.md. |
| R9 | The Default calendar flag lives on the shared calendar body | PLAN.md, Task 23 | Yes | Low | **Won't fix.** A data-model decision. Stays in PLAN.md. |
| R10 | `?published=1` notice persists on reload | Task 18 | Yes | Nit | **Won't fix.** The tour and the revision view rely on the query. A reload showing "Published" again is harmless. |
| R11 | Confirm is enabled before the async name re-check settles | Task 18 | No | Low | **Already fixed.** `confirmWaiting` waits for the name check (`publish-gate.ts`). |
| R12 | Draft compare form modes and lineage from the left side only; save failing during the Compare click still navigates | Task 19 | Not re-checked | Nit | **Won't fix.** Edge cases, with no report from use. |
| R13 | Compare driven-form remount uses `setTimeout(0)`; fallback ignores `saveFailed` | Task 22 | Not re-checked | Nit | **Won't fix.** Driver internals, covered by `studio-drivers.spec.ts`. |
| R14 | JSON pane pagehide flush; dead stale-alert branch; transient false stale while calendars load | Task 17 | Not re-checked | Nit | **Won't fix.** Sub-300 ms loss on a non-mouse exit. The other two are cosmetic. |
| R15 | Wording: "holiday edits", "Default calendar of this type", NotLatest "Edit it instead" | Tasks 20, 23 | Not re-checked | Nit | **Won't fix.** Copy pass, not a defect. |
| R16 | Cross-tab draft overwrite (Codex P1) and the other revamp Codex P1–P3s | Codex review of the revamp | No | — | **Already fixed** in the revamp's fix waves (`cf8e4c2`, `5ca0d3c`, `e666d05`, `52eb7a4`, `344bbe3`, `4ebb0b2`). |
| R17 | Studio follow-up features: withholding and payout calendar tour steps, the tour's Studio scenario, point-in-time rule inspection, JSON file import/export, host extensions | PLAN.md follow-ups | — | — | **Won't fix.** Roadmap features, not findings. They stay in PLAN.md. |

## Live instalment switch and earlier slices

| # | Finding | Source | Reproduces | Severity | Decision |
|---|---|---|---|---|---|
| L1 | The schedule tour anchor collides with slice 2 | live-switch deferred list | No | — | **Already fixed** by slice 2 (`nav:schedule` anchor). |
| L2 | Re-solve is not journaled as its own operation | live-switch deferred list | Yes | Low | **Won't fix.** Needs a design for journal entries. |
| L3 | Mixed live/forecast comparison: live shows remaining instalments, forecast shows all | live-switch deferred list | Yes | Low | **Won't fix.** No seeded scenario compares across modes. |
| L4 | Summary-instalment doc vs validator wording; adjustment wording | editor-followups Minors 3, 7 | Not re-checked | Nit | **Won't fix.** Wording only. |
| L5 | Seed and tour CI flakes (unsaved-guard two Backs, 375 px pager, back-value step 3) | editor-followups ledger, overnight log | No | — | **Already fixed** by the flaky-test session (`c1e2671`). |
| L6 | Studio walkthrough calendar race (`studio:add-calendar:bind`) | overnight log, lane D | No | — | **Already fixed** in `6f7d858`. |
| L7 | Rate driver settles only on exact text ("2.50" vs "2.5") | overnight log | No | — | **Already fixed** in `017f7cb`. |
| L8 | Unguarded `decodeURIComponent` in `currentRoute` | product-studio ledger T4 | No | — | **Already fixed.** `studio-routes.ts` decodes in a try. |
| L9 | A persisted workspace never picks up changed fixtures; the failed panel offers no reset | sqlite-rest plan follow-up | No | — | **Already fixed.** Top-up seeding and Workspace reset shipped with catalog and polish. |
| L10 | No upper bound on an advance's `through` (a long advance can hang the worker) | action-dialog S4 | Yes | Low | **Won't fix.** Deliberate input, and the dialog shows the range it runs. Recorded. |
| L11 | Import rollback non-atomic; non-JSON body 400/415 not 422; export lacks `exported_at` over REST | catalog-polish Plan 4 | Not re-checked | Nit | **Won't fix.** Brief-mandated or REST-only, with no browser effect. |
| L12 | Account-type minors: lenient parse paths, currency not checked at publish, unparsable stored doc breaks `list_types` | account-type-impl ledger | Not re-checked | Nit | **Won't fix.** Only the engine writes stored documents. Currency is checked when an account opens. |
| L13 | Holidays and seed-coverage minors: presence-only tests, stray comments, account-rule rows not in the report | catalog-polish ledger | Not re-checked | Nit | **Won't fix.** Test and comment notes. |
| L14 | Credit card revamp Task minors: one-edit-per-lineage not enforced in `save`, `setItem` failure leaves memory ahead, `readable()` not checking presentation | credit-card (revamp) ledger Tasks 1–3 | Partly | Nit | **Won't fix.** Callers use `editDraftFor`. The save failure is reported with Retry. |
| L15 | Action dialog minors: guard Escape while busy, openers focus on click, "Choose a target date." for an empty Run through | action-dialog ledger | Not re-checked | Nit | **Won't fix.** No reported effect. Most were addressed in the later dialog rework. |
| L16 | Revision history "revision ?" fallback; `pre` blocks not focusable | product-studio ledger T4 | No | — | **Already fixed.** The old Studio was replaced. The JSON `pre` is focusable and now named (R3). |
| L17 | Lazy-load the new Studio chunk | credit-card (revamp) deferred | No | — | **Already fixed.** The old Studio is gone, so there is no switch-off download. |
| L18 | Router accepts `presentation: null` against the schema | revamp deferred | Yes | Nit | **Won't fix.** Engine-only. No client sends null. |
| L19 | Engine-side create-only publish, raised again for the walkthroughs (each run creates a lineage) | overnight log | Yes | Low | **Won't fix**, as R1. Each run's name is unique (`nextRunNumber` over published and draft lineages). |
| L20 | Live switch skipped: validator kept lenient after Codex pass 2 | editor-followups ledger | Yes | Nit | **Won't fix.** Kept lenient on purpose, as logged. |
| L21 | `trace` hides accrual rows while the toggle is off; `fixable:false` still sends loaded fixed instalments; action input unit tokens unvalidated | account-type-impl Task 9 | Not re-checked | Nit | **Won't fix.** No user-visible effect reported. |
| L22 | `overview.chart` validated but not drawn | PLAN.md | — | — | **Excluded.** The account charts session owns this. |
| L23 | Flake-hardening pass for timing-sensitive tests | overnight log | No | — | **Already fixed** by the flaky-test session (`c1e2671`). |

## Reviews of this sweep

**Opus whole-branch review (on `d8622d6`).** It found two Important issues and five Minor ones, and all were fixed in `9c84504`:
- an open step in mismatch replayed the open, and lost its notice on reload;
- a reused opening step could stall the play;
- the revision re-check listened on a fake path;
- the open check missed label, opened_on and mode;
- the unfinished flag was not counted per workspace;
- the checkpoint poll re-rendered every tick.

One Minor was judged acceptable: the play-failure flash when the hash moves during the final click.

**Codex pass 1 (on `d8622d6`).** It found five P2s and one P3, all fixed in `9c84504`:
- publish recovery could adopt another draft's revision of the same name;
- the open-step resume (the same as Opus 1);
- unfinished edits persisted in the draft were not counted once the workspace unmounted;
- the same opening-step issue as Opus 2;
- an action row aimed at another transaction type could be taken over;
- Enter bypassed the Next button's disabled state.

**Codex pass 2 (on `9c84504`, the last).** It found one P2 and two P3s, all fixed in `31e150a`:
- recovery is now tied to the draft's own configuration and to its unchanged `updated_at`;
- a begun opening step is judged by its settings after the autosave;
- the loan schedule note no longer promises the last payment on the maturity date.

No third Codex pass was run, per the two-pass limit.

**Red-green pass.** After the reviews, every fix was proven by a test that fails without it ([evidence](findings-red-green-2026-12-17.md)). This pass added 15 tests (3 Bun, 12 e2e) and extended two, and took back W5, R4 and the parts of W3, M4, R2 and R5 that no test could fail. Two of the parts taken back had come from Codex pass 2: the `updated_at` check, and judging a begun opening step by its settings.
