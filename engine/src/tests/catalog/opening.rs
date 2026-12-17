//! A freshly opened catalog account reproduces the seeded demo account. The seeds open
//! through the recipe and run only servicing actions, so opening the same form and running
//! the same servicing actions must give the seeded figures (`seeded_baseline.json`, at the
//! business date 2026-12-31). An instalment account opened live with no actions has its
//! opening positions and its solved schedule with nothing posted (`opening_baseline.json`).

use crate::service::{OpeningRequest, Service};
use futures::executor::block_on;
use serde_json::{Value, json};
use std::sync::Arc;

/// Figures of each instalment seed's form opened live, with no actions.
fn opening_baseline() -> Value {
    serde_json::from_str(include_str!("opening_baseline.json")).unwrap()
}

/// Figures of seeded accounts at the business date 2026-12-31.
fn seeded_baseline() -> Value {
    serde_json::from_str(include_str!("seeded_baseline.json")).unwrap()
}

fn seed(file: &str) -> Value {
    super::fixture(file)
}

fn opened(id: &str) -> Value {
    opening_baseline()[id].clone()
}

fn seeded(id: &str) -> Value {
    seeded_baseline()[id].clone()
}

fn figures(service: &Service, id: &str) -> Value {
    let account = block_on(service.get_account(id)).unwrap();
    let snapshot = &account["record"]["snapshot"];
    json!({ "positions": snapshot["positions"], "instalments": snapshot["instalments"] })
}

fn seeded_service() -> Service {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    service
}

/// Opens `file`'s seed form as a new account, in `mode` when given, and returns its id.
fn open(service: &Service, file: &str, mode: Option<&str>) -> String {
    let seed = seed(file);
    let revision = seed["product_revision"].as_str().unwrap();
    let mut form = seed["form"].clone();
    if let Some(mode) = mode {
        form["mode"] = mode.into();
    }
    let form = serde_json::from_value(form).unwrap();
    let preview = block_on(service.preview_opening(revision, OpeningRequest::Form(form))).unwrap();
    let account =
        block_on(service.open_account("fresh", preview["id"].as_str().unwrap(), None)).unwrap();
    account["id"].as_str().unwrap().to_owned()
}

/// Opens `file`'s seed form as a new account and runs the servicing `actions` on it.
fn fresh(file: &str, actions: Vec<Value>) -> Value {
    let service = seeded_service();
    let id = open(&service, file, None);
    let opened = block_on(service.get_account(&id)).unwrap()["record"]["revision"]
        .as_i64()
        .unwrap();
    for (revision_number, action) in (opened..).zip(actions) {
        let preview = block_on(service.preview_action(&id, revision_number, action)).unwrap();
        block_on(service.apply_action(&id, revision_number, preview["id"].as_str().unwrap()))
            .unwrap();
    }
    figures(&service, &id)
}

/// The positions a forecast to `to` projects for `id`, previewed and not applied (applying
/// strips the projection).
fn projected_positions(service: &Service, id: &str, to: &str) -> Value {
    let account = block_on(service.get_account(id)).unwrap();
    let revision = account["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision, json!({ "kind": "forecast", "to": to }))).unwrap();
    preview["snapshot"]["projection"]["positions"].clone()
}

fn advance(to: &str) -> Value {
    json!({ "kind": "advance", "to": to })
}

fn post(kind: &str, amount: &str, value_date: &str) -> Value {
    json!({ "kind": "post", "transaction_type": kind, "amount": amount, "value_date": value_date })
}

#[test]
fn seeded_accounts_equal_the_baseline() {
    let service = seeded_service();
    for id in seeded_baseline().as_object().unwrap().keys() {
        assert_eq!(figures(&service, id), seeded(id), "{id}");
    }
}

#[test]
fn opened_interest_only_mortgage_matches_the_baseline() {
    let got = fresh("07-interest-only-mortgage.seed.json", vec![]);
    assert_eq!(got, opened("interest-only-mortgage"));
}

#[test]
fn opened_balloon_mortgage_matches_the_baseline() {
    let got = fresh("08-balloon-mortgage.seed.json", vec![]);
    assert_eq!(got, opened("balloon-mortgage"));
}

#[test]
fn opened_equipment_lease_matches_the_baseline() {
    let got = fresh("10-equipment-lease.seed.json", vec![]);
    assert_eq!(got, opened("equipment-lease"));
}

#[test]
fn opened_deferred_interest_financing_matches_the_baseline() {
    let got = fresh("11-deferred-interest-financing.seed.json", vec![]);
    assert_eq!(got, opened("deferred-interest-financing"));
}

/// A live and a forecast opening of the same form project the same positions at maturity.
#[test]
fn live_and_forecast_openings_project_the_same_maturity() {
    let service = seeded_service();
    for (file, maturity) in [
        ("07-interest-only-mortgage.seed.json", "2036-01-15"),
        ("08-balloon-mortgage.seed.json", "2030-06-30"),
        ("10-equipment-lease.seed.json", "2029-01-02"),
        ("11-deferred-interest-financing.seed.json", "2027-01-04"),
    ] {
        let live = open(&service, file, Some("live"));
        let forecast = open(&service, file, Some("forecast"));
        let projected = projected_positions(&service, &live, maturity);
        assert!(projected.as_array().is_some_and(|rows| !rows.is_empty()), "{file}");
        assert_eq!(projected, projected_positions(&service, &forecast, maturity), "{file}");
    }
}

/// The live mortgages post the first instalment a forecast opening of the same form solves,
/// which `SEEDED_INSTALMENTS` pins.
#[test]
fn live_mortgages_post_the_forecast_first_instalment() {
    let service = seeded_service();
    for (file, first) in [("mortgage.seed.json", "2026-02-15"), ("calendar-mortgage.seed.json", "2026-02-17")] {
        let path = format!("../{file}");
        let forecast = open(&service, &path, Some("forecast"));
        let instalment = |id: &str| {
            let account = block_on(service.get_account(id)).unwrap();
            account["record"]["snapshot"]["instalments"]
                .as_array()
                .unwrap()
                .iter()
                .find(|row| row["date"] == first)
                .map(|row| row["amount"].clone())
                .unwrap_or_else(|| panic!("{id} has no instalment on {first}"))
        };
        let seeded = seed(&path)["id"].as_str().unwrap().to_owned();
        assert_eq!(instalment(&seeded), instalment(&forecast), "{file}");
    }
}

#[test]
fn opened_revolving_credit_facility_matches_the_baseline() {
    let got = fresh("15-revolving-credit-facility.seed.json", vec![
            advance("2026-03-02"),
            post("draw", "100000", "2026-03-02"),
            advance("2026-06-01"),
            post("repay", "150000", "2026-06-01"),
            advance("2026-12-31"),
        ]);
    assert_eq!(got, seeded("revolving-credit-facility"));
}

#[test]
fn opened_brokerage_margin_matches_the_baseline() {
    let got = fresh(
        "19-brokerage-margin.seed.json",
        vec![
            post("deposit_cash", "20000", "2026-01-02"),
            post("margin_borrow", "50000", "2026-01-02"),
            advance("2026-02-15"),
            json!({ "kind": "property", "name": "custody_units", "from": "2026-02-11", "value": "20" }),
            advance("2026-06-15"),
            post("margin_repay", "20000", "2026-06-15"),
            advance("2026-12-31"),
        ],
    );
    assert_eq!(got, seeded("brokerage-margin"));
}

#[test]
fn opened_treasury_sweep_matches_the_baseline() {
    let got = fresh(
        "20-treasury-sweep.seed.json",
        vec![
            advance("2026-01-05"),
            post("cash_out", "8000", "2026-01-05"),
            advance("2026-01-06"),
            advance("2026-06-01"),
            post("cash_in", "15000", "2026-06-01"),
            advance("2026-09-01"),
            post("cash_out", "12000", "2026-09-01"),
            advance("2026-12-31"),
        ],
    );
    assert_eq!(got, seeded("treasury-sweep"));
}

#[test]
fn a_facility_opened_with_the_negotiated_defaults_bills_its_interest_and_commitment_fee() {
    // The browser journey "a new revolving credit facility bills its negotiated interest and
    // commitment fee": the rate (3.65) and utilisation fee (0.365) are left at the form's defaults.
    let service = seeded_service();
    let form = OpeningRequest::Form(serde_json::from_value(json!({
        "mode": "live", "opened_on": "2027-01-01", "currency": "USD",
        "values": { "facility_limit": "1000000", "initial_draw": "400000" }
    })).unwrap());
    let preview = block_on(service.preview_opening("revolving-credit-facility-v1", form)).unwrap();
    let account = block_on(service.open_account("Opened facility", preview["id"].as_str().unwrap(), None)).unwrap();
    let id = account["id"].as_str().unwrap();
    let revision = block_on(service.get_account(id)).unwrap()["record"]["revision"].as_i64().unwrap();
    let preview = block_on(service.preview_action(id, revision, advance("2027-03-01"))).unwrap();
    block_on(service.apply_action(id, revision, preview["id"].as_str().unwrap())).unwrap();
    let positions = figures(&service, id)["positions"].clone();
    let amount = |name: &str| positions.as_array().unwrap().iter().find(|p| p["name"] == name).unwrap()["amount"].clone();
    assert_eq!(amount("billed_interest"), "2500.00");
    assert_eq!(amount("billed_commitment"), "672.00");
    assert_eq!(amount("drawn"), "400000");
}
