use crate::api_error::{ApiError, ApiResult};
use crate::presentation::recipe::OpeningForm;
use crate::presentation::{Diagnostic, Mode, display_name};
use crate::repo::sqlite::SqliteStore;
use crate::repo::{Missing, RepoError};
use crate::service::{ComparisonTarget, OpeningRequest, Publication, Service};
use futures::executor::block_on;
use http::StatusCode;
use rust_decimal::Decimal;
use serde_json::{Value, json};
use std::str::FromStr;
use std::sync::Arc;

/// Every seeded account as (id, product revision), in seeding order.
fn seeds() -> Vec<(String, String)> {
    let mut seeds = Vec::new();
    for bundle in crate::seed::BUNDLES.iter() {
        for seed in bundle.seeds().unwrap() {
            seeds.push((seed.id, seed.product_revision));
        }
    }
    seeds
}

/// The revisions of the bundles, once each, in seeding order.
fn seeded_revisions() -> Vec<String> {
    let mut revisions: Vec<String> = Vec::new();
    for (_, revision) in seeds() {
        if !revisions.contains(&revision) {
            revisions.push(revision);
        }
    }
    revisions
}

/// The calendar records the bundles seed: a body that two configurations share is
/// stored once, as the store reuses a revision whose body is unchanged.
fn seeded_calendar_count() -> usize {
    let mut bodies: Vec<Value> = Vec::new();
    for bundle in crate::seed::BUNDLES.iter() {
        let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
        for body in configuration["calendars"].as_array().into_iter().flatten() {
            if !bodies.contains(body) {
                bodies.push(body.clone());
            }
        }
    }
    bodies.len()
}

fn empty() -> Service {
    Service::new(Arc::new(SqliteStore::in_memory().unwrap()))
}

fn seeded() -> Service {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    service
}

#[test]
fn a_seeded_workspace_receives_bundles_it_is_missing() {
    let service = empty();
    // An older release seeded this workspace before any of today's bundles existed.
    block_on(service.store_for_tests().mark_seeded()).unwrap();
    block_on(service.ensure_seeded()).unwrap();
    for (account, revision) in seeds() {
        assert!(
            block_on(service.store_for_tests().account(&account))
                .unwrap()
                .is_some(),
            "{account}"
        );
        assert!(
            block_on(service.store_for_tests().account_type(&revision))
                .unwrap()
                .is_some(),
            "{revision}"
        );
    }
    // Running it again adds nothing.
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(
        block_on(service.store_for_tests().accounts())
            .unwrap()
            .len(),
        seeds().len()
    );
}

#[test]
fn the_top_up_leaves_a_bundle_alone_when_its_revision_exists() {
    let service = seeded();
    let account_count = block_on(service.store_for_tests().accounts())
        .unwrap()
        .len();
    // Same revisions, no new accounts: nothing is re-seeded.
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(
        block_on(service.store_for_tests().accounts())
            .unwrap()
            .len(),
        account_count
    );
}

#[test]
fn the_top_up_adds_a_moved_revision_and_leaves_the_account_an_older_release_seeded() {
    let service = empty();
    // An older release seeded Tiered Savings on the tiered_savings lineage, before the
    // monthly-interest revision it now opens on existed.
    block_on(service.store_for_tests().mark_seeded()).unwrap();
    let older = block_on(
        service.publish_type(publication(
            serde_json::from_str(include_str!("../../fixtures/tiered-savings-v2.json")).unwrap(),
            Some(
                serde_json::from_str(include_str!(
                    "../../fixtures/tiered-savings.presentation.json"
                ))
                .unwrap(),
            ),
        )),
    )
    .unwrap();
    let older = text(&older["product_revision"]).to_owned();
    let values = [("initial_deposit", "10000"), ("margin_percent", "0")];
    let preview =
        block_on(service.preview_opening(&older, form(Some(Mode::Live), "2026-01-02", &values)))
            .unwrap();
    block_on(service.open_account(
        "Tiered Savings",
        text(&preview["id"]),
        Some("tiered-savings".into()),
    ))
    .unwrap();
    block_on(service.ensure_seeded()).unwrap();
    let account = block_on(service.get_account("tiered-savings")).unwrap();
    assert_eq!(account["product"]["product_revision"], older.as_str());
    assert!(
        block_on(
            service
                .store_for_tests()
                .account_type("tiered-savings-monthly-v1")
        )
        .unwrap()
        .is_some()
    );
    // The tour on that revision opens.
    block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    // Every other seeded account is there once.
    assert_eq!(
        block_on(service.store_for_tests().accounts())
            .unwrap()
            .len(),
        seeds().len() + 1
    );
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

fn raw(inputs: Value) -> OpeningRequest {
    OpeningRequest::Inputs(inputs)
}

fn form(mode: Option<Mode>, opened_on: &str, values: &[(&str, &str)]) -> OpeningRequest {
    OpeningRequest::Form(OpeningForm {
        mode,
        opened_on: opened_on.into(),
        currency: None,
        calendars: None,
        values: values
            .iter()
            .map(|(id, value)| (id.to_string(), value.to_string()))
            .collect(),
    })
}

fn open_reserve(service: &Service) -> Value {
    let published = block_on(service.publish_type(publication(reserve(), None))).unwrap();
    let revision = published["product_revision"].as_str().unwrap();
    let preview = block_on(service.preview_opening(revision, raw(reserve_inputs()))).unwrap();
    assert!(preview["snapshot"].get("state").is_none());
    block_on(service.open_account("Reserve", preview["id"].as_str().unwrap(), None)).unwrap()
}

fn grant(amount: &str) -> Value {
    json!({ "kind": "post", "transaction_type": "receive_grant", "amount": amount, "value_date": "2027-01-03" })
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap()
}

pub(super) fn publication(configuration: Value, presentation: Option<Value>) -> Publication {
    Publication {
        configuration,
        presentation,
        base_revision: None,
        note: None,
        calendars: None,
    }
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

    let types = block_on(service.list_types(None)).unwrap();
    assert_eq!(
        types
            .iter()
            .map(|kind| text(&kind["product_revision"]))
            .collect::<Vec<_>>(),
        seeded_revisions()
    );
    assert_eq!(
        types[3]["descriptor"]["calendars"],
        json!(["bank_fixture", "branch_fixture", "settlement_fixture"])
    );

    let accounts = block_on(service.list_accounts()).unwrap();
    assert_eq!(
        accounts
            .iter()
            .map(|account| text(&account["id"]))
            .collect::<Vec<_>>(),
        seeds().into_iter().map(|(id, _)| id).collect::<Vec<_>>()
    );
    for account in &accounts {
        // Seed actions are part of the opening, so no revision has been spent.
        assert_eq!(account["revision"], 1);
        for hidden in ["state", "postings", "operations", "projection"] {
            assert!(account["snapshot"].get(hidden).is_none(), "{hidden}");
        }
    }
    assert_eq!(accounts[0]["label"], "Tiered Savings");
    // The seeded history runs to the end of 2026.
    assert_eq!(accounts[0]["snapshot"]["businessDate"], "2026-12-31");
    // accounts[1] is the savings forecast, which has no instalments; then the fixed mortgage,
    // its forecast twin and the calendar mortgage.
    for mortgage in &accounts[2..5] {
        let first = &mortgage["snapshot"]["instalments"][0];
        assert!(text(&first["amount"]).parse::<f64>().unwrap() > 0.0);
    }
    assert_eq!(accounts[3]["id"], "fixed-mortgage-forecast");
    assert_eq!(
        accounts[4]["snapshot"]["instalments"][0]["date"],
        "2026-02-17"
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
        block_on(service.get_type("tiered-savings-monthly-v1")).unwrap()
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
    assert_eq!(
        block_on(service.list_types(None)).unwrap().len(),
        seeded_revisions().len() + 1
    );
    assert_eq!(
        block_on(service.list_accounts()).unwrap().len(),
        seeds().len() + 1
    );
}

#[test]
fn validating_a_type_returns_its_descriptor_without_publishing() {
    let service = empty();
    let checked = block_on(service.validate_type(reserve(), None)).unwrap();
    assert_eq!(checked["descriptor"]["positions"], json!(["cash_on_hand"]));
    assert_eq!(checked["display"]["positions"][0]["label"], "Cash on hand");
    assert!(block_on(service.list_types(None)).unwrap().is_empty());
    failure(
        block_on(service.validate_type(json!({ "name": "incomplete" }), None)),
        422,
        "configuration_invalid",
    );
    failure(
        block_on(service.publish_type(publication(json!({}), None))),
        422,
        "configuration_invalid",
    );
    assert!(block_on(service.list_types(None)).unwrap().is_empty());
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
            block_on(service.preview_opening(&revision, raw(inputs))),
            422,
            "invalid_currency",
        );
        assert_eq!(detail, "Select a supported ISO currency code.");
    }
    let mut inputs = reserve_inputs();
    inputs["currency"] = json!("CAD");
    let preview = block_on(service.preview_opening(&revision, raw(inputs.clone()))).unwrap();
    assert_eq!(preview["snapshot"]["currency"], "CAD");
    // The type is looked up before the currency is checked.
    inputs["currency"] = json!("ZZZ");
    failure(
        block_on(service.preview_opening("missing", raw(inputs))),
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
        "fixed-mortgage-forecast",
        1,
        json!({ "kind": "solve", "from": "2026-01-15", "fixed": { "2026-02-15": "3000" }, "adjust_final": true }),
    ))
    .unwrap();
    assert!(preview["snapshot"]["projection"]["payment"].is_string());
    let applied =
        block_on(service.apply_action("fixed-mortgage-forecast", 1, text(&preview["id"]))).unwrap();
    assert!(applied["snapshot"].get("projection").is_none());
    assert!(applied["snapshot"].get("state").is_none());
    assert_eq!(applied["snapshot"]["instalments"][0]["amount"], "3000");
    let replay =
        block_on(service.apply_action("fixed-mortgage-forecast", 1, text(&preview["id"]))).unwrap();
    assert_eq!(replay, applied);
}

#[test]
fn overrides_are_named_after_the_revision_they_change() {
    let service = seeded();
    let preview = block_on(service.preview_action(
        "tiered-savings",
        1,
        json!({
            "kind": "override", "id": "chosen-by-client", "from": "2026-12-29",
            "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }
        }),
    ))
    .unwrap();
    block_on(service.apply_action("tiered-savings", 1, text(&preview["id"]))).unwrap();
    let terms = block_on(service.terms("tiered-savings", "2026-12-31")).unwrap();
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
    let forecast = block_on(service.postings("fixed-mortgage-forecast", 0, 50)).unwrap();
    assert_eq!(forecast, json!({ "items": [], "offset": 0, "total": 0 }));
}

#[test]
fn reset_then_seeding_restores_the_seed_state() {
    let service = seeded();
    let before = block_on(service.list_accounts()).unwrap();
    let account = open_reserve(&service);
    block_on(service.reset()).unwrap();
    assert!(block_on(service.list_types(None)).unwrap().is_empty());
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

    let invalid = ApiError::invalid(
        "opening_invalid",
        "Check.",
        vec![Diagnostic::new("/form/mode", "mode_unavailable", "No.")],
    )
    .into_response();
    assert_eq!(invalid.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let body = block_on(axum::body::to_bytes(invalid.into_body(), 1024)).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({ "code": "opening_invalid", "detail": "Check.", "diagnostics": [
            { "path": "/form/mode", "code": "mode_unavailable", "message": "No." }
        ] })
    );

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
        lineage: "reserve".into(),
        base_revision: None,
        note: None,
        calendars: vec![],
    };
    block_on(store.insert_account_type(stale)).unwrap();
    let service = Service::new(store);
    let fresh = block_on(service.validate_type(reserve(), None)).unwrap()["descriptor"].clone();
    assert_eq!(
        block_on(service.get_type("reserve-v1")).unwrap()["descriptor"],
        fresh
    );
    assert_eq!(
        block_on(service.list_types(None)).unwrap()[0]["descriptor"],
        fresh
    );
}

fn stored() -> (Arc<SqliteStore>, Service) {
    let store = Arc::new(SqliteStore::in_memory().unwrap());
    let service = Service::new(store.clone());
    (store, service)
}

fn count_previews(store: &SqliteStore) -> i64 {
    store
        .connection()
        .query_row("SELECT COUNT(*) FROM previews", [], |row| row.get(0))
        .unwrap()
}

fn fixture(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

#[track_caller]
fn diagnostics<T: std::fmt::Debug>(result: ApiResult<T>, code: &str) -> Vec<Diagnostic> {
    let error = result.unwrap_err();
    assert_eq!(
        (error.status.as_u16(), error.code),
        (422, code),
        "{}",
        error.detail
    );
    error.diagnostics
}

fn decimal(value: &Value) -> Decimal {
    Decimal::from_str(text(value)).unwrap().normalize()
}

fn amounts(rows: &Value, key: &str) -> Vec<(String, Decimal)> {
    rows.as_array()
        .unwrap()
        .iter()
        .map(|row| (text(&row[key]).to_owned(), decimal(&row["amount"])))
        .collect()
}

fn postings(snapshot: &Value) -> Vec<(String, String, Decimal)> {
    snapshot["postings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| {
            let kind = text(&row["type"]).to_owned();
            let date = text(&row["valueDate"]).to_owned();
            (kind, date, decimal(&row["amount"]))
        })
        .collect()
}

/// Opens from engine inputs, then applies one action.
fn open_raw(service: &Service, revision: &str, inputs: Value, action: Value) -> Value {
    open_raw_through(service, revision, inputs, &[action])
}

/// Opens from raw inputs, then applies the actions in order, one per revision.
fn open_raw_through(service: &Service, revision: &str, inputs: Value, actions: &[Value]) -> Value {
    let preview = block_on(service.preview_opening(revision, raw(inputs))).unwrap();
    assert!(preview.get("opening").is_none());
    let account = block_on(service.open_account("Raw", text(&preview["id"]), None)).unwrap();
    let id = text(&account["id"]).to_owned();
    for (index, action) in actions.iter().enumerate() {
        let revision = index as i64 + 1;
        let preview = block_on(service.preview_action(&id, revision, action.clone())).unwrap();
        block_on(service.apply_action(&id, revision, text(&preview["id"]))).unwrap();
    }
    block_on(service.get_account(&id)).unwrap()["record"]["snapshot"].clone()
}

#[test]
fn seeded_accounts_equal_the_raw_input_openings() {
    let service = seeded();
    let snapshot =
        |id: &str| block_on(service.get_account(id)).unwrap()["record"]["snapshot"].clone();

    let seeded = snapshot("fixed-mortgage-forecast");
    let opened = open_raw(
        &service,
        "fixed-mortgage-v1",
        json!({
            "mode": "forecast", "opened_on": "2026-01-15", "currency": "USD",
            "properties": { "advance": "500000", "payment": "0" },
            "dates": { "end_date": "2056-01-15" }
        }),
        json!({ "kind": "solve", "from": "2026-01-15", "fixed": {}, "adjust_final": true }),
    );
    assert_eq!(
        amounts(&seeded["instalments"], "date"),
        amounts(&opened["instalments"], "date")
    );
    assert_eq!(
        amounts(&seeded["positions"], "name"),
        amounts(&opened["positions"], "name")
    );

    let seeded = snapshot("tiered-savings");
    // The seed's own actions, applied one by one to the raw opening.
    let seed: Value =
        serde_json::from_str(include_str!("../../fixtures/tiered-savings.seed.json")).unwrap();
    let opened = open_raw_through(
        &service,
        "tiered-savings-monthly-v1",
        json!({
            "mode": "live", "opened_on": "2026-01-02", "currency": "USD",
            "properties": { "margin": "0" },
            "opening_posting": { "transaction_type": "deposit", "amount": "10000" }
        }),
        seed["actions"].as_array().unwrap(),
    );
    assert_eq!(
        amounts(&seeded["positions"], "name"),
        amounts(&opened["positions"], "name")
    );
    assert!(!postings(&seeded).is_empty());
    assert_eq!(postings(&seeded), postings(&opened));
}

#[test]
fn form_preview_echoes_the_expansion() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    let values = [("loan_amount", "250000"), ("term_years", "25")];
    let preview = block_on(service.preview_opening(
        "fixed-mortgage-v1",
        form(Some(Mode::Forecast), "2025-01-15", &values),
    ))
    .unwrap();
    assert_eq!(
        preview["opening"]["inputs"]["dates"]["end_date"],
        "2050-01-15"
    );
    assert_eq!(preview["opening"]["steps"][0]["kind"], "solve");
    assert!(decimal(&preview["snapshot"]["instalments"][0]["amount"]) > Decimal::ZERO);
    assert!(preview["snapshot"].get("state").is_none());

    // The stored preview is the solved one.
    let account = block_on(service.open_account("Solved", text(&preview["id"]), None)).unwrap();
    assert_eq!(account["revision"], 1);
    assert_eq!(
        account["snapshot"]["instalments"],
        preview["snapshot"]["instalments"]
    );
    assert_eq!(count_previews(&store), seeds().len() as i64 + 1);
}

#[test]
fn form_errors_are_422_opening_invalid() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    let before = count_previews(&store);

    let found = diagnostics(
        block_on(service.preview_opening("fixed-mortgage-v1", form(None, "2025-01-15", &[]))),
        "opening_invalid",
    );
    assert_eq!(found[0].path, "/form/values/loan_amount");

    // An unsupported currency is reported with the other problems.
    let mut request = form(None, "2025-01-15", &[]);
    if let OpeningRequest::Form(form) = &mut request {
        form.currency = Some("ZZZ".into());
    }
    let found = diagnostics(
        block_on(service.preview_opening("fixed-mortgage-v1", request)),
        "opening_invalid",
    );
    let paths: Vec<_> = found.iter().map(|d| d.path.as_str()).collect();
    assert_eq!(paths, ["/form/values/loan_amount", "/form/currency"]);
    assert_eq!(count_previews(&store), before);
}

#[test]
fn a_step_the_engine_rejects_stores_no_preview() {
    let (store, service) = stored();
    let document = json!({
        "presentation_version": 1,
        "opening": { "steps": [{ "kind": "advance", "to": { "source": "fixed", "value": "2020-01-01" } }] }
    });
    let published = block_on(service.publish_type(publication(reserve(), Some(document)))).unwrap();
    let values = [("property:operating_allowance", "10")];
    failure(
        block_on(service.preview_opening(
            text(&published["product_revision"]),
            form(None, "2027-01-03", &values),
        )),
        422,
        "engine_rejected",
    );
    assert_eq!(count_previews(&store), 0);
}

#[test]
fn invalid_presentation_is_rejected_and_not_stored() {
    let service = seeded();
    let mortgage = fixture(include_str!("../../fixtures/mortgage.json"));
    let document = json!({ "presentation_version": 1, "positions": { "nope": { "label": "x" } } });
    let before = block_on(service.list_types(None)).unwrap().len();

    let published = diagnostics(
        block_on(service.publish_type(publication(mortgage.clone(), Some(document.clone())))),
        "presentation_invalid",
    );
    assert_eq!(published[0].path, "/positions/nope");
    let checked = diagnostics(
        block_on(service.validate_type(mortgage, Some(document))),
        "presentation_invalid",
    );
    assert_eq!(checked, published);
    assert_eq!(block_on(service.list_types(None)).unwrap().len(), before);
}

#[test]
fn a_published_document_is_stored_as_submitted_and_resolved() {
    let service = empty();
    let document = json!({
        "presentation_version": 1,
        "positions": { "cash_on_hand": { "label": "Till" } }
    });
    let checked = block_on(service.validate_type(reserve(), Some(document.clone()))).unwrap();
    assert_eq!(checked["display"]["positions"][0]["label"], "Till");

    let published =
        block_on(service.publish_type(publication(reserve(), Some(document.clone())))).unwrap();
    assert_eq!(published["presentation"], document);
    assert_eq!(published["display"], checked["display"]);
    let revision = text(&published["product_revision"]);
    assert_eq!(block_on(service.get_type(revision)).unwrap(), published);
    assert_eq!(block_on(service.list_types(None)).unwrap(), [published]);
}

#[test]
fn types_without_a_document_fall_back() {
    let service = empty();
    let published = block_on(service.publish_type(publication(reserve(), None))).unwrap();
    assert_eq!(published["presentation"], Value::Null);
    assert_eq!(
        published["display"]["positions"][0]["label"],
        display_name("cash_on_hand")
    );
    let values = [
        ("property:operating_allowance", "10"),
        ("date:review_date", "2027-06-01"),
        ("opening:transaction_type", "receive_grant"),
        ("opening:amount", "125"),
    ];
    let preview = block_on(service.preview_opening(
        text(&published["product_revision"]),
        form(None, "2027-01-03", &values),
    ))
    .unwrap();
    assert_eq!(preview["snapshot"]["positions"][0]["amount"], "125");
}

#[test]
fn upgrade_fills_in_missing_bundled_documents() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    store
        .connection()
        .execute("UPDATE account_types SET presentation = NULL", [])
        .unwrap();
    let account = open_reserve(&service);
    let revision = text(&account["snapshot"]["productRevision"]);
    let accounts = block_on(service.list_accounts()).unwrap();

    block_on(service.ensure_seeded()).unwrap();

    let presentation =
        |revision: &str| block_on(service.get_type(revision)).unwrap()["presentation"].clone();
    for bundle in crate::seed::BUNDLES.iter() {
        let revision = bundle.seeds().unwrap().remove(0).product_revision;
        assert_eq!(
            presentation(&revision),
            bundle.presentation().unwrap(),
            "{revision}"
        );
    }
    assert_eq!(presentation(revision), Value::Null);
    assert_eq!(
        block_on(service.list_types(None)).unwrap().len(),
        seeded_revisions().len() + 1
    );
    assert_eq!(block_on(service.list_accounts()).unwrap(), accounts);
}

/// The first bundle whose document carries the instalment summary, with the
/// revision it is stored on and that document as an older release shipped it.
fn bundle_with_instalment_summary() -> (String, Value, Value) {
    for bundle in crate::seed::BUNDLES.iter() {
        let current = bundle.presentation().unwrap();
        if current["overview"]["summary_instalment"].is_null() {
            continue;
        }
        let mut older = current.clone();
        older["overview"]
            .as_object_mut()
            .unwrap()
            .remove("summary_instalment");
        let revision = bundle.seeds().unwrap().remove(0).product_revision;
        return (revision, current, older);
    }
    panic!("no bundle has an instalment summary");
}

#[test]
fn upgrade_replaces_an_older_bundled_document() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    let (revision, current, older) = bundle_with_instalment_summary();
    store
        .connection()
        .execute(
            "UPDATE account_types SET presentation = ?1 WHERE revision = ?2",
            rusqlite::params![older.to_string(), revision],
        )
        .unwrap();
    let accounts = block_on(service.list_accounts()).unwrap();
    let count = block_on(service.list_types(None)).unwrap().len();
    assert_eq!(
        block_on(service.get_type(&revision)).unwrap()["presentation"],
        older
    );

    block_on(service.ensure_seeded()).unwrap();

    let served = block_on(service.get_type(&revision)).unwrap()["presentation"].clone();
    assert_eq!(served, current);
    assert!(!served["overview"]["summary_instalment"].is_null());
    assert_eq!(block_on(service.list_accounts()).unwrap(), accounts);
    assert_eq!(block_on(service.list_types(None)).unwrap().len(), count);
}

#[test]
fn upgrade_keeps_the_document_of_a_revision_whose_configuration_differs() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    let (revision, _, older) = bundle_with_instalment_summary();
    let stored_configuration: String = {
        let db = store.connection();
        db.execute(
            "UPDATE account_types SET presentation = ?1,
             configuration = json_set(configuration, '$.name', 'edited elsewhere')
             WHERE revision = ?2",
            rusqlite::params![older.to_string(), revision],
        )
        .unwrap();
        db.query_row(
            "SELECT configuration FROM account_types WHERE revision = ?1",
            [&revision],
            |row| row.get(0),
        )
        .unwrap()
    };

    block_on(service.ensure_seeded()).unwrap();

    let db = store.connection();
    let (presentation, configuration): (String, String) = db
        .query_row(
            "SELECT presentation, configuration FROM account_types WHERE revision = ?1",
            [&revision],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(serde_json::from_str::<Value>(&presentation).unwrap(), older);
    assert_eq!(configuration, stored_configuration);
}

/// The calendar demo account is the one the engine inputs used to seed.
#[test]
fn seeded_calendar_account_has_the_state_of_the_raw_input_opening() {
    use crate::repo::Accounts;

    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    // The seed opens live and runs to 2026-12-31.
    let opened = open_raw_through(
        &service,
        "calendar-mortgage-v1",
        json!({
            "mode": "live", "opened_on": "2026-01-15", "currency": "USD",
            "properties": { "advance": "500000", "payment": "0" },
            "dates": { "end_date": "2056-01-15" },
            "calendars": ["branch_fixture"]
        }),
        &[
            json!({ "kind": "solve", "from": "2026-01-15", "fixed": {}, "adjust_final": true }),
            json!({ "kind": "advance", "to": "2026-12-31" }),
        ],
    );
    let accounts = block_on(store.accounts()).unwrap();
    let state = |label: &str| {
        let account = accounts.iter().find(|a| a.label == label).unwrap();
        fixture(&account.state)
    };
    assert_eq!(state("Calendar Mortgage"), state("Raw"));
    assert_eq!(opened["instalments"][0]["date"], "2026-02-17");
}

#[test]
fn calendar_form_openings_follow_the_chosen_calendars() {
    let service = seeded();
    let preview = |calendars: Option<&[&str]>| {
        let mut request = form(
            Some(Mode::Forecast),
            "2025-01-15",
            &[("loan_amount", "500000")],
        );
        if let OpeningRequest::Form(form) = &mut request {
            form.calendars = calendars.map(|names| names.iter().map(|n| n.to_string()).collect());
        }
        block_on(service.preview_opening("calendar-mortgage-v1", request))
    };

    let chosen = preview(None).unwrap();
    assert_eq!(
        chosen["opening"]["inputs"]["calendars"],
        json!(["branch_fixture"])
    );
    assert_eq!(chosen["snapshot"]["instalments"][0]["date"], "2025-02-18");

    let none = preview(Some(&[])).unwrap();
    assert!(none["opening"]["inputs"].get("calendars").is_none());
    assert_eq!(none["snapshot"]["instalments"][0]["date"], "2025-02-17");

    let found = diagnostics(preview(Some(&["nowhere"])), "opening_invalid");
    assert_eq!(found[0].path, "/form/calendars");
}

#[test]
fn seeded_revisions_are_the_first_of_their_lineage() {
    let service = seeded();
    let savings = block_on(service.get_type("tiered-savings-v2")).unwrap();
    assert_eq!(savings["lineage"], "tiered_savings");
    assert_eq!(savings["number"], 1);
    assert_eq!(savings["base_revision"], Value::Null);
    assert_eq!(savings["note"], Value::Null);
}

#[test]
fn a_revision_published_from_the_latest_base_is_numbered_next() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let published = block_on(service.publish_type(Publication {
        configuration: base["configuration"].clone(),
        presentation: Some(base["presentation"].clone()),
        base_revision: Some("tiered-savings-v2".into()),
        note: Some("  Relabelled  ".into()),
        calendars: None,
    }))
    .unwrap();
    assert_eq!(published["lineage"], "tiered_savings");
    assert_eq!(published["number"], 2);
    assert_eq!(published["base_revision"], "tiered-savings-v2");
    assert_eq!(published["note"], "Relabelled");
    let lineage = block_on(service.list_types(Some("tiered_savings"))).unwrap();
    assert_eq!(lineage.len(), 2);
    let account = block_on(service.get_account("tiered-savings-forecast")).unwrap();
    assert_eq!(account["product"]["product_revision"], "tiered-savings-v2");
}

#[test]
fn a_stale_or_foreign_base_is_refused() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let from = |revision: &str| Publication {
        configuration: base["configuration"].clone(),
        presentation: None,
        base_revision: Some(revision.into()),
        note: None,
        calendars: None,
    };
    block_on(service.publish_type(from("tiered-savings-v2"))).unwrap();
    failure(
        block_on(service.publish_type(from("tiered-savings-v2"))),
        409,
        "revision_conflict",
    );
    let found = diagnostics(
        block_on(service.publish_type(from("fixed-mortgage-v1"))),
        "lineage_mismatch",
    );
    assert_eq!(found[0].path, "/base_revision");
    failure(
        block_on(service.publish_type(from("missing"))),
        404,
        "account_type_not_found",
    );
    let long = Publication {
        note: Some("x".repeat(201)),
        base_revision: None,
        ..from("x")
    };
    assert_eq!(
        diagnostics(block_on(service.publish_type(long)), "note_too_long")[0].path,
        "/note"
    );
}

#[test]
fn a_nameless_type_is_refused() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let mut configuration = base["configuration"].clone();
    configuration["name"] = json!("");
    let publication = Publication {
        configuration: configuration.clone(),
        presentation: None,
        base_revision: Some("missing".into()),
        note: None,
        calendars: None,
    };
    let found = diagnostics(block_on(service.publish_type(publication)), "name_required");
    assert_eq!(found[0].path, "/configuration/name");
    assert_eq!(found[0].code, "required");
    diagnostics(
        block_on(service.validate_type(configuration, None)),
        "name_required",
    );
}

#[test]
fn upgrade_backfills_lineage_and_number() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    store
        .connection()
        .execute("UPDATE account_types SET lineage = NULL, number = NULL", [])
        .unwrap();
    block_on(service.ensure_seeded()).unwrap();
    let mortgage = block_on(service.get_type("fixed-mortgage-v1")).unwrap();
    assert_eq!(mortgage["number"], 1);
    assert_eq!(mortgage["lineage"], mortgage["configuration"]["name"]);
}

#[test]
fn seeded_calendars_are_revision_one_and_bound() {
    let service = seeded();
    let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    let names: Vec<_> = kind["calendars"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| (c["name"].clone(), c["number"].clone()))
        .collect();
    assert_eq!(
        names,
        vec![
            (json!("bank_fixture"), json!(1)),
            (json!("branch_fixture"), json!(1)),
            (json!("settlement_fixture"), json!(1))
        ]
    );
    assert_eq!(
        block_on(service.list_calendars(None)).unwrap().len(),
        seeded_calendar_count()
    );
    assert_eq!(
        block_on(service.get_type("tiered-savings-v2")).unwrap()["calendars"],
        json!([])
    );
}

#[test]
fn a_new_calendar_revision_is_bound_only_by_a_new_account_type_revision() {
    let service = seeded();
    let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    let bank1 = kind["calendars"][0]["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut body = block_on(service.get_calendar(&bank1)).unwrap()["calendar"].clone();
    body["holidays"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "description": "Studio holiday", "value": "2026-06-15" }));
    let bank2 = block_on(service.publish_calendar(body, Some(bank1.clone()))).unwrap();
    assert_eq!(bank2["number"], 2);
    // The published Account Type is unchanged.
    assert_eq!(
        block_on(service.get_type("calendar-mortgage-v1")).unwrap()["calendars"][0]["revision"],
        bank1
    );
    let ids: Vec<String> = kind["calendars"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["revision"].as_str().unwrap().to_owned())
        .collect();
    let rebound = block_on(service.publish_type(Publication {
        configuration: kind["configuration"].clone(),
        presentation: Some(kind["presentation"].clone()),
        base_revision: Some("calendar-mortgage-v1".into()),
        note: None,
        calendars: Some(vec![
            bank2["revision"].as_str().unwrap().into(),
            ids[1].clone(),
            ids[2].clone(),
        ]),
    }))
    .unwrap();
    assert_eq!(rebound["calendars"][0]["number"], 2);
    let holidays = rebound["configuration"]["calendars"][0]["holidays"]
        .as_array()
        .unwrap();
    assert!(holidays.iter().any(|h| h["value"] == "2026-06-15"));
    // The seeded account still runs on revision 1 of the type, and so on bank_fixture revision 1.
    let account = block_on(service.get_account("calendar-mortgage")).unwrap();
    assert_eq!(account["product"]["calendars"][0]["revision"], bank1);
}

#[test]
fn calendar_publishing_errors() {
    let service = seeded();
    let bank1 = block_on(service.list_calendars(Some("bank_fixture"))).unwrap()[0]["revision"]
        .as_str()
        .unwrap()
        .to_owned();
    let body = block_on(service.get_calendar(&bank1)).unwrap()["calendar"].clone();
    diagnostics(
        block_on(service.publish_calendar(json!({ "name": "x", "holidays": 3 }), None)),
        "calendar_invalid",
    );
    let nameless = json!({ "name": " ", "is_default": false, "holidays": [] });
    assert_eq!(
        diagnostics(
            block_on(service.publish_calendar(nameless, None)),
            "calendar_invalid"
        )[0]
        .path,
        "/calendar/name"
    );
    assert_eq!(
        diagnostics(
            block_on(service.publish_calendar(json!({ "name": "x", "holidays": 3 }), None)),
            "calendar_invalid"
        )[0]
        .path,
        "/calendar"
    );
    let other = json!({ "name": "other_calendar", "is_default": false, "holidays": [] });
    assert_eq!(
        diagnostics(
            block_on(service.publish_calendar(other, Some(bank1.clone()))),
            "lineage_mismatch"
        )[0]
        .path,
        "/base_revision"
    );
    block_on(service.publish_calendar(body.clone(), Some(bank1.clone()))).unwrap();
    let stale = failure(
        block_on(service.publish_calendar(body.clone(), Some(bank1.clone()))),
        409,
        "revision_conflict",
    );
    assert_eq!(
        stale,
        "Another revision of this calendar was published first. Start again from the latest revision."
    );
    failure(
        block_on(service.publish_calendar(body, Some("missing".into()))),
        404,
        "calendar_not_found",
    );
    let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    let bank1_again = bank1.clone();
    let with = |ids: Vec<String>| Publication {
        configuration: kind["configuration"].clone(),
        presentation: None,
        base_revision: None,
        note: None,
        calendars: Some(ids),
    };
    assert_eq!(
        diagnostics(
            block_on(service.publish_type(with(vec!["missing".into()]))),
            "calendar_unknown"
        )[0]
        .path,
        "/calendars/0"
    );
    assert_eq!(
        diagnostics(
            block_on(service.publish_type(with(vec![bank1.clone(), bank1]))),
            "calendar_duplicate"
        )[0]
        .path,
        "/calendars/1"
    );
    // The earlier publish made a second revision of bank_fixture.
    let revisions = block_on(service.list_calendars(Some("bank_fixture"))).unwrap();
    assert_eq!(revisions.len(), 2);
    let bank2 = revisions[1].clone();
    let same_name = vec![bank1_again, bank2["revision"].as_str().unwrap().to_owned()];
    assert_eq!(
        diagnostics(
            block_on(service.publish_type(with(same_name))),
            "calendar_duplicate"
        )[0]
        .path,
        "/calendars/1"
    );
}

#[test]
fn an_empty_calendar_list_binds_none() {
    let service = seeded();
    let publication = |name: &str| {
        let kind = block_on(service.get_type(name)).unwrap();
        Publication {
            configuration: kind["configuration"].clone(),
            // The seeded mortgage document names calendars, so it cannot go without them.
            presentation: None,
            base_revision: None,
            note: None,
            calendars: Some(vec![]),
        }
    };
    // calendar-mortgage's schedules use calendars, so the engine refuses it with none.
    failure(
        block_on(service.publish_type(publication("calendar-mortgage-v1"))),
        422,
        "configuration_invalid",
    );
    let published = block_on(service.publish_type(publication("tiered-savings-v2"))).unwrap();
    assert_eq!(published["configuration"]["calendars"], json!([]));
    assert_eq!(published["calendars"], json!([]));
}

#[test]
fn an_embedded_calendar_without_a_name_is_refused() {
    let service = seeded();
    let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    let mut configuration = kind["configuration"].clone();
    configuration["calendars"][0]["name"] = json!(" ");
    let refused = block_on(service.publish_type(Publication {
        configuration,
        presentation: None,
        base_revision: None,
        note: None,
        calendars: None,
    }));
    let found = diagnostics(refused, "calendar_invalid");
    assert_eq!(found[0].path, "/configuration/calendars/0/name");
}

#[test]
fn upgrade_binds_embedded_calendars() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    store
        .connection()
        .execute_batch(
            "UPDATE account_types SET calendar_bindings = NULL; DELETE FROM calendar_revisions;",
        )
        .unwrap();
    block_on(service.ensure_seeded()).unwrap();
    let kind = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    let bound: Vec<_> = kind["calendars"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["number"].clone())
        .collect();
    assert_eq!(bound, vec![json!(1), json!(1), json!(1)]);
    block_on(service.get_account("calendar-mortgage")).unwrap();
}

fn opening_form(mode: Option<Mode>, opened_on: &str, values: &[(&str, &str)]) -> OpeningForm {
    match form(mode, opened_on, values) {
        OpeningRequest::Form(form) => form,
        OpeningRequest::Inputs(_) => unreachable!(),
    }
}

fn savings_form() -> OpeningForm {
    opening_form(
        Some(Mode::Live),
        "2027-01-01",
        &[("initial_deposit", "20000"), ("margin_percent", "0")],
    )
}

#[test]
fn comparing_a_draft_with_its_revision_shows_the_rate_change() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let mut configuration = base["configuration"].clone();
    configuration["rates"][0]["tiers"]["2026-01-01"][1]["rate"] = json!("0.0465");
    let result = block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Draft {
            configuration,
            presentation: Some(base["presentation"].clone()),
        },
        savings_form(),
        Some("2027-01-31".into()),
    ))
    .unwrap();
    assert_eq!(result["right"]["product_revision"], Value::Null);
    assert_eq!(result["right"]["number"], Value::Null);
    assert!(result["right"].get("snapshot").is_some());
    let paths: Vec<_> = result["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["path"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(
        paths,
        vec!["/configuration/rates/0/tiers/2026-01-01/1/rate"]
    );
    assert_eq!(
        block_on(service.list_types(None)).unwrap().len(),
        block_on(seeded().list_types(None)).unwrap().len(),
        "nothing stored"
    );
}

#[test]
fn an_invalid_draft_side_carries_its_error_and_the_other_side_still_opens() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let mut configuration = base["configuration"].clone();
    configuration["scheduled_transactions"][0]["transaction_type"] = json!("missing_type");
    let result = block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Draft {
            configuration,
            presentation: None,
        },
        savings_form(),
        None,
    ))
    .unwrap();
    assert!(result["left"].get("snapshot").is_some());
    assert!(
        result["right"]["error"]["diagnostics"]
            .as_array()
            .is_some_and(|d| !d.is_empty())
    );
    assert_eq!(result["outcomes"], json!([]));
    assert!(result["changes"].is_array());
}

#[test]
fn a_draft_carrying_its_revisions_calendars_shows_no_calendar_change() {
    let service = seeded();
    let base = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    assert!(!base["calendars"].as_array().unwrap().is_empty());
    let result = block_on(service.compare(
        ComparisonTarget::Revision("calendar-mortgage-v1".into()),
        ComparisonTarget::Draft {
            configuration: base["configuration"].clone(),
            presentation: Some(base["presentation"].clone()),
        },
        mortgage_form(),
        None,
    ))
    .unwrap();
    assert_eq!(result["changes"], json!([]));
}

#[test]
fn a_draft_compared_with_an_unknown_revision_is_not_found() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let error = block_on(service.compare(
        ComparisonTarget::Revision("nope".into()),
        ComparisonTarget::Draft {
            configuration: base["configuration"].clone(),
            presentation: None,
        },
        savings_form(),
        None,
    ))
    .unwrap_err();
    assert_eq!(error.status, StatusCode::NOT_FOUND);
}

#[test]
fn comparing_two_savings_rates_shows_the_interest_difference() {
    let service = seeded();
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let mut configuration = base["configuration"].clone();
    configuration["rates"][0]["tiers"]["2026-01-01"][1]["rate"] = json!("0.0465");
    let mut next = publication(configuration, Some(base["presentation"].clone()));
    next.base_revision = Some("tiered-savings-v2".into());
    let right = block_on(service.publish_type(next)).unwrap();
    let right = right["product_revision"].as_str().unwrap();
    let result = block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Revision(right.into()),
        savings_form(),
        Some("2027-01-31".into()),
    ))
    .unwrap();
    assert_eq!(result["left"]["number"], 1);
    assert_eq!(result["right"]["number"], 2);
    assert_eq!(result["left"]["snapshot"]["businessDate"], "2027-01-31");
    assert!(result["left"]["snapshot"].get("state").is_none());
    let accrued = result["outcomes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["name"] == "accrued")
        .unwrap();
    assert!(decimal(&accrued["difference"]) > Decimal::ZERO);
    assert_eq!(
        decimal(&accrued["right"]) - decimal(&accrued["left"]),
        decimal(&accrued["difference"])
    );
    let paths: Vec<_> = result["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["path"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(
        paths,
        vec!["/configuration/rates/0/tiers/2026-01-01/1/rate"]
    );
}

#[test]
fn comparing_calendar_revisions_reads_changes_per_date() {
    let service = seeded();
    let base = block_on(service.get_type("calendar-mortgage-v1")).unwrap();
    let mut configuration = base["configuration"].clone();
    let calendar = configuration["calendars"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["name"] == "bank_fixture")
        .unwrap();
    calendar["holidays"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "description": "Studio holiday", "value": "2026-06-15" }));
    let mut next = publication(configuration, Some(base["presentation"].clone()));
    next.base_revision = Some("calendar-mortgage-v1".into());
    let right = block_on(service.publish_type(next)).unwrap();
    let right = right["product_revision"].as_str().unwrap();
    let result = block_on(service.compare(
        ComparisonTarget::Revision("calendar-mortgage-v1".into()),
        ComparisonTarget::Revision(right.into()),
        mortgage_form(),
        None,
    ))
    .unwrap();
    let changes: Vec<&Value> = result["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| {
            c["path"]
                .as_str()
                .unwrap()
                .starts_with("/configuration/calendars")
        })
        .collect();
    assert_eq!(changes.len(), 1, "{changes:?}");
    assert_eq!(
        changes[0]["path"],
        "/configuration/calendars/bank_fixture/holidays/2026-06-15"
    );
    assert!(changes[0]["left"].is_null());
    assert_eq!(changes[0]["right"], "Studio holiday");
}

#[test]
fn comparing_mortgages_reports_payments_and_a_rejected_side() {
    let service = seeded();
    let form = opening_form(
        Some(Mode::Forecast),
        "2025-01-15",
        &[("loan_amount", "500000"), ("term_years", "30")],
    );
    let same = block_on(service.compare(
        ComparisonTarget::Revision("fixed-mortgage-v1".into()),
        ComparisonTarget::Revision("fixed-mortgage-v1".into()),
        form.clone(),
        None,
    ))
    .unwrap();
    let kinds: Vec<_> = same["outcomes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["kind"].as_str().unwrap().to_owned())
        .collect();
    assert!(
        kinds.contains(&"first_payment".to_owned()) && kinds.contains(&"total_payments".to_owned())
    );
    assert!(same["changes"].as_array().unwrap().is_empty());
    // Savings' recipe does not know the mortgage fields: that side is rejected, the other still opens.
    let mixed = block_on(service.compare(
        ComparisonTarget::Revision("fixed-mortgage-v1".into()),
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        form,
        None,
    ))
    .unwrap();
    assert!(mixed["left"]["snapshot"].is_object());
    assert_eq!(mixed["right"]["error"]["code"], "opening_invalid");
    assert!(mixed["outcomes"].as_array().unwrap().is_empty());
}

#[test]
fn comparison_errors_and_nothing_is_stored() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    let before = count_previews(&store);
    failure(
        block_on(service.compare(
            ComparisonTarget::Revision("missing".into()),
            ComparisonTarget::Revision("tiered-savings-v2".into()),
            savings_form(),
            None,
        )),
        404,
        "account_type_not_found",
    );
    let found = diagnostics(
        block_on(service.compare(
            ComparisonTarget::Revision("tiered-savings-v2".into()),
            ComparisonTarget::Revision("tiered-savings-v2".into()),
            savings_form(),
            Some("2026-12-31".into()),
        )),
        "through_invalid",
    );
    assert_eq!(found[0].path, "/through");
    block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        savings_form(),
        Some("2027-01-10".into()),
    ))
    .unwrap();
    assert_eq!(count_previews(&store), before);
}

/// Studio's account screen preview opens its sample account as a draft compared with itself:
/// that opens no account and keeps no preview, so the workspace's accounts are untouched.
#[test]
fn a_sample_account_opened_by_comparing_a_draft_with_itself_stores_no_account() {
    let (store, service) = stored();
    block_on(service.ensure_seeded()).unwrap();
    let (accounts, previews) = (block_on(service.list_accounts()).unwrap().len(), count_previews(&store));
    let base = block_on(service.get_type("tiered-savings-v2")).unwrap();
    let draft = || ComparisonTarget::Draft {
        configuration: base["configuration"].clone(),
        presentation: Some(base["presentation"].clone()),
    };
    let result = block_on(service.compare(draft(), draft(), savings_form(), None)).unwrap();
    assert!(result["left"]["snapshot"]["positions"].as_array().is_some_and(|p| !p.is_empty()));
    assert_eq!(block_on(service.list_accounts()).unwrap().len(), accounts);
    assert_eq!(count_previews(&store), previews);
}

fn mortgage_form() -> OpeningForm {
    opening_form(
        Some(Mode::Forecast),
        "2025-01-15",
        &[("loan_amount", "500000"), ("term_years", "30")],
    )
}

fn change_paths(result: &Value) -> Vec<String> {
    result["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["path"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn forecast_sides_ignore_through() {
    let service = seeded();
    let run = |through: Option<&str>| {
        block_on(service.compare(
            ComparisonTarget::Revision("fixed-mortgage-v1".into()),
            ComparisonTarget::Revision("fixed-mortgage-v1".into()),
            mortgage_form(),
            through.map(str::to_owned),
        ))
        .unwrap()
    };
    let with = run(Some("2025-06-01"));
    assert_eq!(with["left"]["snapshot"]["mode"], "forecast");
    assert_eq!(with["right"]["snapshot"]["mode"], "forecast");
    assert!(with["left"].get("error").is_none());
    assert_eq!(with["left"]["snapshot"], run(None)["left"]["snapshot"]);
}

#[test]
fn a_rejected_advance_is_that_sides_error_only() {
    let service = seeded();
    // Advancing to the opening date is not after the current business date. Both sides share
    // the form and `through`, so no seeded input rejects one side only: each carries its
    // error and the comparison still answers 200.
    let result = block_on(service.compare(
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        ComparisonTarget::Revision("tiered-savings-v2".into()),
        savings_form(),
        Some("2027-01-01".into()),
    ))
    .unwrap();
    for side in ["left", "right"] {
        assert_eq!(result[side]["error"]["code"], "engine_rejected");
        assert!(result[side].get("snapshot").is_none());
    }
    assert!(result["outcomes"].as_array().unwrap().is_empty());
}

#[test]
fn an_unreadable_through_is_through_invalid() {
    let service = seeded();
    for through in ["nope", "2027-1-31", ""] {
        let found = diagnostics(
            block_on(service.compare(
                ComparisonTarget::Revision("tiered-savings-v2".into()),
                ComparisonTarget::Revision("tiered-savings-v2".into()),
                savings_form(),
                Some(through.into()),
            )),
            "through_invalid",
        );
        assert_eq!(found[0].path, "/through");
    }
}

#[test]
fn a_through_more_than_fifty_years_out_is_through_invalid() {
    let service = seeded();
    let detail_of = |through: &str| {
        block_on(service.compare(
            ComparisonTarget::Revision("tiered-savings-v2".into()),
            ComparisonTarget::Revision("tiered-savings-v2".into()),
            savings_form(),
            Some(through.into()),
        ))
    };
    let opened = savings_form().opened_on;
    let year: u32 = opened[..4].parse().unwrap();
    let far = format!("{}{}", year + 50, &opened[4..]);
    let too_far = format!("{}{}", year + 51, &opened[4..]);
    assert!(detail_of(&far).is_ok());
    let found = diagnostics(detail_of(&too_far), "through_invalid");
    assert_eq!(found[0].path, "/through");
    assert_eq!(
        found[0].message,
        "Run through a date within 50 years of the opening date."
    );
}

#[test]
fn a_position_on_one_side_has_no_difference() {
    use crate::service::comparison_outcomes;
    let left = json!({ "mode": "live", "positions": [
        { "name": "balance", "amount": "10" }, { "name": "only_left", "amount": "3" }] });
    let right = json!({ "mode": "live", "positions": [
        { "name": "balance", "amount": "12" }, { "name": "only_right", "amount": "4" }] });
    assert_eq!(
        comparison_outcomes(&left, &right),
        vec![
            json!({ "kind": "position", "name": "balance", "left": "10", "right": "12", "difference": "2" }),
            json!({ "kind": "position", "name": "only_left", "left": "3", "right": null, "difference": null }),
            json!({ "kind": "position", "name": "only_right", "left": null, "right": "4", "difference": null }),
        ]
    );
}

#[test]
fn payment_rows_show_a_side_with_payments_against_one_with_none() {
    use crate::service::comparison_outcomes;
    let with = json!({ "mode": "live", "positions": [],
        "instalments": [{ "amount": "5", "posted": false }, { "amount": "7", "posted": false }] });
    let without = json!({ "mode": "live", "positions": [],
        "instalments": [{ "amount": "5", "posted": true }] });
    assert_eq!(
        comparison_outcomes(&with, &without),
        vec![
            json!({ "kind": "first_payment", "name": "payment", "left": "5", "right": null, "difference": null }),
            json!({ "kind": "total_payments", "name": "payment", "left": "12", "right": null, "difference": null }),
        ]
    );
    assert!(comparison_outcomes(&without, &without).is_empty());
}

#[test]
fn differences_keep_the_larger_scale_and_overflow_is_null() {
    use crate::service::comparison_outcomes;
    let one = |left: &str, right: &str| {
        let side = |amount: &str| json!({ "positions": [{ "name": "p", "amount": amount }] });
        comparison_outcomes(&side(left), &side(right))[0]["difference"].clone()
    };
    assert_eq!(one("0.5", "1.25"), json!("0.75"));
    assert_eq!(one("10000.00", "10000"), json!("0.00"));
    let max = Decimal::MAX.to_string();
    let min = Decimal::MIN.to_string();
    assert_eq!(one(&min, &max), Value::Null);
    // Payment totals that overflow are null rather than a panic.
    let payments = |amount: &str| {
        json!({ "mode": "forecast", "positions": [],
            "instalments": [{ "amount": amount }, { "amount": amount }] })
    };
    let rows = comparison_outcomes(&payments(&max), &payments(&max));
    assert_eq!(rows[1]["kind"], "total_payments");
    assert_eq!(rows[1]["left"], Value::Null);
    assert_eq!(rows[1]["difference"], Value::Null);
}

#[test]
fn forecast_comparison_outcomes_are_positions_then_payments() {
    let service = seeded();
    let result = block_on(service.compare(
        ComparisonTarget::Revision("fixed-mortgage-v1".into()),
        ComparisonTarget::Revision("fixed-mortgage-v1".into()),
        mortgage_form(),
        None,
    ))
    .unwrap();
    assert_eq!(
        result["outcomes"],
        json!([
            { "kind": "position", "name": "principal", "left": "0", "right": "0", "difference": "0" },
            { "kind": "position", "name": "accrued", "left": "0", "right": "0", "difference": "0" },
            { "kind": "position", "name": "interest_capitalized", "left": "0", "right": "0", "difference": "0" },
            { "kind": "first_payment", "name": "payment", "left": "2761.69", "right": "2761.69", "difference": "0.00" },
            { "kind": "total_payments", "name": "payment", "left": "994207.00", "right": "994207.00", "difference": "0.00" },
        ])
    );
}

#[test]
fn changes_include_presentation_and_calendar_paths() {
    let service = seeded();
    let result = block_on(service.compare(
        ComparisonTarget::Revision("calendar-mortgage-v1".into()),
        ComparisonTarget::Revision("fixed-mortgage-v1".into()),
        mortgage_form(),
        None,
    ))
    .unwrap();
    let paths = change_paths(&result);
    assert!(
        paths.iter().any(|p| p.starts_with("/calendars/")),
        "{paths:?}"
    );
    assert!(
        paths.iter().any(|p| p.starts_with("/presentation/")),
        "{paths:?}"
    );
}

#[test]
fn the_two_cards_share_one_revision_and_spend_alike_but_pay_differently() {
    let service = seeded();
    let card = block_on(service.get_account("credit-card")).unwrap();
    let twin = block_on(service.get_account("credit-card-twin")).unwrap();
    assert_eq!(card["product"]["product_revision"], "credit-card-v1");
    assert_eq!(twin["product"]["product_revision"], "credit-card-v1");
    let (card, twin) = (&card["record"]["snapshot"], &twin["record"]["snapshot"]);
    assert_eq!(card["businessDate"], "2026-12-31");
    assert_eq!(twin["businessDate"], "2026-12-31");
    let position = |snapshot: &Value, name: &str| {
        let found = snapshot["positions"].as_array().unwrap().iter();
        let found = found.into_iter().find(|p| p["name"] == name).unwrap();
        Decimal::from_str(found["amount"].as_str().unwrap()).unwrap()
    };
    // A year of payments: the card paid two cycles in full and carries only purchases, the twin
    // always paid part and still carries a balance transfer.
    let dec = |text: &str| Decimal::from_str(text).unwrap();
    assert_eq!(position(card, "purchases"), dec("842.46"));
    assert_eq!(position(card, "statement_balance"), dec("792.46"));
    assert_eq!(position(card, "balance_transfers"), Decimal::ZERO);
    assert_eq!(position(twin, "purchases"), dec("1236.01"));
    assert_eq!(position(twin, "statement_balance"), dec("1229.38"));
    assert_eq!(position(twin, "balance_transfers"), dec("43.37"));
    for snapshot in [card, twin] {
        assert_eq!(position(snapshot, "fees"), Decimal::ZERO);
        assert_eq!(position(snapshot, "cash_advances"), Decimal::ZERO);
    }
}

#[test]
fn the_card_presentation_document_validates_without_diagnostics() {
    let configuration: Value =
        serde_json::from_str(include_str!("../../fixtures/credit-card.json")).unwrap();
    let document: Value =
        serde_json::from_str(include_str!("../../fixtures/credit-card.presentation.json")).unwrap();
    block_on(empty().validate_type(configuration, Some(document))).unwrap();
}

/// Previews an action on the account as it stands and applies it.
fn act_on(service: &Service, id: &str, action: Value) {
    let detail = block_on(service.get_account(id)).unwrap();
    let revision = detail["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision, action)).unwrap();
    block_on(service.apply_action(id, revision, text(&preview["id"]))).unwrap();
}

#[test]
fn the_seeded_cards_compare_with_their_payment_differences() {
    let service = seeded();
    let report = block_on(service.compare_accounts("credit-card", "credit-card-twin")).unwrap();
    assert_eq!(report["left"]["id"], "credit-card");
    assert_eq!(report["left"]["label"], "Revolving card");
    assert_eq!(report["right"]["label"], "Revolving card · twin");
    assert_eq!(report["right"]["productRevision"], "credit-card-v1");
    assert_eq!(report["left"]["businessDate"], "2026-12-31");
    let positions = report["positions"].as_array().unwrap();
    let row = |name: &str| positions.iter().find(|row| row["name"] == name).unwrap();
    // Difference is the twin minus the card.
    assert_eq!(
        decimal(&row("purchases")["difference"]),
        Decimal::from_str("393.55").unwrap()
    );
    assert_eq!(
        decimal(&row("balance_transfers")["difference"]),
        Decimal::from_str("43.37").unwrap()
    );
    assert_eq!(decimal(&row("fees")["difference"]), Decimal::ZERO);
    assert_eq!(report["overrides"], json!([]));
    // Each card missed a different due date.
    let late = |side: &str| {
        report["postings"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|p| p["type"] == "late_fee" && p["side"] == side)
            .map(|p| text(&p["valueDate"]))
            .collect::<Vec<_>>()
    };
    assert_eq!(late("left"), ["2026-03-16", "2026-09-15"]);
    assert_eq!(late("right"), ["2026-05-15", "2026-11-16"]);
}

#[test]
fn a_suppressed_late_fee_shows_as_an_override_and_a_posting() {
    let service = seeded();
    // Both cards reach 2027-01-15 with nothing paid in January, so both are due a late fee.
    // The override starts on the business date, which the engine requires.
    let suppress = json!({
        "kind": "override", "from": "2026-12-31", "to": "2027-02-01",
        "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "late_fee" }
    });
    act_on(&service, "credit-card", suppress);
    for id in ["credit-card", "credit-card-twin"] {
        act_on(
            &service,
            id,
            json!({ "kind": "advance", "to": "2027-01-18" }),
        );
    }
    let report = block_on(service.compare_accounts("credit-card", "credit-card-twin")).unwrap();
    assert_eq!(report["left"]["businessDate"], "2027-01-18");
    let fees = report["positions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["name"] == "fees")
        .unwrap();
    assert_eq!(decimal(&fees["left"]), Decimal::ZERO);
    assert_eq!(decimal(&fees["right"]), Decimal::from(35));
    assert_eq!(decimal(&fees["difference"]), Decimal::from(35));
    let overrides = report["overrides"].as_array().unwrap();
    assert_eq!(overrides.len(), 1);
    assert_eq!(overrides[0]["name"], "late_fee");
    assert_eq!(overrides[0]["kind"], "ScheduledTransaction");
    assert_eq!(overrides[0]["from"], "2026-12-31");
    assert_eq!(overrides[0]["to"], "2027-02-01");
    assert_eq!(overrides[0]["side"], "left");
    let postings = report["postings"].as_array().unwrap();
    let january: Vec<_> = postings
        .iter()
        .filter(|p| text(&p["valueDate"]).starts_with("2027-01-15") && p["type"] == "late_fee")
        .collect();
    assert_eq!(january.len(), 1, "{postings:?}");
    assert_eq!(decimal(&january[0]["amount"]), Decimal::from(35));
    assert_eq!(january[0]["side"], "right");
}

#[test]
fn the_same_override_on_both_cards_matches_whatever_its_id() {
    let service = seeded();
    let suppress = json!({
        "kind": "override", "from": "2027-02-11", "to": "2027-03-01",
        "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "late_fee" }
    });
    // The twin takes an earlier action, so the two overrides get different ids.
    act_on(
        &service,
        "credit-card-twin",
        json!({ "kind": "advance", "to": "2027-02-11" }),
    );
    act_on(&service, "credit-card", suppress.clone());
    act_on(&service, "credit-card-twin", suppress);
    let report = block_on(service.compare_accounts("credit-card", "credit-card-twin")).unwrap();
    let overrides = report["overrides"].as_array().unwrap();
    assert_eq!(overrides.len(), 1, "{overrides:?}");
    assert_eq!(overrides[0]["side"], "both");
    assert_eq!(overrides[0]["name"], "late_fee");
}

#[test]
fn different_overrides_with_the_same_id_stay_one_per_side() {
    let service = seeded();
    for (id, to) in [
        ("credit-card", "2027-03-01"),
        ("credit-card-twin", "2027-03-15"),
    ] {
        act_on(
            &service,
            id,
            json!({
                "kind": "override", "from": "2027-02-10", "to": to,
                "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "late_fee" }
            }),
        );
    }
    let report = block_on(service.compare_accounts("credit-card", "credit-card-twin")).unwrap();
    let overrides = report["overrides"].as_array().unwrap();
    assert_eq!(overrides.len(), 2, "{overrides:?}");
    assert_eq!(overrides[0]["id"], overrides[1]["id"]);
    assert_eq!(overrides[0]["side"], "left");
    assert_eq!(overrides[1]["side"], "right");
}

#[test]
fn accounts_on_different_revisions_or_the_same_id_do_not_compare() {
    let service = seeded();
    failure(
        block_on(service.compare_accounts("credit-card", "tiered-savings")),
        422,
        "comparison_unavailable",
    );
    failure(
        block_on(service.compare_accounts("credit-card", "credit-card")),
        422,
        "comparison_unavailable",
    );
    failure(
        block_on(service.compare_accounts("fixed-mortgage", "fixed-mortgage")),
        422,
        "comparison_unavailable",
    );
    failure(
        block_on(service.compare_accounts("credit-card", "missing")),
        404,
        "account_not_found",
    );
    failure(
        block_on(service.compare_accounts("missing", "credit-card")),
        404,
        "account_not_found",
    );
}

#[test]
fn a_date_action_moves_a_live_accounts_dated_date() {
    let service = seeded();
    let account = open_reserve(&service);
    let id = text(&account["id"]).to_owned();
    let action = json!({
        "kind": "date", "name": "review_date", "from": "2027-01-03", "value": "2027-09-01"
    });
    let preview = block_on(service.preview_action(&id, 1, action)).unwrap();
    let applied = block_on(service.apply_action(&id, 1, text(&preview["id"]))).unwrap();
    let operations = applied["snapshot"]["operations"].to_string();
    assert!(operations.contains("review_date"), "{operations}");
    let stored = block_on(service.store_for_tests().account(&id))
        .unwrap()
        .unwrap();
    // The restored state holds the new date itself, not only the journal's record of it.
    let state: Value = serde_json::from_str(&stored.state).unwrap();
    assert_eq!(
        state["snapshot"]["dates"],
        json!(["2027-09-01"]),
        "{}",
        stored.state
    );
    assert_eq!(
        state["snapshot"]["dated_dates"],
        json!([{ "2027-01-03": "2027-09-01" }]),
        "{}",
        stored.state
    );
}

#[test]
fn a_date_action_moves_a_forecasts_end_date() {
    let service = seeded();
    let last_due = |snapshot: &Value| {
        let rows = snapshot["instalments"].as_array().unwrap();
        text(&rows[rows.len() - 1]["date"]).to_owned()
    };
    let before =
        block_on(service.get_account("fixed-mortgage-forecast")).unwrap()["record"]["snapshot"]
            .clone();
    assert!(
        last_due(&before).starts_with("2056"),
        "{}",
        last_due(&before)
    );
    let preview = block_on(service.preview_action(
        "fixed-mortgage-forecast",
        1,
        json!({ "kind": "date", "name": "end_date", "from": "2026-01-15", "value": "2058-01-15" }),
    ))
    .unwrap();
    let applied =
        block_on(service.apply_action("fixed-mortgage-forecast", 1, text(&preview["id"]))).unwrap();
    assert!(
        last_due(&applied["snapshot"]).starts_with("2058"),
        "{}",
        last_due(&applied["snapshot"])
    );
}

/// A live account that accrues daily on a per-account loyalty input.
fn boosted() -> Value {
    let mut configuration: Value =
        serde_json::from_str(include_str!("../../fixtures/tiered-savings-v2.json")).unwrap();
    configuration["name"] = json!("boosted_saver");
    configuration["properties"] = json!([]);
    configuration["scheduled_transactions"][0]["amount_expression"] =
        json!("round(account.balance * customer.loyalty_boost / 365, 10)");
    configuration
}

fn boosted_inputs(extensions: Option<&str>) -> Value {
    let mut inputs = json!({
        "mode": "live", "opened_on": "2027-01-01",
        "opening_posting": { "transaction_type": "deposit", "amount": "10000" }
    });
    if let Some(boost) = extensions {
        inputs["extensions"] = json!({ "customer": { "loyalty_boost": boost } });
    }
    inputs
}

fn accrued(snapshot: &Value) -> Decimal {
    Decimal::from_str(text(&snapshot["positions"][1]["amount"])).unwrap()
}

fn advance_to(service: &Service, id: &str, revision: i64, to: &str) -> Value {
    let preview =
        block_on(service.preview_action(id, revision, json!({ "kind": "advance", "to": to })))
            .unwrap();
    block_on(service.apply_action(id, revision, text(&preview["id"]))).unwrap()
}

#[test]
fn a_per_account_extension_feeds_the_accrual_and_survives_a_restore() {
    let service = seeded();
    let published = block_on(service.publish_type(publication(boosted(), None))).unwrap();
    let revision = published["product_revision"].as_str().unwrap();
    let preview =
        block_on(service.preview_opening(revision, raw(boosted_inputs(Some("0.0365"))))).unwrap();
    let account = block_on(service.open_account("Boosted", text(&preview["id"]), None)).unwrap();
    let id = text(&account["id"]);
    // Two days: the second round trip restores the account from storage.
    let first = advance_to(&service, id, 1, "2027-01-02");
    assert_eq!(accrued(&first["snapshot"]), Decimal::from(1));
    let second = advance_to(&service, id, 2, "2027-01-03");
    assert_eq!(accrued(&second["snapshot"]), Decimal::from(2));
    let stored = block_on(service.store_for_tests().account(id))
        .unwrap()
        .unwrap();
    assert!(stored.state.contains("loyalty_boost"), "{}", stored.state);
}

#[test]
fn an_account_missing_its_extension_is_rejected_not_a_panic() {
    let service = seeded();
    let published = block_on(service.publish_type(publication(boosted(), None))).unwrap();
    let revision = published["product_revision"].as_str().unwrap();
    let preview = block_on(service.preview_opening(revision, raw(boosted_inputs(None)))).unwrap();
    let account = block_on(service.open_account("Bare", text(&preview["id"]), None)).unwrap();
    // The first accrual reads the missing input; it is an engine error.
    let result = block_on(service.preview_action(
        text(&account["id"]),
        1,
        json!({ "kind": "advance", "to": "2027-01-02" }),
    ));
    assert_eq!(result.unwrap_err().status.as_u16(), 422);
}

fn found(configuration: &Value) -> Vec<Diagnostic> {
    crate::configuration::check::check(configuration)
}

fn mortgage_configuration() -> Value {
    fixture(include_str!("../../fixtures/mortgage.json"))
}

#[test]
fn the_bundled_configurations_have_no_problems() {
    for bundle in crate::seed::BUNDLES.iter() {
        let configuration = fixture(bundle.configuration);
        let name = &configuration["name"];
        assert_eq!(found(&configuration), vec![], "{name}");
    }
}

#[test]
fn an_unknown_rule_position_is_reported_at_the_rule() {
    let mut configuration = mortgage_configuration();
    configuration["transaction_types"][0]["rules"][0][1] = json!("nope");
    let problems = found(&configuration);
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(
        problems[0].path,
        "/configuration/transaction_types/0/rules/0/1"
    );
    assert_eq!(problems[0].code, "unknown_position");
}

#[test]
fn a_day_of_month_must_be_a_whole_number() {
    let mut configuration = mortgage_configuration();
    configuration["schedule_types"][1]["day_of_month_expression"] = json!("31");
    assert_eq!(found(&configuration), vec![]);
    configuration["schedule_types"][1]["day_of_month_expression"] = json!("account.end_date");
    let problems = found(&configuration);
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(
        problems[0].path,
        "/configuration/schedule_types/1/day_of_month_expression"
    );
    assert_eq!(problems[0].code, "expression_type");
}

#[test]
fn an_instalment_may_be_solved_for_a_named_formula() {
    let mut configuration = mortgage_configuration();
    configuration["named_formulas"] =
        json!([{ "name": "owed", "expression": "account.principal + account.accrued" }]);
    configuration["instalment"]["solve_for_zero"] = json!("owed");
    assert_eq!(found(&configuration), vec![]);
    configuration["instalment"]["solve_for_zero"] = json!("nope");
    assert_eq!(found(&configuration)[0].code, "unknown_position");
}

#[test]
fn a_duplicate_name_is_reported_and_expressions_are_skipped() {
    let mut configuration = mortgage_configuration();
    configuration["positions"] =
        json!(["principal", "principal", "accrued", "interest_capitalized"]);
    configuration["scheduled_transactions"][0]["amount_expression"] = json!("account.principl * 2");
    let problems = found(&configuration);
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].path, "/configuration/positions/1");
    assert_eq!(problems[0].code, "duplicate_name");
    assert_eq!(problems[0].message, "Another position is named principal.");
}

#[test]
fn a_property_or_date_named_like_a_position_or_property_is_shadowed() {
    let mut configuration = mortgage_configuration();
    configuration["properties"] = json!(["principal", "rate"]);
    configuration["dates"] = json!(["end_date", "rate", "principal"]);
    let problems: Vec<_> = found(&configuration)
        .into_iter()
        .filter(|d| d.code == "shadowed_name")
        .collect();
    let summary: Vec<_> = problems
        .iter()
        .map(|d| (d.path.as_str(), d.message.as_str()))
        .collect();
    assert_eq!(
        summary,
        vec![
            (
                "/configuration/properties/0",
                "principal is also a position; expressions would read the position."
            ),
            (
                "/configuration/dates/1",
                "rate is also a property; expressions would read the property."
            ),
            (
                "/configuration/dates/2",
                "principal is also a position; expressions would read the position."
            ),
        ]
    );
}

#[test]
fn a_bad_expression_is_reported_with_its_span() {
    let mut configuration = mortgage_configuration();
    configuration["scheduled_transactions"][0]["amount_expression"] = json!("account.principl * 2");
    let problems = found(&configuration);
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(
        problems[0].path,
        "/configuration/scheduled_transactions/0/amount_expression"
    );
    assert_eq!(problems[0].code, "expression_invalid");
    let span = problems[0].span.as_ref().unwrap();
    assert_eq!((span.start, span.end), (0, 16));
}

#[test]
fn several_problems_are_all_reported() {
    let mut configuration = mortgage_configuration();
    configuration["scheduled_transactions"][0]["schedule"] = json!("missing");
    configuration["scheduled_transactions"][0]["amount_expression"] = json!("account.principl * 2");
    let codes: Vec<_> = found(&configuration).into_iter().map(|d| d.code).collect();
    assert_eq!(codes, ["unknown_schedule", "expression_invalid"]);
}

#[test]
fn names_are_checked_for_shape_reserved_words_and_emptiness() {
    let mut configuration = mortgage_configuration();
    configuration["positions"] = json!(["principal", "start_date", "9x", ""]);
    let codes: Vec<_> = found(&configuration)
        .into_iter()
        .filter(|d| d.code != "unknown_position")
        .map(|d| (d.path, d.code))
        .collect();
    assert_eq!(
        codes,
        [
            (
                "/configuration/positions/1".to_owned(),
                "reserved_name".to_owned()
            ),
            (
                "/configuration/positions/2".to_owned(),
                "invalid_name".to_owned()
            ),
            (
                "/configuration/positions/3".to_owned(),
                "required".to_owned()
            ),
        ]
    );
}

#[test]
fn schedules_kinds_and_cycles_are_checked() {
    let mut configuration = mortgage_configuration();
    configuration["schedule_types"][0]["end_type"] = json!("EndDate");
    configuration["schedule_types"][0]["end_date_expression"] = Value::Null;
    configuration["transaction_types"][0]["frozen"] = json!(true);
    configuration["transaction_types"][0]["internal"] = json!(true);
    let name = configuration["transaction_types"][0]["name"].clone();
    configuration["triggered_transactions"] = json!([
        { "name": "a", "trigger": name, "generated": "interestCapitalised", "amount_expression": "1" },
        { "name": "b", "trigger": "interestCapitalised", "generated": name, "amount_expression": "1" }
    ]);
    let problems = found(&configuration);
    let at = |code: &str| problems.iter().find(|d| d.code == code);
    assert_eq!(
        at("required").unwrap().path,
        "/configuration/schedule_types/0/end_date_expression"
    );
    assert_eq!(
        at("invalid_kind").unwrap().path,
        "/configuration/transaction_types/0/internal"
    );
    let cycle = at("trigger_cycle");
    assert!(cycle.is_some(), "{problems:?}");
    assert_eq!(
        cycle.unwrap().path,
        "/configuration/triggered_transactions/0"
    );
}

#[test]
fn an_unknown_calendar_and_a_bad_shape_are_reported() {
    let mut configuration = fixture(include_str!("../../fixtures/calendar-mortgage.json"));
    configuration["calendars"] = json!([]);
    let problems = found(&configuration);
    assert!(
        problems
            .iter()
            .all(|d| d.code == "unknown_calendar" && d.path.contains("/calendar_names/")),
        "{problems:?}"
    );
    assert!(!problems.is_empty());
    let shape = found(&json!({ "name": "x" }));
    assert_eq!(shape.len(), 1);
    assert_eq!(shape[0].code, "invalid_shape");
}

#[test]
fn a_shape_error_inside_the_product_names_its_path() {
    let mut configuration = mortgage_configuration();
    configuration["scheduled_transactions"][0]["amount_expression"] = json!(5);
    let problems = found(&configuration);
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].code, "invalid_shape");
    assert_eq!(
        problems[0].path,
        "/configuration/scheduled_transactions/0/amount_expression"
    );
}

#[test]
fn validating_a_bad_configuration_lists_its_problems() {
    let mut configuration = mortgage_configuration();
    configuration["transaction_types"][0]["rules"][0][1] = json!("nope");
    let service = empty();
    let problems = diagnostics(
        block_on(service.validate_type(configuration, None)),
        "configuration_invalid",
    );
    assert_eq!(problems[0].code, "unknown_position");
}

#[test]
fn an_extension_namespace_is_in_scope_when_checking() {
    assert_eq!(found(&boosted()), Vec::<Diagnostic>::new());
}

#[test]
fn an_exported_workspace_imports_back_unchanged() {
    let service = seeded();
    let preview = block_on(service.preview_action(
        "tiered-savings",
        1,
        json!({
            "kind": "override", "id": "x", "from": "2027-01-02",
            "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }
        }),
    ))
    .unwrap();
    block_on(service.apply_action("tiered-savings", 1, text(&preview["id"]))).unwrap();
    let before = block_on(service.get_account("tiered-savings")).unwrap();
    let document = block_on(service.export_workspace()).unwrap();
    assert_eq!(document["format"], "transaction-rules-demo.workspace");
    assert_eq!(document["version"], 1);
    assert!(document["tables"].get("previews").is_none());
    block_on(service.reset()).unwrap();
    block_on(service.import_workspace(document)).unwrap();
    assert_eq!(
        block_on(service.get_account("tiered-savings")).unwrap(),
        before
    );
    assert_eq!(before["record"]["revision"], 2);
}

#[test]
fn a_workspace_that_cannot_be_loaded_is_refused_and_changes_nothing() {
    let service = seeded();
    let before = block_on(service.get_account("tiered-savings")).unwrap();
    let good = block_on(service.export_workspace()).unwrap();
    let mut other_format = good.clone();
    other_format["format"] = json!("other");
    let mut other_version = good.clone();
    other_version["version"] = json!(2);
    let mut other_schema = good.clone();
    other_schema["schema"] = json!(good["schema"].as_i64().unwrap() + 1);
    let mut unreadable = good.clone();
    unreadable["tables"]["account_types"][0]["configuration"] = json!("{}");
    let mut no_tables = good.clone();
    no_tables["tables"] = json!(null);
    for document in [
        other_format,
        other_version,
        other_schema,
        unreadable,
        no_tables,
    ] {
        failure(
            block_on(service.import_workspace(document)),
            422,
            "invalid_workspace",
        );
        assert_eq!(
            block_on(service.get_account("tiered-savings")).unwrap(),
            before
        );
    }
    assert_eq!(block_on(service.export_workspace()).unwrap(), good);
}

#[test]
fn a_document_of_another_format_is_refused_as_not_a_workspace_export() {
    let service = seeded();
    let good = block_on(service.export_workspace()).unwrap();
    for document in [json!({ "format": "other" }), json!({}), json!([])] {
        let detail = failure(
            block_on(service.import_workspace(document)),
            422,
            "invalid_workspace",
        );
        assert_eq!(detail, "This file is not a workspace export.");
    }
    assert_eq!(block_on(service.export_workspace()).unwrap(), good);
}

#[test]
fn an_unreadable_configuration_is_refused_before_the_store_is_touched() {
    let service = seeded();
    let good = block_on(service.export_workspace()).unwrap();
    // The orphan row would make the store itself fail, with a different error. The
    // configuration check runs first, so the refusal is the document's own 422.
    let mut document = good.clone();
    document["tables"]["account_types"][0]["configuration"] = json!("{}");
    document["tables"]["accounts"][0]["product_revision"] = json!("missing");
    failure(
        block_on(service.import_workspace(document)),
        422,
        "invalid_workspace",
    );
    assert_eq!(block_on(service.export_workspace()).unwrap(), good);
}

#[test]
fn importing_clears_the_stored_previews() {
    let service = seeded();
    let preview = block_on(service.preview_action(
        "tiered-savings",
        1,
        json!({
            "kind": "override", "id": "x", "from": "2027-01-02",
            "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }
        }),
    ))
    .unwrap();
    let document = block_on(service.export_workspace()).unwrap();
    block_on(service.import_workspace(document)).unwrap();
    let error =
        block_on(service.apply_action("tiered-savings", 1, text(&preview["id"]))).unwrap_err();
    assert_eq!(error.status.as_u16(), 404, "{}", error.detail);
}

#[test]
fn a_returning_workspace_gets_the_bundled_calendars_as_new_revisions_and_keeps_its_revisions() {
    use crate::repo::{AccountTypes, Calendars, NewAccountType, Workspace};
    use crate::service::{describe, embedded_calendars, lineage_of, normalised, revision_of};
    let store = Arc::new(SqliteStore::in_memory().unwrap());
    let service = Service::new(store.clone());
    let bundle = crate::seed::BUNDLES
        .iter()
        .find(|b| {
            b.configuration == include_str!("../../fixtures/catalog/01-everyday-checking.json")
        })
        .unwrap();
    let bundled: Value = serde_json::from_str(bundle.configuration).unwrap();
    assert_eq!(bundled["calendars"][0]["name"], "US");
    let expected = normalised(&bundled["calendars"][0]).unwrap();
    // An older release stored this revision with a calendar of its own.
    let old = json!({ "name": "US", "is_default": true,
        "holidays": [{ "description": "Older release holiday", "value": "2020-01-01" }] });
    assert_ne!(normalised(&old).unwrap(), expected);
    let mut configuration = bundled.clone();
    configuration["calendars"] = json!([old]);
    let revision = revision_of(&bundle.seeds().unwrap()).unwrap();
    block_on(store.insert_account_type(NewAccountType {
        revision: Some(revision.clone()),
        descriptor: describe(&configuration).unwrap(),
        lineage: lineage_of(&configuration),
        calendars: embedded_calendars(&configuration).unwrap(),
        configuration,
        presentation: Some(json!({})),
        base_revision: None,
        note: None,
    }))
    .unwrap();
    block_on(store.mark_seeded()).unwrap();
    let before = block_on(store.account_type(&revision)).unwrap().unwrap();
    assert_eq!(before.calendar_bindings.len(), 1);

    block_on(service.ensure_seeded()).unwrap();

    let after = block_on(store.account_type(&revision)).unwrap().unwrap();
    assert_eq!(after.configuration["calendars"], json!([old]));
    assert_eq!(after.calendar_bindings, before.calendar_bindings);
    let calendars = block_on(store.calendars()).unwrap();
    let us: Vec<_> = calendars.iter().filter(|c| c.lineage == "US").collect();
    assert_eq!(us[0].revision, before.calendar_bindings[0]);
    assert!(us.iter().any(|c| c.body == expected));
    assert_eq!(after.presentation, Some(bundle.presentation().unwrap()));

    let count = block_on(store.calendars()).unwrap().len();
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(store.calendars()).unwrap().len(), count);
}

const WORKSPACE_0_3_1: &str = include_str!("fixtures/workspace-0.3.1.json");
const WORKSPACE_0_4_0: &str = include_str!("fixtures/workspace-0.4.0.json");
const OLD_EXPORT_DETAIL: &str = "This workspace was exported by an earlier version of the demo, and transaction-rules 0.6.0 cannot read it.";

fn account_ids(accounts: &[Value]) -> Vec<String> {
    accounts
        .iter()
        .map(|a| text(&a["id"]).to_string())
        .collect()
}

#[test]
fn a_0_3_1_workspace_starts_clean() {
    an_old_workspace_starts_clean(WORKSPACE_0_3_1);
}

#[test]
fn a_0_4_0_workspace_starts_clean() {
    an_old_workspace_starts_clean(WORKSPACE_0_4_0);
}

/// The generation is what protects a returning visitor: no live account of 0.4.0 opens now.
#[test]
fn the_engine_cannot_read_a_0_4_0_live_account() {
    let fixture: Value = serde_json::from_str(WORKSPACE_0_4_0).unwrap();
    for account in fixture["tables"]["accounts"].as_array().unwrap() {
        let state: Value = serde_json::from_str(text(&account["state"])).unwrap();
        if state["mode"] == "live" {
            let read = serde_json::from_value::<transaction_rules::AccountState>(state["snapshot"].clone());
            assert!(read.is_err(), "{}", account["id"]);
        }
    }
}

fn an_old_workspace_starts_clean(old: &str) {
    use crate::repo::{Workspace, WorkspaceDump};
    let fresh = seeded();
    let fresh_accounts = block_on(fresh.list_accounts()).unwrap();

    // A returning browser's OPFS store holds the old workspace as it was stored.
    let fixture: Value = serde_json::from_str(old).unwrap();
    let store = Arc::new(SqliteStore::in_memory().unwrap());
    block_on(store.import_workspace(WorkspaceDump {
        schema: fixture["schema"].as_i64().unwrap(),
        tables: fixture["tables"].as_object().unwrap().clone(),
    }))
    .unwrap();
    let service = Service::new(store);
    block_on(service.ensure_seeded()).unwrap();

    block_on(service.list_types(None)).unwrap();
    let accounts = block_on(service.list_accounts()).unwrap();
    assert_eq!(account_ids(&accounts), account_ids(&fresh_accounts));
    let labels: Vec<&str> = accounts
        .iter()
        .map(|a| a["label"].as_str().unwrap_or(""))
        .collect();
    assert!(
        !labels.contains(&"My balloon") && !labels.contains(&"My savings"),
        "{labels:?}"
    );
    let balloon = block_on(service.get_account("balloon-mortgage")).unwrap();
    assert_eq!(balloon["record"]["revision"], 1);
    for id in account_ids(&accounts) {
        block_on(service.get_account(&id)).unwrap();
    }

    let before = block_on(service.export_workspace()).unwrap();
    block_on(service.ensure_seeded()).unwrap();
    assert_eq!(block_on(service.export_workspace()).unwrap(), before);
}

#[test]
fn importing_an_export_of_an_earlier_engine_is_refused() {
    for old in [WORKSPACE_0_3_1, WORKSPACE_0_4_0] {
        importing_is_refused(old);
    }
}

fn importing_is_refused(old: &str) {
    let service = seeded();
    let before = block_on(service.export_workspace()).unwrap();
    let accounts = block_on(service.list_accounts()).unwrap();
    let fixture: Value = serde_json::from_str(old).unwrap();
    let detail = failure(
        block_on(service.import_workspace(fixture)),
        422,
        "invalid_workspace",
    );
    assert_eq!(detail, OLD_EXPORT_DETAIL);
    assert_eq!(block_on(service.list_accounts()).unwrap(), accounts);
    assert_eq!(block_on(service.export_workspace()).unwrap(), before);
}

#[test]
fn importing_an_export_without_the_seeded_marker_is_refused() {
    let service = seeded();
    let before = block_on(service.export_workspace()).unwrap();
    let accounts = block_on(service.list_accounts()).unwrap();
    let mut no_table = before.clone();
    no_table["tables"]
        .as_object_mut()
        .unwrap()
        .remove("workspace");
    let mut no_marker = before.clone();
    no_marker["tables"]["workspace"] = json!([{ "name": "other", "value": "1" }]);
    for document in [no_table, no_marker] {
        let detail = failure(
            block_on(service.import_workspace(document)),
            422,
            "invalid_workspace",
        );
        assert_eq!(detail, OLD_EXPORT_DETAIL);
    }
    assert_eq!(block_on(service.list_accounts()).unwrap(), accounts);
    assert_eq!(block_on(service.export_workspace()).unwrap(), before);
}

#[test]
fn a_stored_document_with_the_old_chart_series_is_read_as_lines() {
    let (store, service) = stored();
    let published = block_on(service.publish_type(publication(reserve(), None))).unwrap();
    let revision = text(&published["product_revision"]).to_owned();
    let old = json!({
        "presentation_version": 1,
        "overview": { "chart": { "series": [{ "position": "cash_on_hand", "label": "Cash" }] } }
    });
    store
        .connection()
        .execute(
            "UPDATE account_types SET presentation = ?1 WHERE revision = ?2",
            rusqlite::params![old.to_string(), revision],
        )
        .unwrap();

    let served = block_on(service.get_type(&revision)).unwrap();
    let chart = &served["display"]["overview"]["chart"];
    assert_eq!(chart["scales"], "shared");
    assert_eq!(
        chart["lines"],
        json!([{ "id": "cash_on_hand", "label": "Cash", "positions": ["cash_on_hand"] }])
    );
    // The Studio is served the same upgraded document, so editing it starts valid.
    assert_eq!(served["presentation"]["overview"]["chart"], *chart);
    let listed = block_on(service.list_types(None)).unwrap();
    assert_eq!(listed[0]["presentation"]["overview"]["chart"], *chart);
    let preview = block_on(service.preview_opening(&revision, raw(reserve_inputs()))).unwrap();
    block_on(service.open_account("Reserve", preview["id"].as_str().unwrap(), None)).unwrap();
    assert_eq!(block_on(service.list_types(None)).unwrap().len(), 1);
    let mut edited = publication(reserve(), Some(served["presentation"].clone()));
    edited.base_revision = Some(revision);
    let republished = block_on(service.publish_type(edited));
    assert!(republished.is_ok(), "{republished:?}");
}

#[test]
fn publishing_the_old_chart_series_is_still_refused() {
    let service = empty();
    let document = json!({
        "presentation_version": 1,
        "overview": { "chart": { "series": [{ "position": "cash_on_hand" }] } }
    });
    diagnostics(
        block_on(service.publish_type(publication(reserve(), Some(document)))),
        "presentation_invalid",
    );
}

#[test]
fn the_old_chart_series_upgrade_keeps_the_first_of_a_repeated_position() {
    let old = json!({
        "overview": { "summary_position": "a", "chart": { "series": [
            { "position": "a" }, { "position": "b", "label": "Bee" }, { "position": "a", "label": "Again" }
        ] } }
    });
    let upgraded = crate::service::upgraded_presentation(old);
    assert_eq!(
        upgraded,
        json!({ "overview": { "summary_position": "a", "chart": { "scales": "shared", "lines": [
            { "id": "a", "label": "a", "positions": ["a"] },
            { "id": "b", "label": "Bee", "positions": ["b"] }
        ] } } })
    );
    let current = json!({ "overview": { "chart": { "lines": [], "scales": "shared" } } });
    assert_eq!(
        crate::service::upgraded_presentation(current.clone()),
        current
    );
    assert_eq!(crate::service::upgraded_presentation(json!({})), json!({}));
}

#[test]
fn a_stored_unit_on_a_position_is_dropped_when_the_document_is_read() {
    let old = json!({ "positions": {
        "balance": { "label": "Balance", "unit": "currency" }, "flag": { "unit": "number" }
    }, "properties": { "margin": { "unit": "percent" } } });
    assert_eq!(
        crate::service::upgraded_presentation(old),
        json!({ "positions": { "balance": { "label": "Balance" }, "flag": {} },
            "properties": { "margin": { "unit": "percent" } } })
    );
}

#[test]
fn an_empty_old_chart_series_upgrades_to_no_chart() {
    for series in [json!([]), json!([{ "label": "No position" }])] {
        let old = json!({ "overview": { "summary_position": "a", "chart": { "series": series } } });
        assert_eq!(
            crate::service::upgraded_presentation(old),
            json!({ "overview": { "summary_position": "a" } })
        );
    }
}
