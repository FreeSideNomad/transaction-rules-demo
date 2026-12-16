use crate::tours::{self, Tour};
use rust_decimal::Decimal;
use serde_json::json;
use std::str::FromStr;

#[test]
fn every_bundled_tour_is_valid() {
    let all = tours::all();
    assert!(!all.is_empty());
    for tour in &all {
        assert_eq!(tours::problems(tour), Vec::<String>::new(), "{}", tour.id);
    }
}

#[test]
fn tours_are_listed_in_order_and_found_by_id() {
    let all = tours::all();
    let orders: Vec<u32> = all.iter().map(|tour| tour.order).collect();
    let mut sorted = orders.clone();
    sorted.sort();
    assert_eq!(orders, sorted);
    assert_eq!(
        tours::find("tiered-savings-backdate").unwrap().seed,
        "tiered-savings"
    );
    assert!(tours::find("nope").is_none());
}

fn broken(change: impl FnOnce(&mut serde_json::Value)) -> Vec<String> {
    let mut document =
        serde_json::to_value(tours::find("tiered-savings-backdate").unwrap()).unwrap();
    change(&mut document);
    let tour: Tour = serde_json::from_value(document).unwrap();
    tours::problems(&tour)
}

#[test]
fn a_tour_names_a_bundled_seed_and_known_screens() {
    assert_eq!(broken(|d| d["seed"] = json!("nope")), ["unknown seed nope"]);
    assert_eq!(
        broken(|d| d["steps"][0]["screen"] = json!("overview")),
        ["step intro: unknown screen overview"]
    );
}

#[test]
fn an_action_step_matches_its_control_and_names_declared_things() {
    assert_eq!(
        broken(|d| d["steps"][2]["control"] = json!("withdraw")),
        ["step post-backdated: control withdraw does not post deposit"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["control"] = json!("nope")),
        ["step post-backdated: unknown control nope"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["expect"]["positions"]["nope"] = json!("1")),
        ["step post-backdated: unknown position nope"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["expect"]["new_postings"]["nope"] = json!(1)),
        ["step post-backdated: unknown transaction type nope"]
    );
    assert_eq!(
        broken(|d| d["steps"][2]["action"] = json!(null)),
        ["step post-backdated: control, values and action go together"]
    );
}

#[test]
fn no_tour_has_unpinned_figures() {
    for tour in tours::all() {
        let text = serde_json::to_string(&tour).unwrap();
        assert!(
            !text.contains("\"PIN\""),
            "{} has figures to pin (Task 4)",
            tour.id
        );
    }
}

use crate::service::Service;
use futures::executor::block_on;
use http::StatusCode;
use std::sync::Arc;

fn service() -> Service {
    Service::new(Arc::new(crate::tests::seeded_store()))
}

#[test]
fn listing_tours_gives_a_summary_of_each() {
    let listed = service().list_tours();
    assert_eq!(listed[0]["id"], "tiered-savings-backdate");
    assert_eq!(listed[0]["steps"], 6);
    assert!(listed[0].get("seed").is_none());
}

#[test]
fn a_tour_account_matches_its_seed_and_counts_up_its_label() {
    let service = service();
    let first = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    let second = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    assert_eq!(first["label"], "Tour · Back-value a deposit · 1");
    assert_eq!(second["label"], "Tour · Back-value a deposit · 2");
    assert_ne!(first["id"], second["id"]);
    assert_eq!(first["revision"], 1);
    let seeded =
        block_on(service.get_account("tiered-savings")).unwrap()["record"]["snapshot"].clone();
    assert_eq!(first["snapshot"]["positions"], seeded["positions"]);
    assert_eq!(first["snapshot"]["businessDate"], seeded["businessDate"]);
}

#[test]
fn an_unknown_tour_is_not_found() {
    let error = block_on(service().open_tour_account("nope")).unwrap_err();
    assert_eq!(
        (error.status, error.code),
        (StatusCode::NOT_FOUND, "tour_not_found")
    );
    let error = service().get_tour("nope").unwrap_err();
    assert_eq!(error.code, "tour_not_found");
}

#[test]
fn deleting_a_tour_account_leaves_the_others() {
    let service = service();
    let before = block_on(service.list_accounts()).unwrap().len();
    let opened = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    let id = opened["id"].as_str().unwrap();
    let stale = block_on(service.delete_account(id, 2)).unwrap_err();
    assert_eq!(stale.status, StatusCode::PRECONDITION_FAILED);
    block_on(service.delete_account(id, 1)).unwrap();
    assert_eq!(block_on(service.list_accounts()).unwrap().len(), before);
    assert_eq!(
        block_on(service.get_account(id)).unwrap_err().status,
        StatusCode::NOT_FOUND
    );
}

type Added = std::collections::BTreeMap<String, u32>;

/// Runs a tour's action steps in order and returns, per action step, the
/// positions after it and the rows it added (by type, plus `adjustment`).
fn run(tour: &Tour) -> Vec<(String, serde_json::Value, Added)> {
    let service = service();
    let account = block_on(service.open_tour_account(&tour.id)).unwrap();
    let id = account["id"].as_str().unwrap().to_owned();
    let mut revision = account["revision"].as_i64().unwrap();
    let mut before = account["snapshot"]["postings"].as_array().unwrap().clone();
    let mut results = Vec::new();
    for step in tour.steps.iter().filter(|step| step.action.is_some()) {
        let preview = block_on(service.preview_action(&id, revision, step.action.clone().unwrap()))
            .unwrap_or_else(|error| panic!("{} {}: {error:?}", tour.id, step.id));
        let applied =
            block_on(service.apply_action(&id, revision, preview["id"].as_str().unwrap())).unwrap();
        revision = applied["revision"].as_i64().unwrap();
        let rows = applied["snapshot"]["postings"].as_array().unwrap();
        let seen = before.len();
        assert_eq!(
            &rows[..seen],
            &before[..],
            "{} {}: earlier postings changed",
            tour.id,
            step.id
        );
        let mut added = Added::new();
        for row in &rows[seen..] {
            *added
                .entry(row["type"].as_str().unwrap().to_owned())
                .or_insert(0) += 1;
            if row["adjustment"] == true {
                *added.entry("adjustment".to_owned()).or_insert(0) += 1;
            }
        }
        before = rows.clone();
        results.push((
            step.id.clone(),
            applied["snapshot"]["positions"].clone(),
            added,
        ));
    }
    results
}

fn amount(positions: &serde_json::Value, name: &str) -> Decimal {
    let found = positions
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == name)
        .unwrap();
    Decimal::from_str(found["amount"].as_str().unwrap())
        .unwrap()
        .normalize()
}

#[test]
fn every_tour_reaches_its_expected_figures() {
    for tour in tours::all() {
        let results = run(&tour);
        for (step, (id, positions, added)) in tour
            .steps
            .iter()
            .filter(|step| step.action.is_some())
            .zip(results)
        {
            let expect = step.expect.as_ref().expect("an action step has expect");
            for (name, value) in &expect.positions {
                assert_eq!(
                    amount(&positions, name),
                    Decimal::from_str(value).unwrap().normalize(),
                    "{} {id}: {name}",
                    tour.id
                );
            }
            for (name, count) in &expect.new_postings {
                assert_eq!(
                    added.get(name).copied().unwrap_or(0),
                    *count,
                    "{} {id}: {name} rows",
                    tour.id
                );
            }
        }
    }
}

#[test]
#[ignore = "prints the figures to pin; run with --ignored --nocapture"]
fn print_tour_figures() {
    for tour in tours::all() {
        for (id, positions, added) in run(&tour) {
            println!("{} {id}: {positions} {added:?}", tour.id);
        }
    }
}
