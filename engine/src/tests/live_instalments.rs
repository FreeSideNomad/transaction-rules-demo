//! Live accounts of Account Types with an instalment rule (transaction-rules 0.4.0).

use super::service::publication;
use crate::presentation::model::Mode;
use crate::presentation::recipe::OpeningForm;
use crate::service::{OpeningRequest, Service};
use futures::executor::block_on;
use serde_json::{Value, json};
use rust_decimal::Decimal;
use std::sync::Arc;

fn service() -> Service {
    Service::new(Arc::new(crate::tests::seeded_store()))
}

fn live_form(opened_on: &str, values: &[(&str, &str)]) -> OpeningRequest {
    OpeningRequest::Form(OpeningForm {
        mode: Some(Mode::Live),
        opened_on: opened_on.into(),
        currency: None,
        calendars: None,
        values: values
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
    })
}

/// Opens a live fixed mortgage on 2026-01-15 and runs it to `to`.
fn open_live_mortgage(service: &Service, to: &str) -> Value {
    let preview = block_on(service.preview_opening(
        "fixed-mortgage-v1",
        live_form(
            "2026-01-15",
            &[("loan_amount", "500000"), ("term_years", "30")],
        ),
    ))
    .unwrap();
    let opened =
        block_on(service.open_account("Live mortgage", preview["id"].as_str().unwrap(), None))
            .unwrap();
    advance(service, opened["id"].as_str().unwrap(), to)
}

/// Runs day ends to `to` and returns the applied resource: `{id, label, revision, snapshot}`.
/// `open_account` and `apply_action` return that shape; only `get_account` wraps it in `record`.
fn advance(service: &Service, id: &str, to: &str) -> Value {
    let revision = block_on(service.get_account(id)).unwrap()["record"]["revision"]
        .as_i64()
        .unwrap();
    let preview =
        block_on(service.preview_action(id, revision, json!({ "kind": "advance", "to": to })))
            .unwrap();
    block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap()
}

/// The schedule of an applied resource or a preview (both carry `snapshot` at the top).
fn instalments(resource: &Value) -> &Vec<Value> {
    resource["snapshot"]["instalments"]
        .as_array()
        .expect("a live instalment view lists its schedule")
}

#[test]
fn a_live_mortgage_opens_solved_and_lists_its_whole_schedule() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    assert_eq!(view["snapshot"]["mode"], "live");
    let rows = instalments(&view);
    assert_eq!(rows.len(), 360);
    // The live solve equals the forecast solve of the same form: compare with the seeded forecast account.
    let forecast = block_on(service.get_account("fixed-mortgage-forecast")).unwrap();
    let forecast_rows = forecast["record"]["snapshot"]["instalments"]
        .as_array()
        .unwrap();
    assert_eq!(rows[0]["date"], "2026-02-15");
    assert_eq!(
        rows[0]["amount"], forecast_rows[0]["amount"],
        "live and forecast solve the same first payment"
    );
    let posted: Vec<_> = rows
        .iter()
        .filter(|r| r["posted"] == true)
        .map(|r| r["date"].as_str().unwrap())
        .collect();
    // Business date 2026-05-01: the 15th-of-month slots before it are posted, 2026-05-15 is not.
    assert_eq!(posted, ["2026-02-15", "2026-03-15", "2026-04-15"]);
    let redemptions = view["snapshot"]["postings"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|p| p["type"] == "redemption")
        .count();
    assert_eq!(redemptions, 3, "each posted instalment is in the ledger");
}

#[test]
fn a_start_of_day_instalment_on_the_business_date_is_posted() {
    // The balloon mortgage pays StartOfDay on month ends; 2026-12-31 is a slot. At business date
    // 2026-12-31 that instalment has already posted when the day opened [A8], so it is frozen;
    // a solve from the business date is allowed and starts the next day.
    let service = service();
    let preview = block_on(service.preview_opening(
        "balloon-mortgage-v1",
        live_form(
            "2026-01-30",
            &[("loan_amount", "500000"), ("maturity", "2030-06-30")],
        ),
    ))
    .unwrap();
    let opened =
        block_on(service.open_account("Live balloon", preview["id"].as_str().unwrap(), None))
            .unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    let view = advance(&service, &id, "2026-12-31");
    let year_end = instalments(&view)
        .iter()
        .find(|r| r["date"] == "2026-12-31")
        .unwrap();
    assert_eq!(year_end["posted"], true);
    let revision = view["revision"].as_i64().unwrap();
    let refused = block_on(service.preview_action(&id, revision,
        json!({ "kind": "solve", "from": "2026-12-31", "fixed": { "2026-12-31": "0" }, "adjust_final": true })));
    assert!(
        format!("{:?}", refused.unwrap_err())
            .contains("The instalment on 2026-12-31 is already posted.")
    );
    let solved = block_on(service.preview_action(
        &id,
        revision,
        json!({ "kind": "solve", "from": "2026-12-31", "fixed": {}, "adjust_final": true }),
    ))
    .unwrap();
    let kept = instalments(&solved)
        .iter()
        .find(|r| r["date"] == "2026-12-31")
        .unwrap();
    assert_eq!(
        kept["amount"], year_end["amount"],
        "the slot on the business date keeps its amount"
    );
}

#[test]
fn a_live_solve_refuses_posted_instalments() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let past = block_on(service.preview_action(
        id,
        revision,
        json!({ "kind": "solve", "from": "2026-04-01", "fixed": {}, "adjust_final": true }),
    ));
    let message = format!("{:?}", past.unwrap_err());
    assert!(
        message.contains("Past instalments cannot change. Solve from 2026-05-01 or later."),
        "{message}"
    );
    let fixed_past = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2026-04-15": "0" }, "adjust_final": true })));
    let message = format!("{:?}", fixed_past.unwrap_err());
    assert!(
        message.contains("The instalment on 2026-04-15 is already posted."),
        "{message}"
    );
}

#[test]
fn a_live_solve_names_a_past_date_that_is_not_an_instalment() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let refused = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2026-04-20": "0" }, "adjust_final": true })));
    let message = format!("{:?}", refused.unwrap_err());
    assert!(message.contains("There is no instalment on 2026-04-20."), "{message}");
    assert!(!message.contains("already posted"), "{message}");
}

#[test]
fn a_live_solve_fixes_a_future_instalment_and_re_solves_the_rest() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let before = instalments(&view).clone();
    let preview = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2026-05-15": "0" }, "adjust_final": true }))).unwrap();
    assert!(preview["snapshot"]["projection"]["payment"].is_string());
    let applied =
        block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap();
    let after = instalments(&applied);
    assert_eq!(after[..3], before[..3], "posted instalments are unchanged");
    let holiday = after.iter().find(|r| r["date"] == "2026-05-15").unwrap();
    assert_eq!(
        (holiday["amount"].as_str(), holiday["fixed"].as_bool()),
        (Some("0"), Some(true))
    );
    assert_ne!(
        after[4]["amount"], before[4]["amount"],
        "later instalments re-solve around the holiday"
    );
}

#[test]
fn a_live_fixed_instalment_keeps_its_amount_and_moves_the_others() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let before = instalments(&view).clone();
    let preview = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2027-03-15": "1234.56" }, "adjust_final": true }))).unwrap();
    let rows = instalments(&preview);
    let row = |rows: &Vec<Value>, date: &str| {
        let row = rows.iter().find(|r| r["date"] == date).unwrap();
        (row["amount"].clone(), row["fixed"].clone())
    };
    assert_eq!(row(&before, "2027-03-15").1, json!(false));
    assert_eq!(row(rows, "2027-03-15"), (json!("1234.56"), json!(true)));
    assert_eq!(row(&before, "2027-02-15").0, json!("2761.79"));
    assert_eq!(row(rows, "2027-02-15").0, json!("2769.90"));
}

#[test]
fn a_posted_instalment_keeps_its_fixed_flag_through_a_later_re_solve() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-05-01", "fixed": { "2026-05-15": "0" }, "adjust_final": true }))).unwrap();
    let fixed =
        block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap();
    let passed = advance(&service, id, "2026-06-01");
    let revision = passed["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision,
        json!({ "kind": "solve", "from": "2026-06-01", "fixed": {}, "adjust_final": true }))).unwrap();
    let applied =
        block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap();
    assert_eq!(fixed["id"], applied["id"]);
    let row = instalments(&applied)
        .iter()
        .find(|r| r["date"] == "2026-05-15")
        .unwrap();
    assert_eq!(
        (row["posted"].as_bool(), row["fixed"].as_bool(), row["amount"].as_str()),
        (Some(true), Some(true), Some("0"))
    );
}

#[test]
fn forecast_instalments_carry_posted_false() {
    let service = service();
    let view = block_on(service.get_account("fixed-mortgage-forecast")).unwrap();
    let rows = view["record"]["snapshot"]["instalments"]
        .as_array()
        .unwrap();
    assert!(rows.iter().all(|r| r["posted"] == false));
}

#[test]
fn forecasting_a_live_account_projects_a_copy_and_changes_nothing() {
    let service = service();
    let view = open_live_mortgage(&service, "2026-05-01");
    let id = view["id"].as_str().unwrap();
    let revision = view["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(
        id,
        revision,
        json!({ "kind": "forecast", "to": "2027-05-01" }),
    ))
    .unwrap();
    let projection = &preview["snapshot"]["projection"];
    assert_eq!(projection["through"], "2027-05-01");
    let projected = projection["postings"].as_array().unwrap();
    assert!(
        projected
            .iter()
            .all(|p| p["valueDate"].as_str().unwrap() >= "2026-05-01"),
        "starts from today"
    );
    assert_eq!(
        projected
            .iter()
            .filter(|p| p["type"] == "redemption")
            .count(),
        12
    );
    assert_eq!(
        preview["snapshot"]["positions"], view["snapshot"]["positions"],
        "the baseline is today"
    );
    assert_ne!(projection["positions"], view["snapshot"]["positions"]);
    let unchanged = block_on(service.get_account(id)).unwrap();
    assert_eq!(unchanged["record"]["snapshot"], view["snapshot"]);
    assert_eq!(unchanged["record"]["revision"], view["revision"]);
    // Applying the preview records a revision but leaves positions, postings and schedule alone.
    let applied =
        block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap();
    for key in ["positions", "postings", "instalments"] {
        assert_eq!(
            applied["snapshot"][key], view["snapshot"][key],
            "applying a forecast leaves {key} unchanged"
        );
    }
    assert_eq!(applied["snapshot"]["businessDate"], view["snapshot"]["businessDate"]);
}

#[test]
fn a_tiered_savings_live_account_can_forecast_too() {
    let service = service();
    let view = block_on(service.get_account("tiered-savings")).unwrap();
    let revision = view["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(
        "tiered-savings",
        revision,
        json!({ "kind": "forecast", "to": "2027-03-31" }),
    ))
    .unwrap();
    assert!(
        !preview["snapshot"]["projection"]["postings"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn a_dated_change_on_a_live_mortgage_re_solves_its_future_instalments() {
    let service = service();
    // The tracker type re-solves when its margin changes (PRODUCTS.md #6).
    let preview = block_on(service.preview_opening(
        "tracker-mortgage-v1",
        live_form(
            "2026-01-30",
            &[
                ("loan_amount", "400000"),
                ("term_years", "30"),
                ("margin_percent", "0"),
            ],
        ),
    ))
    .unwrap();
    let opened =
        block_on(service.open_account("Live tracker", preview["id"].as_str().unwrap(), None))
            .unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    // 2026-07-31 is a MonthEnd StartOfDay slot, so at business date 2026-07-31 it is already posted.
    let view = advance(&service, &id, "2026-07-31");
    let before = instalments(&view).clone();
    let revision = view["revision"].as_i64().unwrap();
    let change = block_on(service.preview_action(
        &id,
        revision,
        json!({ "kind": "property", "name": "margin", "from": "2026-07-31", "value": "0.01" }),
    ))
    .unwrap();
    assert!(
        change["snapshot"]["projection"]["payment"].is_string(),
        "the change re-solved"
    );
    let after = instalments(&change);
    let posted = before.iter().filter(|r| r["posted"] == true).count();
    assert_eq!(
        after[..posted],
        before[..posted],
        "posted instalments are frozen"
    );
    let amount = |row: &Value| row["amount"].as_str().unwrap().parse::<Decimal>().unwrap();
    assert!(
        amount(&after[posted]) > amount(&before[posted]),
        "a higher margin raises the next payment: {} to {}",
        before[posted]["amount"],
        after[posted]["amount"]
    );
}

#[test]
fn a_backdated_change_replays_and_re_solves_the_future() {
    // D4 (a): no bundled instalment type allows back-valuation, so publish a copy of the tracker
    // mortgage that does. Its `margin` property drives daily interest, so a backdated margin
    // change moves accruals inside the window. (The fixed mortgage's properties, `advance` and
    // `payment`, drive no posting in a mid-term window.)
    let service = service();
    let mut configuration: Value = serde_json::from_str(include_str!(
        "../../fixtures/catalog/06-tracker-mortgage.json"
    ))
    .unwrap();
    configuration["max_back_value_days"] = json!(31);
    configuration["name"] = json!("Back-valued tracker");
    let presentation: Value = serde_json::from_str(include_str!(
        "../../fixtures/catalog/06-tracker-mortgage.presentation.json"
    ))
    .unwrap();
    let published =
        block_on(service.publish_type(publication(configuration, Some(presentation)))).unwrap();
    let revision = published["product_revision"].as_str().unwrap();
    let preview = block_on(service.preview_opening(
        revision,
        live_form(
            "2026-01-30",
            &[
                ("loan_amount", "400000"),
                ("term_years", "30"),
                ("margin_percent", "0"),
            ],
        ),
    ))
    .unwrap();
    let opened =
        block_on(service.open_account("Back-valued", preview["id"].as_str().unwrap(), None))
            .unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    let view = advance(&service, &id, "2026-08-14");
    let revision = view["revision"].as_i64().unwrap();
    let change = block_on(service.preview_action(
        &id,
        revision,
        json!({ "kind": "property", "name": "margin", "from": "2026-08-03", "value": "0.01" }),
    ))
    .unwrap();
    let postings = change["snapshot"]["postings"].as_array().unwrap();
    assert!(
        postings.iter().any(|p| p["adjustment"] == true),
        "the backdated change replays"
    );
    assert!(
        change["snapshot"]["projection"]["payment"].is_string(),
        "and re-solves"
    );
}

#[test]
fn a_dated_change_that_removes_a_fixed_slot_still_applies_and_re_solves() {
    let service = service();
    let preview = block_on(service.preview_opening(
        "tracker-mortgage-v1",
        live_form(
            "2026-01-30",
            &[
                ("loan_amount", "400000"),
                ("term_years", "30"),
                ("margin_percent", "0"),
            ],
        ),
    ))
    .unwrap();
    let opened =
        block_on(service.open_account("Live tracker", preview["id"].as_str().unwrap(), None))
            .unwrap();
    let id = opened["id"].as_str().unwrap().to_owned();
    let view = advance(&service, &id, "2026-07-31");
    // Fix a slot in the last year of the term, then shorten the term so that slot vanishes.
    let last_year = instalments(&view)[340]["date"].as_str().unwrap().to_owned();
    let revision = view["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(
        &id,
        revision,
        json!({ "kind": "solve", "from": "2026-07-31", "fixed": { last_year.clone(): "100" }, "adjust_final": true }),
    ))
    .unwrap();
    let fixed =
        block_on(service.apply_action(&id, revision, preview["id"].as_str().unwrap())).unwrap();
    let revision = fixed["revision"].as_i64().unwrap();
    let change = block_on(service.preview_action(
        &id,
        revision,
        json!({ "kind": "date", "name": "end_date", "from": "2026-07-31", "value": "2046-01-30" }),
    ))
    .unwrap_or_else(|error| panic!("the shorter term was rejected: {error:?}"));
    assert!(change["snapshot"]["projection"]["payment"].is_string());
    let rows = instalments(&change);
    assert_eq!(rows.len(), 239, "a 20-year term has 239 slots from the first month end");
    assert!(rows.iter().all(|row| row["date"] != last_year.as_str()));
}

#[test]
fn a_live_mortgage_opened_from_its_form_lists_its_solved_schedule_from_the_next_month() {
    // The form of the "a live mortgage opens with its solved schedule" browser journey.
    let service = service();
    let preview = block_on(service.preview_opening(
        "fixed-mortgage-v1",
        live_form("2027-03-15", &[("loan_amount", "300000"), ("term_years", "25")]),
    ))
    .unwrap();
    let opened = block_on(service.open_account("Presented live mortgage", preview["id"].as_str().unwrap(), None)).unwrap();
    let snapshot = &opened["snapshot"];
    assert_eq!(snapshot["mode"], "live");
    assert_eq!(snapshot["businessDate"], "2027-03-15");
    let rows = instalments(&opened);
    assert_eq!(rows.len(), 300);
    assert_eq!(rows[0]["date"], "2027-04-15");
    assert_eq!(rows[0]["posted"], false);
    assert!(rows[0]["amount"].as_str().unwrap().parse::<f64>().unwrap() > 0.0);
}

#[test]
fn a_seeded_live_mortgage_lists_its_posted_history_and_its_next_slot_unposted() {
    let service = service();
    block_on(service.ensure_seeded()).unwrap();
    let account = block_on(service.get_account("fixed-mortgage")).unwrap();
    let rows = instalments(&account["record"]);
    assert_eq!((rows[0]["date"].as_str(), rows[0]["posted"].clone()), (Some("2026-02-15"), json!(true)));
    let next = rows.iter().find(|row| row["date"] == "2027-01-15").unwrap();
    assert_eq!(next["posted"], false);
    assert_eq!(rows.iter().filter(|row| row["posted"] == true).count(), 11);
}
