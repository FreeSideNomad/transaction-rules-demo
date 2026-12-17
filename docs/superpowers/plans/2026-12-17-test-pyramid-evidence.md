# Test pyramid: red-green evidence

| test | mutation | failure seen | green after revert |
|---|---|---|---|
| engine/src/repo/sqlite.rs::a_restored_snapshot_drops_every_later_write | `restore_snapshot` made a no-op (locks, returns Ok) | `assertion failed: block_on(store.account_type("reserve-v2")).unwrap().is_none()` | yes |
| e2e/isolation.spec.ts › the next test starts on the seeded workspace with empty local storage | `E2E_SKIP_RESTORE=1` (pages handed out without restoring the snapshot) | `Expected length: 11, Received length: 12` (the previous test's calendar revision) | yes |
