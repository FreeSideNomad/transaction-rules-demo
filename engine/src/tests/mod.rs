#[cfg(not(target_family = "wasm"))]
mod conformance;
#[cfg(not(target_family = "wasm"))]
mod catalog;
mod coverage;
mod credit_card;
mod fixed_positions;
#[cfg(not(target_family = "wasm"))]
mod holiday_fixtures;
mod regression;
mod router;
mod service;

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
