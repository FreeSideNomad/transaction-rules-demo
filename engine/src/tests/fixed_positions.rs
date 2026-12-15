use crate::service::{OpeningRequest, Service};
use crate::repo::sqlite::SqliteStore;
use futures::executor::block_on;
use serde_json::{Value, json};
use std::sync::Arc;

/// Opens the balloon mortgage from engine inputs and previews one action on it.
fn solve(extra: Value, fixed: Value, adjust_final: bool) -> Result<Value, String> {
    let service = Service::new(Arc::new(SqliteStore::in_memory().unwrap()));
    block_on(service.ensure_seeded()).unwrap();
    let inputs = json!({
        "mode": "forecast", "opened_on": "2025-01-31", "currency": "USD",
        "properties": { "advance": "500000", "payment": "0" },
        "dates": { "end_date": "2030-06-30" },
        "calendars": ["US", "GB"]
    });
    let preview =
        block_on(service.preview_opening("balloon-mortgage-v1", OpeningRequest::Inputs(inputs)))
            .unwrap();
    let account =
        block_on(service.open_account("Balloon", preview["id"].as_str().unwrap(), None)).unwrap();
    let id = account["id"].as_str().unwrap().to_owned();
    let mut action = json!({
        "kind": "solve", "from": "2025-01-31", "fixed": fixed, "adjust_final": adjust_final
    });
    action["fixed_instalments"] = extra;
    block_on(service.preview_action(&id, 1, action))
        .map(|preview| preview["snapshot"].clone())
        .map_err(|error| error.detail)
}

#[test]
fn fixed_positions_fixes_the_last_instalment() {
    let view = solve(json!([{ "at": "last", "amount": "150000" }]), json!({}), true).unwrap();
    let rows = view["instalments"].as_array().unwrap();
    assert_eq!(rows.len(), 65);
    assert_eq!(rows[64]["date"], "2030-06-28");
    assert_eq!(rows[64]["amount"], "150000");
    assert_eq!(rows[64]["fixed"], true);
    assert_eq!(rows[0]["date"], "2025-02-28");
    assert_eq!(rows[0]["amount"], "6944.60");
}

#[test]
fn fixed_positions_fixes_the_first_count() {
    let view = solve(
        json!([{ "at": "first", "count": 2, "amount": "7000" }]),
        json!({}),
        true,
    )
    .unwrap();
    let rows = view["instalments"].as_array().unwrap();
    for row in &rows[..2] {
        assert_eq!(row["amount"], "7000");
        assert_eq!(row["fixed"], true);
    }
    assert_eq!(rows[2]["fixed"], false);
}

#[test]
fn fixed_positions_rejects_a_count_beyond_the_instalments() {
    let error = solve(
        json!([{ "at": "first", "count": 1000, "amount": "1" }]),
        json!({}),
        true,
    )
    .unwrap_err();
    assert_eq!(error, "There are only 65 instalments on or after 2025-01-31.");
}

#[test]
fn fixed_positions_rejects_a_date_fixed_twice() {
    let error = solve(
        json!([{ "at": "last", "amount": "150000" }]),
        json!({ "2030-06-28": "1" }),
        true,
    )
    .unwrap_err();
    assert_eq!(error, "The instalment on 2030-06-28 is fixed twice.");
}
