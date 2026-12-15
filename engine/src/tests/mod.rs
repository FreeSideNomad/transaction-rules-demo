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
