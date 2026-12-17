# Test pyramid Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move checks out of Playwright into Rust and bun unit tests so the Pages e2e gate takes 6 minutes or less and Firefox + WebKit 12 minutes or less, without losing coverage.

**Architecture:** Spec: [2026-12-17-test-pyramid-design.md](../specs/2026-12-17-test-pyramid-design.md). Per-test dispositions come from [the classification](../specs/2026-12-17-e2e-classification.md); each task's implementer reads the e2e spec file(s) it owns, decides keep / move / merge / delete-with-citation for every `test(...)`, and records it.

**Tech Stack:** Rust (`engine/src/tests`, `crate::service::Service`, `seeded_store()`), bun test (`src/**/*.test.ts`), Playwright (`e2e/`), GitHub Actions.

## Global Constraints

- Never delete coverage silently: delete an e2e test only if a named unit test already asserts the same thing (cite it, `file::test_name`, in the commit message) or the replacement is added in the same commit.
- Every new unit test is red-green: mutate the code under test, show the new test fails, revert, show it passes. Append one line per test to `docs/superpowers/plans/2026-12-17-test-pyramid-evidence.md`: `test name | mutation | failing assertion | passes after revert`.
- The risks at the end of the classification stay covered by e2e.
- Gates: `cargo test -j 4 --manifest-path engine/Cargo.toml -- --test-threads 4`; `bun test src`; `bun run build`; `bun run lint:api` (4 warnings normal).
- Local Playwright: never use the repo's `playwright.config.ts` port; copy it to `playwright.local.config.ts`-style file in the scratchpad with port 4417+ and `--outDir dist-e2e-pyr`, keep `--mode e2e`. Run `bun run build:engine` first.
- Do not edit files in other worktrees. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Keep the remaining e2e spec text style: plain sentences as test titles.

---

### Task 1: every-account-type becomes one Rust test

**Files:** Create `engine/src/tests/every_account_type.rs`; modify `engine/src/tests/mod.rs`; delete `e2e/every-account-type.spec.ts`.

- [ ] Read `e2e/every-account-type.spec.ts` and `engine/src/seed.rs` (`bundle!` list) and `engine/src/service.rs`.
- [ ] Write a test that, for every bundle, publishes the configuration as a new lineage (`ui_<name>`, label + " (UI)", calendars bound as the e2e does), then opens an account through the service with the bundle's first seed form (`opened_on`, `mode`, `values`) and asserts it opens (status/record present) — the same observable the e2e asserted. Also assert at least 21 bundles.
- [ ] Red: break one thing the e2e relied on (e.g. skip calendar binding, or drop a field from the opening values) and show the test fails; revert; green. Record evidence.
- [ ] Delete the e2e spec. Commit.

### Task 2: the 2761.79 cluster and seed-figure duplicates

**Files:** `e2e/catalog.spec.ts`, `e2e/catalog-opening.spec.ts`, `e2e/seed-coverage.spec.ts`, `e2e/seed-timing.spec.ts`, `e2e/smoke.spec.ts` (the four 2761.79/next-payment tests), `e2e/live-instalments.spec.ts` #1, `e2e/presentation.spec.ts` #2. Rust: `engine/src/tests/{catalog,fixed_positions,coverage,live_instalments}.rs`.

- [ ] For each test, find the Rust test asserting the same figures. Where one exists, cite it. Where the figure or the API field the UI reads (e.g. `overview.summary_instalment`) is not asserted, add a Rust assertion red-green.
- [ ] Keep one smoke test that lists the seeded accounts and shows one mortgage's next payment in the UI (UI wiring of `summary_instalment`), merging the four smoke tests' UI-only assertions into it.
- [ ] `seed-timing` is always skipped: move it to `scripts/seed-timing.ts` or delete it citing that it never runs; say which.
- [ ] Commit with citations.

### Task 3: unsaved-guard from 11 tests to 2

**Files:** `e2e/unsaved-guard.spec.ts`; unit tests near `src/components/studio/draft-session.ts`.

- [ ] Keep 2 e2e: (a) edits survive leaving the draft by link, Back/Forward and reload with no prompt (merge tests 1, 2, 7, 8, 10, 11 assertions); (b) bfcache restore (test 9). Move logic checks (clean drafts ask nothing, publish removes the draft, new type kept in catalog) to bun tests on the draft-session/drafts functions or cite existing ones (`draft-session.test.ts`). Holiday/rate kept across leave can be merged into (a).
- [ ] Red-green evidence for new unit tests. Commit.

### Task 4: tour dedupe

**Files:** `e2e/tour.spec.ts`, `e2e/tour-list.spec.ts`, `e2e/studio-tour.spec.ts`, `e2e/studio-tour-savings.spec.ts`, `e2e/studio-tour-loan.spec.ts`, `e2e/studio-play.spec.ts`, `e2e/studio-walkthrough.spec.ts`; unit tests `src/components/tour/*.test.ts`, `src/components/studio/tour-drivers.test.ts`; Rust `engine/src/tests/{tours,studio_tours}.rs`.

- [ ] Keep: one account tour played end to end with Next (savings), with reload-resume, keyboard and 375 px docking folded in; one account tour by hand through a real dialog; one Studio tour end to end (savings) with reload mid-build and the publish refusal; the mortgage and card tours as one test each only if they reach UI not otherwise covered; the geometry checks at 375 px merged into one sweep (Task 5).
- [ ] Move state-machine checks (mismatch notice, reset/exit semantics, checkpoint waiting, back behaviour, featured order, checklist ticking) to bun tests on `studio-run.ts`, `tour-checklist`, `tour-drivers.ts`, or cite existing ones; figures to `tours.rs`/`studio_tours.rs`.
- [ ] Red-green evidence. Commit.

### Task 5: `@cross` tags, one 375 px sweep, workflows

**Files:** `e2e/narrow.spec.ts` and the 375 px tests, `e2e/smoke.spec.ts`, `e2e/offline.spec.ts`, `e2e/keyboard.spec.ts`, the kept account tour, `.github/workflows/browsers.yml`, `.github/workflows/pages.yml`.

- [ ] Merge narrow.spec's 5 tests and the tour 375 px geometry checks into one 375 px sweep (keeping every assertion).
- [ ] Tag `@cross` (Playwright `{ tag: '@cross' }`): smoke list, OPFS persistence + reload tests, second-tab lock, offline, keyboard, the one account tour, the 375 px sweep.
- [ ] `browsers.yml`: `bunx playwright test --project "$BROWSER" --grep @cross`; job `timeout-minutes: 20`, step 15. `pages.yml`: e2e step `timeout-minutes: 12`, build job `timeout-minutes: 25`.
- [ ] Commit. Push branch, `gh workflow run browsers.yml --ref <branch>`, record its run id and duration.

### Task 6 (stage 2): class A and B conversions

One sub-task per group, same procedure as above (read, decide each test, convert red-green or cite, delete or merge, commit): (a) studio-json, studio-publish, configuration-editor, studio-workspace; (b) presentation, presentation-editor, action-dialog, currency-display, credit-card, live-instalments; (c) studio, studio-opening, studio-rates, studio-schedules, studio-revision, studio-rules, studio-drivers, studio-compare, studio-catalog, studio-instalment, studio-bind, studio-screen, studio-anchors, studio-calendars; (d) account-chart, workspace, intro, terms, calendar-layout.

### Task 7 (stage 3): class C and docs

- [ ] Decide harness vs merged journeys on measured cost; implement.
- [ ] `docs/testing.md`: which layer each kind of check belongs in. `PLAN.md`: the new strategy with measured CI times and run ids.
