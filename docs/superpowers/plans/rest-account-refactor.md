# REST API and shared account migration

Publish resumable checkpoints on `refactor/rest-account-api`. Each commit covers a verifiable slice. Keep the existing Pages release available while the shared workflow reaches parity.

- [ ] Specify and test the versioned REST routes, response bodies, and errors. Keep Rust state private to the backend. Return preview IDs and require an account revision on writes.
- [ ] Serve the REST routes from the Pages service worker and have React use a fetch client. Verify registration under the Pages base path, REST status codes, stale previews, retry behavior, and persistent state across reloads.
- [ ] Move the bundled product models and opening inputs into versioned data. Add generic engine operations for posting history and replay, dated terms and rates, forecast scenarios, and instalment comparison. Establish parity on the existing regression fixtures before changing routes.
- [ ] Migrate existing browser records and deep links. Open savings, mortgage, and a newly configured Account Type in the same UI. Preserve backdated adjustment explanations, day ends, saved forecast scenarios, and effective-dated terms.
- [ ] Remove the legacy product-specific Rust dispatch and UI. Exercise the shared REST routes through Pages, then verify the released site after merging.

REST paths are relative to the app's deployment base. GitHub Pages hosts the service worker, which uses IndexedDB and invokes the Rust 0.3.1 WASM engine. A server can implement the same contract without a new React integration.
