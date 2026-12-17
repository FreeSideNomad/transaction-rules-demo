#[cfg(not(target_family = "wasm"))]
mod conformance;
#[cfg(not(target_family = "wasm"))]
mod catalog;
mod chart;
mod coverage;
mod credit_card;
mod every_account_type;
mod fixed_positions;
#[cfg(not(target_family = "wasm"))]
mod holiday_fixtures;
mod live_instalments;
mod regression;
mod router;
mod service;
mod studio_tours;
mod tours;
#[cfg(not(target_family = "wasm"))]
mod ui_fixtures;

use serde_json::json;

#[test]
fn engine_call_describes_a_new_configuration() {
    let request = json!({
        "operation": "describe_account_type",
        "configuration": {
            "name": "reserve", "positions": ["cash"], "properties": [], "dates": [],
            "rates": [], "transaction_types": [], "schedule_types": [],
            "scheduled_transactions": [], "triggered_transactions": [], "instalment": null
        }
    });
    let response = crate::engine_call(request).unwrap();
    assert_eq!(response["positions"], json!(["cash"]));
}

/// A private copy of a workspace seeded with every demo bundle. The demo seeds replay a
/// year of history, so seeding once per test binary and copying the database (SQLite's
/// backup API, milliseconds) replaces seeding afresh in every test that needs the demo.
#[cfg(not(target_family = "wasm"))]
pub(crate) fn seeded_store() -> crate::repo::sqlite::SqliteStore {
    use crate::repo::sqlite::SqliteStore;
    use crate::service::Service;
    use std::sync::{Arc, OnceLock};
    static TEMPLATE: OnceLock<Arc<SqliteStore>> = OnceLock::new();
    TEMPLATE
        .get_or_init(|| {
            let template = Arc::new(SqliteStore::in_memory().unwrap());
            futures::executor::block_on(Service::new(template.clone()).ensure_seeded()).unwrap();
            template
        })
        .copy()
        .unwrap()
}

/// The wasm build of rusqlite has no backup API, so there each call seeds its own store.
#[cfg(target_family = "wasm")]
pub(crate) fn seeded_store() -> crate::repo::sqlite::SqliteStore {
    use crate::repo::sqlite::SqliteStore;
    use crate::service::Service;
    use std::sync::Arc;
    let store = Arc::new(SqliteStore::in_memory().unwrap());
    futures::executor::block_on(Service::new(store.clone()).ensure_seeded()).unwrap();
    Arc::try_unwrap(store).ok().unwrap()
}
