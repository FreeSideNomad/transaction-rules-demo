//! Live accounts of Account Types with an instalment rule (transaction-rules 0.4.0).

use crate::presentation::model::Mode;
use crate::presentation::recipe::OpeningForm;
use crate::service::{OpeningRequest, Service};
use futures::executor::block_on;
use serde_json::{Value, json};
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
    let forecast = block_on(service.get_account("fixed-mortgage")).unwrap(); // `fixed-mortgage-forecast` after Task 8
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
fn forecast_instalments_carry_posted_false() {
    let service = service();
    let view = block_on(service.get_account("fixed-mortgage")).unwrap();
    // Until Task 8 the seed is a forecast account; Task 8 switches this to fixed-mortgage-forecast (D1).
    let rows = view["record"]["snapshot"]["instalments"]
        .as_array()
        .unwrap();
    assert!(rows.iter().all(|r| r["posted"] == false));
}
