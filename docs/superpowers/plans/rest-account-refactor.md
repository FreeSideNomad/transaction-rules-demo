# REST API and shared account migration

Publish resumable checkpoints on `refactor/rest-account-api`. Each commit covers a verifiable slice. Keep the existing Pages release available while the shared workflow reaches parity.

- [x] Specify and test the versioned REST routes, response bodies, and errors. Keep Rust state private to the backend. Return preview IDs and require an account revision on writes.
- [x] Serve the REST routes from the Pages service worker and have React use a fetch client. Verify registration under the Pages base path, REST status codes, stale previews, retry behavior, and persistent state across reloads.
- [x] Move the bundled product models and opening inputs into versioned data. Add generic engine operations for posting history and replay, dated terms and rates, forecast scenarios, and instalment comparison. Establish parity on the existing regression fixtures before changing routes.
- [x] Open savings, mortgage, and a newly configured Account Type in the same UI. Start the bundled demos from their JSON seeds and point their existing links at the shared screen. Verify backdated adjustments, day ends, forecast scenario saves, and effective-dated terms with fresh data.
- [x] Remove the legacy product-specific Rust dispatch and UI. Verify both seed routes in a production build under the Pages base path.
- [ ] Verify the released Pages site after merging. The branch is on `main` (1c7f748) and the Pages action passed. In the Claude desktop browser pane the service worker does not register (`Failed to register a ServiceWorker … unknown error when fetching the script`), although the worker script and its imports return 200. Confirm both seed routes in desktop Chrome and Safari before closing this item.

REST paths are relative to the app's deployment base. GitHub Pages hosted the service worker, which used IndexedDB and invoked the Rust 0.3.1 WASM engine. A server can implement the same contract without a new React integration.

**Service worker retired (2026-12-14).** The [SQLite REST backend](2026-12-14-sqlite-rest-backend.md) replaced it: the same REST contract is now served by a Rust `axum` router in a dedicated worker, over SQLite in OPFS. The app unregisters the old `account-api-worker` registration on load and no longer reads its IndexedDB data. The open verification item above is moot; the Playwright end-to-end suite now gates each Pages release.

Existing IndexedDB records do not require migration. Leave existing stores intact and use a new workspace namespace for the refactored release. New accounts and published configurations persist within that workspace.
