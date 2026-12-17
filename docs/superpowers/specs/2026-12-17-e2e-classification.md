# E2E classification (main at 3a913ce, 2026-12-17)

The `test()` calls give 269 runs. Classes:
- A: engine logic, can become a Rust test (29)
- B: pure TS logic, can become a bun unit test (75)
- C: rendering only, can become a component test (93)
- D: keep as e2e (72)

Dup: 91 runs are already covered by a unit test, or repeat another e2e path. This count overlaps the classes.

No component test harness exists yet: no happy-dom, jsdom or testing-library, and no `*.test.tsx` files.

| File | n | A | B | C | D | Dup | Note |
|---|---|---|---|---|---|---|---|
| account-chart | 8 | 1 | 0 | 4 | 3 | 2 | `chart.rs` has 35 tests |
| action-dialog | 6 | 0 | 2 | 3 | 1 | 2 | `action-summary.test` covers the summary strings |
| calendar-layout | 2 | 0 | 0 | 0 | 2 | 0 | geometry |
| catalog-opening | 2 | 2 | 0 | 0 | 0 | 2 | `fixed_positions.rs` and `p15_*.rs` have the figures |
| catalog | 1 | 1 | 0 | 0 | 0 | 1 | `catalog/mod.rs` has the 17 figures |
| configuration-editor | 15 | 3 | 6 | 5 | 1 | 5 | |
| credit-card | 3 | 1 | 0 | 0 | 2 | 1 | |
| currency-display | 5 | 0 | 1 | 0 | 4 | 1 | |
| every-account-type | 2 | 2 | 0 | 0 | 0 | 1 | 21 bundles published via Studio; the biggest time sink; can become one Rust loop |
| intro | 13 | 0 | 0 | 7 | 6 | 2 | |
| keyboard | 1 | 0 | 0 | 0 | 1 | 0 | |
| live-instalments | 5 | 2 | 1 | 2 | 0 | 2 | |
| narrow | 5 | 0 | 0 | 0 | 5 | 3 | merge into one 375 px sweep |
| offline | 1 | 0 | 0 | 0 | 1 | 0 | |
| presentation-editor | 9 | 1 | 5 | 2 | 1 | 3 | |
| presentation | 10 | 4 | 3 | 1 | 2 | 3 | the `__postApi` tests are engine tests |
| seed-coverage | 2 | 2 | 0 | 0 | 0 | 2 | `coverage.rs` proves it |
| seed-timing | 1 | 0 | 0 | 0 | 1 | 1 | always skipped; move it to a bench script |
| smoke | 10 | 4 | 0 | 2 | 4 | 6 | 2761.79 is asserted 5 times |
| studio-anchors | 3 | 0 | 0 | 3 | 0 | 1 | |
| studio-bind | 2 | 0 | 1 | 1 | 0 | 0 | |
| studio-calendars | 4 | 0 | 0 | 4 | 0 | 1 | |
| studio-catalog | 7 | 0 | 2 | 5 | 0 | 0 | |
| studio-compare | 4 | 2 | 1 | 1 | 0 | 1 | |
| studio-drivers | 4 | 0 | 2 | 1 | 1 | 2 | |
| studio-instalment | 3 | 0 | 1 | 2 | 0 | 0 | |
| studio-json | 12 | 0 | 6 | 6 | 0 | 4 | |
| studio-no-json | 1 | 0 | 0 | 0 | 1 | 0 | the flagship journey |
| studio-opening | 8 | 0 | 4 | 3 | 1 | 0 | |
| studio-play | 3 | 0 | 1 | 0 | 2 | 2 | |
| studio-publish | 13 | 0 | 8 | 4 | 1 | 3 | |
| studio-rates | 7 | 0 | 4 | 3 | 0 | 2 | |
| studio-revision | 5 | 0 | 2 | 3 | 0 | 1 | |
| studio-rules | 8 | 0 | 1 | 6 | 1 | 1 | |
| studio-schedules | 7 | 0 | 5 | 1 | 1 | 2 | |
| studio-screen | 4 | 0 | 1 | 3 | 0 | 0 | |
| studio-tour-loan | 3 | 0 | 1 | 1 | 1 | 1 | |
| studio-tour-savings | 5 | 0 | 4 | 0 | 1 | 3 | |
| studio-tour | 6 | 0 | 3 | 1 | 2 | 2 | |
| studio-walkthrough | 2 | 0 | 0 | 0 | 2 | 1 | |
| studio-workspace | 4 | 0 | 4 | 0 | 0 | 2 | |
| studio | 10 | 3 | 3 | 2 | 2 | 5 | |
| terms | 1 | 0 | 0 | 1 | 0 | 0 | |
| tour-list | 3 | 0 | 0 | 2 | 1 | 1 | |
| tour | 22 | 0 | 3 | 6 | 13 | 10 | `tours.rs` has the figures |
| unsaved-guard | 11 | 0 | 0 | 5 | 6 | 7 | the guard no longer exists; keep 2 |
| workspace | 6 | 1 | 0 | 3 | 2 | 2 | |

## Keep as e2e (about 40 journeys)
- the smoke list
- the reload and OPFS persistence tests: deposit, scenario, and workspace reset, export and import
- the second-tab lock
- offline
- keyboard
- one account tour
- one Studio tour
- studio-no-json
- publishing an edit
- the calendar publish journey
- the credit-card payment and waiver journey
- one live-mortgage journey
- a single 375 px sweep
- about 12 geometry checks: intro, the tour panel, calendar layout, currency overflow

## Top conversions
1. every-account-type: replace with one Rust test that publishes and opens all 21 bundles through the service.
2. The 2761.79 cluster: delete it, since the Rust tests already assert those figures. The cluster is the catalog loop, 4 smoke tests, live-instalments #1, presentation #2, catalog-opening ×2 and seed-coverage ×2.
3. Tour duplicates: keep one account tour and one Studio tour; move the state-machine checks to bun.
4. unsaved-guard: cut from 11 tests to 2.
5. studio-json, studio-publish and configuration-editor: move to pure-function tests. The `__postApi` presentation tests move to Rust.

## Risks to keep covered by e2e
- OPFS and SQLite worker persistence, and the Web Locks second-tab lock
- the WASM/worker contract: `__postApi` and `worker-fetch` serialisation, If-Match and ETags, and error mapping
- real browser behaviour: keystrokes versus selectOption, focus return, Tab order, bfcache, reduced motion, 375 px layout
- the production base path, the service worker and WASM loading: keep a tiny smoke test in all 3 browsers
- cross-layer drift: generate TS fixtures from Rust output, or keep one e2e per engine-facing screen
