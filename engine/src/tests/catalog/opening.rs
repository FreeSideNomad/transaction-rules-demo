//! A freshly opened catalog account reproduces the seeded demo account. The seeds open
//! through the recipe and run only servicing actions, so opening the same form and running
//! the same servicing actions must give the figures captured before the setup moved into the
//! recipes (`opening_baseline.json`).

use crate::service::{OpeningRequest, Service};
use futures::executor::block_on;
use serde_json::{Value, json};
use std::sync::Arc;

fn baseline() -> Value {
    serde_json::from_str(include_str!("opening_baseline.json")).unwrap()
}

fn seed(file: &str) -> Value {
    super::fixture(file)
}

fn expected(id: &str) -> Value {
    baseline()[id].clone()
}

fn figures(service: &Service, id: &str) -> Value {
    let account = block_on(service.get_account(id)).unwrap();
    let snapshot = &account["record"]["snapshot"];
    json!({ "positions": snapshot["positions"], "instalments": snapshot["instalments"] })
}

/// Opens `file`'s seed form as a new account and runs the servicing `actions` on it.
fn fresh(file: &str, actions: Vec<Value>) -> Value {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    let seed = seed(file);
    let revision = seed["product_revision"].as_str().unwrap();
    let form = serde_json::from_value(seed["form"].clone()).unwrap();
    let preview = block_on(service.preview_opening(revision, OpeningRequest::Form(form))).unwrap();
    let account =
        block_on(service.open_account("fresh", preview["id"].as_str().unwrap(), None)).unwrap();
    let id = account["id"].as_str().unwrap().to_owned();
    let mut revision_number = account["revision"].as_i64().unwrap();
    for action in actions {
        let preview = block_on(service.preview_action(&id, revision_number, action)).unwrap();
        block_on(service.apply_action(&id, revision_number, preview["id"].as_str().unwrap()))
            .unwrap();
        revision_number += 1;
    }
    figures(&service, &id)
}

fn forecast(to: &str) -> Value {
    json!({ "kind": "forecast", "to": to })
}

fn advance(to: &str) -> Value {
    json!({ "kind": "advance", "to": to })
}

fn post(kind: &str, amount: &str, value_date: &str) -> Value {
    json!({ "kind": "post", "transaction_type": kind, "amount": amount, "value_date": value_date })
}

#[test]
fn seeded_accounts_equal_the_baseline() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    for id in baseline().as_object().unwrap().keys() {
        assert_eq!(figures(&service, id), expected(id), "{id}");
    }
}

#[test]
fn opened_interest_only_mortgage_matches_the_baseline() {
    let got = fresh("07-interest-only-mortgage.seed.json", vec![forecast("2036-01-15")]);
    assert_eq!(got, expected("interest-only-mortgage"));
}

#[test]
fn opened_balloon_mortgage_matches_the_baseline() {
    let got = fresh("08-balloon-mortgage.seed.json", vec![forecast("2030-06-30")]);
    assert_eq!(got, expected("balloon-mortgage"));
}

#[test]
fn opened_equipment_lease_matches_the_baseline() {
    let got = fresh("10-equipment-lease.seed.json", vec![forecast("2029-01-02")]);
    assert_eq!(got, expected("equipment-lease"));
}

#[test]
fn opened_deferred_interest_financing_matches_the_baseline() {
    let got = fresh("11-deferred-interest-financing.seed.json", vec![forecast("2026-07-07")]);
    assert_eq!(got, expected("deferred-interest-financing"));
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
    assert_eq!(got, expected("revolving-credit-facility"));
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
    assert_eq!(got, expected("brokerage-margin"));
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
    assert_eq!(got, expected("treasury-sweep"));
}
