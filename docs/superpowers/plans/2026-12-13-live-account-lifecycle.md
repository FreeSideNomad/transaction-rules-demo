# Live savings lifecycle implementation plan

**Goal.** Let users preview and post deposits, withdrawals, and dated margin changes, review the effects of back-valuation, and preview and confirm day end through the actual engine.

**Architecture.** React uses the existing typed worker API and IndexedDB revision guard. Rust upgrades the bundled live product compatibly by appending a withdrawal posting type. The ledger persists operation provenance with the opaque account state and posting history. Day-end preview uses the engine's pending token, and confirmation rolls that token before committing the candidate.

**Tech stack.** React, TypeScript, shadcn/ui, Zustand, Bun, Vite, IndexedDB, and transaction-rules 0.3.1 in WASM.

## Work

- [x] Add WASM acceptance cases for legacy-account compatibility, backdated and same-day withdrawal, invalid withdrawals, and the replay's previous and recalculated amounts. Append the withdrawal transaction type and retain legacy transaction indices. Validate positive cent amounts and sufficient funds, including intervening value dates on a backdated withdrawal.
- [x] Record the date, requested operation, replay period, related postings, and per-adjustment amounts with the committed result. Provide posting details that show original and related entries plus position changes in posting order. Keep existing ledger filters and let details surface related rows from outside the current filter.
- [x] Preview day end with engine pending and an isolated roll. Show the next business date, projected position totals, and new postings. Apply only after confirmation and check both the pending token and IndexedDB revision. Keep the original state on cancellation and recover from stale previews.
- [x] Verify native and WASM tests and the Pages-path production build. In an isolated browser origin, run a backdated withdrawal, inspect the recalculation after reload, preview and cancel day end, then preview and confirm it. Verify declining a withdrawal leaves the ledger intact.

## Boundaries

The current slice concerns the existing live savings product. The separate Forecast, Terms Studio, and catalog plans retain the wider product roadmap. Work stays local for review.

## Verification

The initial WASM check failed on the missing withdrawal operation. The completed checks cover same-day and backdated withdrawals, insufficient funds at the original value date and during replay, legacy snapshot upgrades, replay amount reconstruction, stale pending tokens, and ledger filtering and ordering.

In the local browser, verified withdrawal rejection, a backdated withdrawal with replay details after reload, day-end cancel and confirm, persistence of the new open day, and refresh of a stale pending preview after a posting in another tab. The WASM regression checks ascending Action date, then ascending Value date, including deposits entered out of value-date order. Ran native Rust tests, the WASM regression, and the static build at the GitHub Pages base path.
