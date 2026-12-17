# Test pyramid: fast CI without losing coverage

Date: 2026-12-17. Classification of every e2e run: [2026-12-17-e2e-classification.md](2026-12-17-e2e-classification.md).

## Problem

Every behaviour is checked through a browser. The Chromium Playwright gate on Pages takes about 17 minutes
(run 49990779879: job 19.4 min, e2e step 16.3 min, 268 passed, 56 test-minutes on 4 workers). Firefox and
WebKit run the same 269 tests again and take over 40 minutes (run 49986197870: 41.9 min). Most of those tests
check engine figures or pure TypeScript logic that already has, or easily could have, a unit test. Each e2e
test pays about 8 to 10 s just to boot the app and seed 23 live accounts.

## Targets

- Pages Chromium e2e step: 6 minutes or less wall-clock.
- `browsers.yml` (Firefox + WebKit): 12 minutes or less, running only tests tagged `@cross`.
- About 40 e2e journeys remain.
- Before and after times measured on real CI runs.

## Layers

| Layer | Tool | What belongs there |
|---|---|---|
| Rust | `cargo test` in `engine/src/tests` | engine figures, seed outcomes, publishing and opening bundles, API status codes and errors (`router.rs`, `service.rs`) |
| TS unit | `bun test src` (`*.test.ts`) | pure functions in `src/lib`, `src/components/**/**.ts`: draft editing, tour state machines, labels, formatting |
| Component | only if it is the cheapest route (see below) | rendering of one screen from given data |
| e2e | Playwright, `e2e/` | journeys across the worker/WASM/OPFS boundary, persistence and reload, the second-tab lock, offline, real keyboard and focus, layout geometry at 375 px, the production base path |
| e2e `@cross` | Playwright in Firefox and WebKit | smoke, OPFS persistence and reload, second-tab lock, offline, keyboard, one tour, the 375 px sweep |

## Rules

1. An e2e test is deleted only when a named unit test already asserts the same thing (cited in the commit
   message) or the replacement is added in the same commit. Merging several e2e tests into one journey that
   keeps every assertion counts as a replacement.
2. Every new unit test is shown red first: the behaviour is broken temporarily (a mutation), the test fails,
   the mutation is reverted. The evidence is recorded in `docs/superpowers/plans/2026-12-17-test-pyramid-evidence.md`.
3. A component-test harness (happy-dom, `@testing-library/react`, `user-event`, a bun preload, a fake API) is
   added only if it is the cheapest way to cover the class-C tests. Otherwise class-C checks are merged into
   fewer e2e journeys, one per screen, and the report says so.
4. The risks at the end of the classification stay covered by e2e.

## Stages

1. Biggest wins: `every-account-type` becomes one Rust test; the 2761.79 cluster goes (Rust covers it);
   tours are deduplicated to one account tour and one Studio tour plus geometry; `unsaved-guard` goes from
   11 tests to 2; `@cross` tags and a `browsers.yml` that runs only them; `timeout-minutes` on every job.
2. Class A to Rust, class B to bun, duplicates deleted with citations, across the remaining spec files.
3. Class C: merged journeys or a component harness, whichever is cheaper; `PLAN.md` and `docs/testing.md`.

Each stage passes the gates (`cargo test`, `bun test src`, `bun run build`, `bun run lint:api`, the remaining
e2e in Chromium and Firefox locally, `browsers.yml` in CI), an Opus whole-branch review and up to two Codex
passes, then goes through the controller's push slot.
