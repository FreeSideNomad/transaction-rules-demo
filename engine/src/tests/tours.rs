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
        tours::find("tiered-savings-backdate").unwrap().seed.as_deref(),
        Some("tiered-savings")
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
fn run(tour: &Tour) -> Vec<(String, serde_json::Value, serde_json::Value, Added)> {
    let service = service();
    let account = block_on(service.open_tour_account(&tour.id)).unwrap();
    let id = account["id"].as_str().unwrap().to_owned();
    let mut revision = account["revision"].as_i64().unwrap();
    let mut before = account["snapshot"]["postings"].as_array().unwrap().clone();
    let mut results = Vec::new();
    for step in tour.steps.iter().filter(|step| step.action.is_some()) {
        let preview = block_on(service.preview_action(&id, revision, step.action.clone().unwrap()))
            .unwrap_or_else(|error| panic!("{} {}: {error:?}", tour.id, step.id));
        if step.action.as_ref().unwrap()["kind"] == "forecast" {
            results.push((
                step.id.clone(),
                serde_json::Value::Null,
                serde_json::Value::Null,
                Added::new(),
            ));
            continue;
        }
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
            applied["snapshot"]["instalments"].clone(),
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
    for tour in tours::all().into_iter().filter(|t| t.kind == tours::Kind::Account) {
        let results = run(&tour);
        for (step, (id, positions, instalments, added)) in tour
            .steps
            .iter()
            .filter(|step| step.action.is_some())
            .zip(results)
        {
            let Some(expect) = step.expect.as_ref() else {
                assert_eq!(
                    step.action.as_ref().unwrap()["kind"],
                    "forecast",
                    "{} {id}: an action step has expect",
                    tour.id
                );
                continue;
            };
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
            for (date, value) in &expect.instalments {
                let row = instalments
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|row| row["date"] == date.as_str())
                    .unwrap_or_else(|| panic!("{} {id}: no instalment on {date}", tour.id));
                assert_eq!(
                    Decimal::from_str(row["amount"].as_str().unwrap())
                        .unwrap()
                        .normalize(),
                    Decimal::from_str(value).unwrap().normalize(),
                    "{} {id}: instalment {date}",
                    tour.id
                );
            }
        }
    }
}

#[test]
#[ignore = "prints the figures to pin; run with --ignored --nocapture"]
fn print_tour_figures() {
    for tour in tours::all().into_iter().filter(|t| t.kind == tours::Kind::Account) {
        for (id, positions, instalments, added) in run(&tour) {
            println!("{} {id}: {positions} {added:?}", tour.id);
            for row in instalments
                .as_array()
                .into_iter()
                .flatten()
                .filter(|row| row["posted"] == false)
                .take(8)
            {
                println!(
                    "  {} {} {} {}",
                    row["date"], row["amount"], row["fixed"], row["adjusted"]
                );
            }
        }
    }
}

#[test]
#[ignore = "prints a seed account's open instalments, for writing tour documents"]
fn print_open_instalments() {
    let service = crate::service::Service::new(std::sync::Arc::new(crate::tests::seeded_store()));
    block_on(service.ensure_seeded()).unwrap();
    let view = block_on(service.get_account("calendar-mortgage")).unwrap();
    let rows = view["record"]["snapshot"]["instalments"]
        .as_array()
        .unwrap();
    for row in rows.iter().filter(|row| row["posted"] == false).take(14) {
        println!(
            "{} {} fixed={} adjusted={}",
            row["date"], row["amount"], row["fixed"], row["adjusted"]
        );
    }
}

fn tiered_tour_with(edit: impl FnOnce(&mut serde_json::Value)) -> tours::Tour {
    let mut document =
        serde_json::to_value(tours::find("tiered-savings-backdate").unwrap()).unwrap();
    edit(&mut document);
    serde_json::from_value(document).unwrap()
}

#[test]
fn a_step_may_name_the_schedule_screen() {
    let tour = tiered_tour_with(|doc| doc["steps"][0]["screen"] = json!("schedule"));
    assert!(
        !tours::problems(&tour)
            .iter()
            .any(|p| p.contains("unknown screen")),
        "{:?}",
        tours::problems(&tour)
    );
}

#[test]
fn with_must_be_a_seed_on_the_same_revision_and_only_on_compare() {
    let unknown = tiered_tour_with(|doc| {
        doc["steps"][0]["screen"] = json!("compare");
        doc["steps"][0]["with"] = json!("nope");
    });
    assert!(tours::problems(&unknown)
        .iter()
        .any(|p| p.contains("unknown seed nope")));
    let other = tiered_tour_with(|doc| {
        doc["steps"][0]["screen"] = json!("compare");
        doc["steps"][0]["with"] = json!("credit-card");
    });
    assert!(tours::problems(&other)
        .iter()
        .any(|p| p.contains("another product revision")));
    let wrong_screen = tiered_tour_with(|doc| doc["steps"][0]["with"] = json!("tiered-savings"));
    assert!(tours::problems(&wrong_screen)
        .iter()
        .any(|p| p.contains("only on the compare screen")));
}

#[test]
fn values_must_be_strings_named_after_the_controls_inputs() {
    let tour = tiered_tour_with(|doc| {
        doc["steps"][2]["values"]["colour"] = json!("blue");
        doc["steps"][2]["values"]["amount"] = json!(1000);
    });
    let problems = tours::problems(&tour);
    assert!(
        problems.iter().any(|p| p.contains("no input colour")),
        "{problems:?}"
    );
    assert!(
        problems
            .iter()
            .any(|p| p.contains("amount is not a string")),
        "{problems:?}"
    );
}

#[test]
fn placeholders_must_name_values_and_step_ids_must_be_unique() {
    let tour = tiered_tour_with(|doc| {
        doc["steps"][2]["text"] = json!("Post {missing}.");
        doc["steps"][1]["id"] = doc["steps"][0]["id"].clone();
    });
    let problems = tours::problems(&tour);
    assert!(
        problems.iter().any(|p| p.contains("placeholder missing")),
        "{problems:?}"
    );
    assert!(
        problems.iter().any(|p| p.contains("duplicate step id")),
        "{problems:?}"
    );
}

#[test]
fn instalment_expectations_need_an_instalment_type() {
    let tour = tiered_tour_with(|doc| {
        doc["steps"][2]["expect"]["instalments"] = json!({ "2027-01-15": "1" })
    });
    assert!(tours::problems(&tour)
        .iter()
        .any(|p| p.contains("has no instalments")));
}

#[test]
fn the_twin_posts_the_late_fee_the_compare_step_describes() {
    let service = service();
    block_on(service.ensure_seeded()).unwrap();
    let twin = block_on(service.get_account("credit-card-twin")).unwrap();
    assert_eq!(twin["record"]["snapshot"]["businessDate"], "2026-12-31");
    let revision = twin["record"]["revision"].as_i64().unwrap();
    let before = twin["record"]["snapshot"]["postings"]
        .as_array()
        .unwrap()
        .len();
    let action = json!({ "kind": "advance", "to": "2027-01-18" });
    let preview = block_on(service.preview_action("credit-card-twin", revision, action)).unwrap();
    let applied = block_on(service.apply_action(
        "credit-card-twin",
        revision,
        preview["id"].as_str().unwrap(),
    ))
    .unwrap();
    let fees: Vec<&serde_json::Value> = applied["snapshot"]["postings"].as_array().unwrap()
        [before..]
        .iter()
        .filter(|row| row["type"] == "late_fee")
        .collect();
    assert_eq!(fees.len(), 1);
    assert_eq!(
        Decimal::from_str(fees[0]["amount"].as_str().unwrap())
            .unwrap()
            .normalize(),
        Decimal::from(35)
    );
}

#[test]
fn the_backdated_deposit_adjusts_the_november_interest_payment() {
    let service = service();
    let account = block_on(service.open_tour_account("tiered-savings-backdate")).unwrap();
    let id = account["id"].as_str().unwrap().to_owned();
    let before = account["snapshot"]["postings"].as_array().unwrap().clone();
    let decimal = |row: &serde_json::Value| {
        Decimal::from_str(row["amount"].as_str().unwrap())
            .unwrap()
            .normalize()
    };
    let paid_on_30_november = |rows: &[serde_json::Value]| -> Vec<Decimal> {
        rows.iter()
            .filter(|row| row["type"] == "capitalise" && row["valueDate"] == "2026-11-30")
            .map(decimal)
            .collect()
    };
    assert_eq!(
        paid_on_30_november(&before),
        [Decimal::from_str("20.85").unwrap()]
    );
    let action = json!({
        "kind": "post", "transaction_type": "deposit", "amount": "1000", "value_date": "2026-11-18"
    });
    let preview = block_on(service.preview_action(&id, 1, action)).unwrap();
    let applied = block_on(service.apply_action(&id, 1, preview["id"].as_str().unwrap())).unwrap();
    let added = &applied["snapshot"]["postings"].as_array().unwrap()[before.len()..];
    // One adjustment on 30 November: 22.15 is paid instead of 20.85.
    assert_eq!(
        paid_on_30_november(added),
        [Decimal::from_str("1.3").unwrap()]
    );
    let daily = |month: &str| -> Vec<Decimal> {
        added
            .iter()
            .filter(|row| {
                row["type"] == "daily_interest"
                    && row["valueDate"].as_str().unwrap().starts_with(month)
            })
            .map(decimal)
            .collect()
    };
    assert_eq!(
        daily("2026-11-"),
        vec![Decimal::from_str("0.1").unwrap(); 13]
    );
    assert_eq!(
        daily("2026-12-"),
        vec![Decimal::from_str("0.10013").unwrap(); 30]
    );
}
