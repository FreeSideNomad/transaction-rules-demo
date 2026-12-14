use crate::api_error::{ApiError, ApiResult};
use crate::repo::sqlite::SqliteStore;
use crate::repo::{Missing, RepoError};
use crate::service::Service;
use futures::executor::block_on;
use http::StatusCode;
use serde_json::{Value, json};
use std::sync::Arc;

const SEEDS: [(&str, &str); 3] = [
    ("tiered-savings", "tiered-savings-v2"),
    ("fixed-mortgage", "fixed-mortgage-v1"),
    ("calendar-mortgage", "calendar-mortgage-v1"),
];

fn empty() -> Service {
    Service::new(Arc::new(SqliteStore::in_memory().unwrap()))
}

fn seeded() -> Service {
    let service = empty();
    block_on(service.ensure_seeded()).unwrap();
    service
}

fn reserve() -> Value {
    json!({
        "name": "field_and_equipment_reserve",
        "positions": ["cash_on_hand"],
        "properties": ["operating_allowance"],
        "dates": ["review_date"],
        "rates": [],
        "transaction_types": [{
            "name": "receive_grant", "rules": [["Credit", "cash_on_hand"]], "maximum_precision": false
        }],
        "schedule_types": [],
        "scheduled_transactions": [],
        "triggered_transactions": [],
        "instalment": null
    })
}

fn reserve_inputs() -> Value {
    json!({
        "mode": "live", "opened_on": "2027-01-03",
        "properties": { "operating_allowance": "10" },
        "dates": { "review_date": "2027-06-01" },
        "opening_posting": { "transaction_type": "receive_grant", "amount": "125" }
    })
}

fn open_reserve(service: &Service) -> Value {
    let published = block_on(service.publish_type(reserve())).unwrap();
    let revision = published["product_revision"].as_str().unwrap();
    let preview = block_on(service.preview_opening(revision, reserve_inputs())).unwrap();
    assert!(preview["snapshot"].get("state").is_none());
    block_on(service.open_account("Reserve", preview["id"].as_str().unwrap(), None)).unwrap()
}

fn grant(amount: &str) -> Value {
    json!({ "kind": "post", "transaction_type": "receive_grant", "amount": amount, "value_date": "2027-01-03" })
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap()
}

#[track_caller]
fn failure<T: std::fmt::Debug>(result: ApiResult<T>, status: u16, code: &str) -> String {
    let error = result.unwrap_err();
    assert_eq!(
        (error.status.as_u16(), error.code),
        (status, code),
        "{}",
        error.detail
    );
    error.detail
}

#[test]
fn seeding_twice_leaves_the_bundled_types_and_accounts() {
    let service = seeded();
    block_on(service.ensure_seeded()).unwrap();

    let types = block_on(service.list_types()).unwrap();
    assert_eq!(
        types
            .iter()
            .map(|kind| text(&kind["product_revision"]))
            .collect::<Vec<_>>(),
        SEEDS.map(|(_, revision)| revision)
    );
    assert_eq!(
        types[2]["descriptor"]["calendars"],
        json!(["bank_fixture", "branch_fixture", "settlement_fixture"])
    );

    let accounts = block_on(service.list_accounts()).unwrap();
    assert_eq!(
        accounts
            .iter()
            .map(|account| text(&account["id"]))
            .collect::<Vec<_>>(),
        SEEDS.map(|(id, _)| id)
    );
    for account in &accounts {
        // Seed actions are part of the opening, so no revision has been spent.
        assert_eq!(account["revision"], 1);
        for hidden in ["state", "postings", "operations", "projection"] {
            assert!(account["snapshot"].get(hidden).is_none(), "{hidden}");
        }
    }
    assert_eq!(accounts[0]["label"], "Tiered Savings");
    assert_eq!(accounts[0]["snapshot"]["businessDate"], "2027-01-04");
    for mortgage in &accounts[1..] {
        let first = &mortgage["snapshot"]["instalments"][0];
        assert!(text(&first["amount"]).parse::<f64>().unwrap() > 0.0);
    }
    assert_eq!(
        accounts[2]["snapshot"]["instalments"][0]["date"],
        "2025-02-18"
    );
}

#[test]
fn account_detail_hides_state_and_carries_its_type() {
    let service = seeded();
    let detail = block_on(service.get_account("tiered-savings")).unwrap();
    assert_eq!(detail["record"]["revision"], 1);
    assert_eq!(detail["record"]["snapshot"]["currency"], "USD");
    assert!(detail["record"]["snapshot"].get("state").is_none());
    assert!(detail["record"]["snapshot"]["postings"].is_array());
    assert_eq!(
        detail["product"],
        block_on(service.get_type("tiered-savings-v2")).unwrap()
    );
    assert_eq!(
        detail["product"]["descriptor"]["transactionTypes"],
        json!(["deposit", "withdrawal"])
    );
}

#[test]
fn published_types_open_accounts() {
    let service = seeded();
    let account = open_reserve(&service);
    assert_eq!(account["label"], "Reserve");
    assert_eq!(account["revision"], 1);
    assert_eq!(account["snapshot"]["positions"][0]["amount"], "125");
    assert!(account["snapshot"].get("state").is_none());
    assert_eq!(block_on(service.list_types()).unwrap().len(), 4);
    assert_eq!(block_on(service.list_accounts()).unwrap().len(), 4);
}

#[test]
fn validating_a_type_returns_its_descriptor_without_publishing() {
    let service = empty();
    let descriptor = block_on(service.validate_type(reserve())).unwrap();
    assert_eq!(descriptor["positions"], json!(["cash_on_hand"]));
    assert!(block_on(service.list_types()).unwrap().is_empty());
    failure(
        block_on(service.validate_type(json!({ "name": "incomplete" }))),
        422,
        "engine_rejected",
    );
    failure(
        block_on(service.publish_type(json!({}))),
        422,
        "engine_rejected",
    );
    assert!(block_on(service.list_types()).unwrap().is_empty());
}

#[test]
fn opening_accepts_only_supported_currency_codes() {
    let service = seeded();
    let account = open_reserve(&service);
    let revision = text(&account["snapshot"]["productRevision"]).to_owned();
    for currency in [json!("ZZZ"), json!("usd"), json!(""), json!(1), Value::Null] {
        let mut inputs = reserve_inputs();
        inputs["currency"] = currency;
        let detail = failure(
            block_on(service.preview_opening(&revision, inputs)),
            422,
            "invalid_currency",
        );
        assert_eq!(detail, "Select a supported ISO currency code.");
    }
    let mut inputs = reserve_inputs();
    inputs["currency"] = json!("CAD");
    let preview = block_on(service.preview_opening(&revision, inputs.clone())).unwrap();
    assert_eq!(preview["snapshot"]["currency"], "CAD");
    // The type is looked up before the currency is checked.
    inputs["currency"] = json!("ZZZ");
    failure(
        block_on(service.preview_opening("missing", inputs)),
        404,
        "account_type_not_found",
    );
}

#[test]
fn applying_a_preview_is_idempotent_and_refuses_stale_revisions() {
    let service = seeded();
    let account = open_reserve(&service);
    let id = text(&account["id"]);
    let first = block_on(service.preview_action(id, 1, grant("25"))).unwrap();
    assert!(first["snapshot"].get("state").is_none());
    let second = block_on(service.preview_action(id, 1, grant("5"))).unwrap();

    let applied = block_on(service.apply_action(id, 1, text(&first["id"]))).unwrap();
    assert_eq!(applied["revision"], 2);
    assert_eq!(applied["snapshot"]["positions"][0]["amount"], "150");
    assert!(applied["snapshot"].get("state").is_none());
    let replay = block_on(service.apply_action(id, 1, text(&first["id"]))).unwrap();
    assert_eq!(replay, applied);

    let detail = failure(
        block_on(service.apply_action(id, 1, text(&second["id"]))),
        412,
        "revision_conflict",
    );
    assert_eq!(
        detail,
        "This account changed in another tab. Review a fresh preview before applying."
    );
    failure(
        block_on(service.preview_action(id, 1, grant("5"))),
        412,
        "revision_conflict",
    );
}

#[test]
fn a_forecast_preview_keeps_its_projection_until_applied() {
    let service = seeded();
    let preview = block_on(service.preview_action(
        "fixed-mortgage",
        1,
        json!({ "kind": "solve", "from": "2025-01-15", "fixed": { "2025-02-15": "3000" }, "adjust_final": true }),
    ))
    .unwrap();
    assert!(preview["snapshot"]["projection"]["payment"].is_string());
    let applied =
        block_on(service.apply_action("fixed-mortgage", 1, text(&preview["id"]))).unwrap();
    assert!(applied["snapshot"].get("projection").is_none());
    assert!(applied["snapshot"].get("state").is_none());
    assert_eq!(applied["snapshot"]["instalments"][0]["amount"], "3000");
    let replay = block_on(service.apply_action("fixed-mortgage", 1, text(&preview["id"]))).unwrap();
    assert_eq!(replay, applied);
}

#[test]
fn overrides_are_named_after_the_revision_they_change() {
    let service = seeded();
    let preview = block_on(service.preview_action(
        "tiered-savings",
        1,
        json!({
            "kind": "override", "id": "chosen-by-client", "from": "2027-01-02",
            "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }
        }),
    ))
    .unwrap();
    block_on(service.apply_action("tiered-savings", 1, text(&preview["id"]))).unwrap();
    let terms = block_on(service.terms("tiered-savings", "2027-01-04")).unwrap();
    assert_eq!(terms["overrides"][0]["id"], "override-r1");
    assert_eq!(terms["overrides"].as_array().unwrap().len(), 1);
}

#[test]
fn engine_rejections_carry_the_engine_message() {
    let service = seeded();
    let detail = failure(
        block_on(service.preview_action(
            "tiered-savings",
            1,
            json!({ "kind": "post", "transaction_type": "daily_interest", "amount": "25", "value_date": "2027-01-04" }),
        )),
        422,
        "engine_rejected",
    );
    assert!(
        detail.contains("unavailable for external posting"),
        "{detail}"
    );
    failure(
        block_on(service.preview_action("tiered-savings", 1, json!({ "kind": "unknown" }))),
        422,
        "engine_rejected",
    );
    let detail = failure(
        block_on(service.terms("tiered-savings", "2026-01-01")),
        422,
        "engine_rejected",
    );
    assert_eq!(
        detail,
        "Choose an as-of date on or after the account opened."
    );
    failure(
        block_on(service.terms("tiered-savings", "2027-13-01")),
        422,
        "engine_rejected",
    );
}

#[test]
fn missing_resources_are_named() {
    let service = seeded();
    let detail = failure(
        block_on(service.get_type("missing")),
        404,
        "account_type_not_found",
    );
    assert_eq!(detail, "This Account Type revision is unavailable.");
    let detail = failure(
        block_on(service.get_account("missing")),
        404,
        "account_not_found",
    );
    assert_eq!(detail, "This account is unavailable.");
    failure(
        block_on(service.terms("missing", "2027-01-01")),
        404,
        "account_not_found",
    );
    failure(
        block_on(service.postings("missing", 0, 10)),
        404,
        "account_not_found",
    );
    failure(
        block_on(service.preview_action("missing", 1, grant("1"))),
        404,
        "account_not_found",
    );
    let detail = failure(
        block_on(service.open_account("Nothing", "missing", None)),
        404,
        "preview_not_found",
    );
    assert_eq!(detail, "The requested preview is unavailable.");
    failure(
        block_on(service.apply_action("tiered-savings", 1, "missing")),
        404,
        "preview_not_found",
    );
}

#[test]
fn postings_are_paged() {
    let service = seeded();
    let detail = block_on(service.get_account("tiered-savings")).unwrap();
    let all = detail["record"]["snapshot"]["postings"].as_array().unwrap();
    let page = block_on(service.postings("tiered-savings", 0, 2)).unwrap();
    assert_eq!(page["items"].as_array().unwrap().len(), 2);
    assert_eq!(page["offset"], 0);
    assert_eq!(page["total"], all.len());
    let next = block_on(service.postings("tiered-savings", 1, 1)).unwrap();
    assert_eq!(next["items"], json!([all[1]]));
    let forecast = block_on(service.postings("fixed-mortgage", 0, 50)).unwrap();
    assert_eq!(forecast, json!({ "items": [], "offset": 0, "total": 0 }));
}

#[test]
fn reset_then_seeding_restores_the_seed_state() {
    let service = seeded();
    let before = block_on(service.list_accounts()).unwrap();
    let account = open_reserve(&service);
    block_on(service.reset()).unwrap();
    assert!(block_on(service.list_types()).unwrap().is_empty());
    assert!(block_on(service.list_accounts()).unwrap().is_empty());
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(service.list_accounts()).unwrap(), before);
    failure(
        block_on(service.get_account(text(&account["id"]))),
        404,
        "account_not_found",
    );
}

#[test]
fn errors_are_uncached_json_and_hide_storage_details() {
    use axum::response::IntoResponse;

    let response =
        ApiError::new(StatusCode::IM_A_TEAPOT, "teapot", "Short and stout.").into_response();
    assert_eq!(response.status(), StatusCode::IM_A_TEAPOT);
    assert_eq!(response.headers()["cache-control"], "no-store");
    assert_eq!(response.headers()["content-type"], "application/json");
    let body = block_on(axum::body::to_bytes(response.into_body(), 1024)).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({ "code": "teapot", "detail": "Short and stout." })
    );

    let storage = ApiError::from(RepoError::Storage("disk path /secret".into()));
    assert_eq!(storage.status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(storage.code, "internal_error");
    assert_eq!(
        storage.detail,
        "The account service could not complete the request."
    );
    assert_eq!(
        ApiError::from(RepoError::NotFound(Missing::Preview)).status,
        StatusCode::NOT_FOUND
    );
}

#[test]
fn descriptors_come_from_the_running_engine() {
    use crate::repo::{AccountTypes, NewAccountType};

    let store = Arc::new(SqliteStore::in_memory().unwrap());
    let stale = NewAccountType {
        revision: Some("reserve-v1".into()),
        configuration: reserve(),
        descriptor: json!({ "name": "from an older engine" }),
        presentation: None,
    };
    block_on(store.insert_account_type(stale)).unwrap();
    let service = Service::new(store);
    let fresh = block_on(service.validate_type(reserve())).unwrap();
    assert_eq!(
        block_on(service.get_type("reserve-v1")).unwrap()["descriptor"],
        fresh
    );
    assert_eq!(
        block_on(service.list_types()).unwrap()[0]["descriptor"],
        fresh
    );
}
