use crate::presentation::recipe::OpeningForm;
use crate::service::{OpeningRequest, Publication, Service};
use crate::tours::{self, Kind, Tour};
use futures::executor::block_on;
use rust_decimal::Decimal;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::str::FromStr;
use std::sync::Arc;

type Added = BTreeMap<String, u32>;

fn studio_tours() -> Vec<Tour> {
    tours::all().into_iter().filter(|tour| tour.kind == Kind::Studio).collect()
}

fn studio_tour_with(edit: impl FnOnce(&mut Value)) -> Tour {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    // These checks edit the frozen first three steps (intro, identity, positions); the lane's later steps would
    // add problems of their own once an earlier piece is broken.
    document["steps"].as_array_mut().unwrap().truncate(3);
    edit(&mut document);
    serde_json::from_value(document).unwrap()
}

/// A truncated tour's problems, without the two that say it never publishes or opens.
fn early_problems(tour: &Tour) -> Vec<String> {
    tours::problems(tour).into_iter()
        .filter(|p| p != "a studio tour publishes its product" && p != "a studio tour opens an account").collect()
}

#[test]
fn every_studio_tour_is_valid() {
    let all = studio_tours();
    assert_eq!(all.len(), 2);
    for tour in &all {
        assert_eq!(tours::problems(tour), Vec::<String>::new(), "{}", tour.id);
    }
}

#[test]
fn a_studio_tour_needs_a_start_and_no_seed() {
    let tour = studio_tour_with(|d| {
        d.as_object_mut().unwrap().remove("start");
        d["seed"] = json!("tiered-savings");
    });
    let problems = tours::problems(&tour);
    assert!(problems.contains(&"a studio tour needs a start".to_owned()), "{problems:?}");
    assert!(problems.contains(&"a studio tour names no seed".to_owned()), "{problems:?}");
}

#[test]
fn a_piece_names_only_what_earlier_steps_add() {
    let tour = studio_tour_with(|d| {
        d["steps"][2]["build"] = json!([
            { "kind": "transaction_type", "name": "deposit", "label": "Deposit", "rules": [["Credit", "nope"]] }
        ]);
    });
    assert_eq!(early_problems(&tour), ["step positions: unknown position nope"]);
}

#[test]
fn a_name_is_added_once() {
    let tour = studio_tour_with(|d| {
        d["steps"][2]["build"][1]["name"] = json!("balance");
    });
    assert_eq!(early_problems(&tour), ["step positions: position balance is added twice"]);
}

#[test]
fn a_checkpoint_comes_after_a_piece() {
    let early = studio_tour_with(|d| d["steps"][0]["expect"] = json!({ "valid": true }));
    assert_eq!(early_problems(&early), ["step intro: a checkpoint before any piece"]);
}

#[test]
fn an_account_screen_needs_the_open_step() {
    let tour = studio_tour_with(|d| d["steps"][0]["screen"] = json!("history"));
    assert_eq!(early_problems(&tour), ["step intro: an account screen before the open step"]);
}

#[test]
fn a_step_value_matches_its_action() {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    let steps = document["steps"].as_array_mut().unwrap();
    let month_end = steps.iter_mut().find(|step| step["id"] == "month-end").unwrap();
    month_end["values"]["to"] = json!("2026-12-02");
    let open = steps.iter_mut().find(|step| step["id"] == "open").unwrap();
    open["values"]["value:initial_deposit"] = json!("1");
    open["values"]["nope"] = json!("x");
    let tour: Tour = serde_json::from_value(document).unwrap();
    let mut problems = tours::problems(&tour);
    problems.sort();
    assert_eq!(problems, [
        "step month-end: value to is 2026-12-02 but the action's is 2027-01-01",
        "step open: value nope is not an input of the action",
        "step open: value value:initial_deposit is 1 but the action's is 15000",
    ]);
}

#[test]
fn every_opening_value_has_a_browser_value() {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    let steps = document["steps"].as_array_mut().unwrap();
    let open = steps.iter_mut().find(|step| step["id"] == "open").unwrap();
    open["values"].as_object_mut().unwrap().remove("value:initial_deposit");
    open["values"].as_object_mut().unwrap().remove("opened_on");
    let tour: Tour = serde_json::from_value(document).unwrap();
    assert_eq!(tours::problems(&tour), [
        "step open: the form value initial_deposit has no browser value value:initial_deposit",
        "step open: the opening's opened_on has no browser value",
    ]);
}

#[test]
fn a_build_tour_publishes_and_opens_once_and_checks_only_its_draft() {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    let steps = document["steps"].as_array_mut().unwrap();
    let open = steps.iter().find(|step| step["id"] == "open").unwrap().clone();
    let month_end = steps.iter_mut().find(|step| step["id"] == "month-end").unwrap();
    month_end["expect"]["valid"] = json!(true);
    steps.push(open);
    let tour: Tour = serde_json::from_value(document.clone()).unwrap();
    let mut problems = tours::problems(&tour);
    problems.sort();
    assert!(problems.contains(&"step month-end: a checkpoint after publishing: there is no draft left to check".to_owned()), "{problems:?}");
    assert!(problems.contains(&"step open: the tour opens twice".to_owned()), "{problems:?}");

    let steps = document["steps"].as_array_mut().unwrap();
    steps.retain(|step| step["id"] != "publish" && step["id"] != "open" && step["id"] != "month-end" && step["id"] != "refused");
    let tour: Tour = serde_json::from_value(document).unwrap();
    assert_eq!(tours::problems(&tour), ["a studio tour publishes its product", "a studio tour opens an account"]);
}

#[test]
fn rate_tiers_and_schedule_adjustments_are_checked() {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    let steps = document["steps"].as_array_mut().unwrap();
    let rate = steps.iter_mut().find(|step| step["id"] == "rate").unwrap();
    rate["build"][0]["tiers"][0]["rate"] = json!("2.5%");
    let schedules = steps.iter_mut().find(|step| step["id"] == "schedules").unwrap();
    let schedule = schedules["build"].as_array_mut().unwrap().iter_mut().find(|piece| piece["kind"] == "schedule").unwrap();
    schedule["adjustment"] = json!("Sometimes");
    let tour: Tour = serde_json::from_value(document).unwrap();
    let mut problems = tours::problems(&tour);
    problems.sort();
    assert_eq!(problems.len(), 2, "{problems:?}");
    assert_eq!(problems[0], "step rate: rate interest tier 1: rate 2.5% is not a decimal");
    assert!(problems[1].starts_with("step schedules: adjustment Sometimes is not one of AnyDay"), "{problems:?}");
}

#[test]
fn an_unknown_piece_kind_does_not_parse() {
    let mut document = serde_json::to_value(tours::find("build-simple-savings").unwrap()).unwrap();
    document["steps"][2]["build"][0]["kind"] = json!("nope");
    assert!(serde_json::from_value::<Tour>(document).is_err());
}

#[test]
fn folding_builds_the_configuration_and_presentation_step_by_step() {
    let built = tours::fold(&studio_tour_with(|_| {}));
    assert_eq!(built.len(), 3);
    assert_eq!(built[0].configuration["name"], "simple_savings_tour_1");
    assert_eq!(built[0].presentation["account_type"]["label"], "Simple Savings (tour 1)");
    let last = &built[2];
    assert_eq!(last.configuration["positions"], json!(["balance", "accrued_interest"]));
    assert_eq!(last.configuration["replay_minimums"], json!({ "balance": "0" }));
    assert_eq!(last.presentation["positions"]["balance"], json!({ "label": "Balance", "unit": "currency" }));
    assert_eq!(
        last.presentation["account_type"]["description"],
        "A simple savings account that pays tiered interest at each month end."
    );
}

#[test]
fn folding_turns_percent_rates_into_fractions() {
    let tour = studio_tour_with(|d| {
        d["steps"][2]["build"] = json!([
            { "kind": "rate", "name": "interest", "effective": "2026-01-01",
              "tiers": [ { "from": "0", "to": "10000", "rate": "2.50" } ] }
        ]);
    });
    let built = tours::fold(&tour);
    assert_eq!(
        built[2].configuration["rates"],
        json!([{ "name": "interest", "tiers": { "2026-01-01": [ { "from": "0", "to": "10000", "rate": "0.025" } ] } }])
    );
}

#[test]
fn an_account_tour_cannot_open_a_studio_tour_account() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    let error = block_on(service.open_tour_account("build-simple-savings")).unwrap_err();
    assert_eq!((error.status.as_u16(), error.code), (409, "tour_kind"));
}

#[test]
fn listing_tours_names_each_kind() {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    let listed = service.list_tours();
    let kind = |id: &str| listed.iter().find(|t| t["id"] == id).unwrap()["kind"].clone();
    assert_eq!(kind("tiered-savings-backdate"), "account");
    assert_eq!(kind("build-term-loan"), "studio");
}

/// What happened at one action step of a studio tour.
#[derive(Debug)]
struct Outcome {
    step: String,
    positions: Value,
    instalments: Value,
    added: Added,
    refused: Option<String>,
}

fn count(rows: &[Value]) -> Added {
    let mut added = Added::new();
    for row in rows {
        *added.entry(row["type"].as_str().unwrap().to_owned()).or_insert(0) += 1;
        if row["adjustment"] == true {
            *added.entry("adjustment".to_owned()).or_insert(0) += 1;
        }
    }
    added
}

fn latest_calendar(service: &Service, lineage: &str) -> (String, Value) {
    let list = block_on(service.list_calendars(Some(lineage))).unwrap();
    let latest = list
        .iter()
        .max_by_key(|c| c["number"].as_i64().unwrap())
        .unwrap_or_else(|| panic!("no calendar {lineage}"));
    (latest["revision"].as_str().unwrap().to_owned(), latest["calendar"].clone())
}

/// Folds the tour, checks each checkpoint with describe, publishes, opens the account and runs every
/// later action step. Returns one outcome per open or account action step.
fn replay(tour: &Tour) -> Vec<Outcome> {
    let service = Service::new(Arc::new(crate::tests::seeded_store()));
    let built = tours::fold(tour);
    let mut revision: Option<String> = None;
    let mut account: Option<(String, i64, Vec<Value>)> = None;
    let mut outcomes = Vec::new();
    for (step, now) in tour.steps.iter().zip(&built) {
        let bound: Vec<(String, Value)> = now.calendars.iter().map(|l| latest_calendar(&service, l)).collect();
        if step.expect.as_ref().is_some_and(|e| e.valid) {
            let mut configuration = now.configuration.clone();
            configuration["calendars"] = Value::Array(bound.iter().map(|(_, body)| body.clone()).collect());
            if let Err(error) = block_on(service.validate_type(configuration, Some(now.presentation.clone()))) {
                panic!("{} {}: not valid: {} {:?}", tour.id, step.id, error.detail, error.diagnostics);
            }
        }
        let Some(action) = step.action.clone() else { continue };
        match action["kind"].as_str().unwrap() {
            "publish" => {
                let publication = Publication {
                    configuration: now.configuration.clone(),
                    presentation: Some(now.presentation.clone()),
                    base_revision: None,
                    note: action["note"].as_str().map(str::to_owned),
                    calendars: Some(bound.iter().map(|(id, _)| id.clone()).collect()),
                };
                let published = block_on(service.publish_type(publication))
                    .unwrap_or_else(|e| panic!("{} {}: publish: {} {:?}", tour.id, step.id, e.detail, e.diagnostics));
                revision = Some(published["product_revision"].as_str().unwrap().to_owned());
            }
            "open" => {
                let form: OpeningForm = serde_json::from_value(action["form"].clone()).unwrap();
                let product = revision.as_deref().expect("publish comes before open");
                let preview = block_on(service.preview_opening(product, OpeningRequest::Form(form)))
                    .unwrap_or_else(|e| panic!("{} {}: open: {} {:?}", tour.id, step.id, e.detail, e.diagnostics));
                let label = action["label"].as_str().unwrap();
                let opened = block_on(service.open_account(label, preview["id"].as_str().unwrap(), None)).unwrap();
                let rows = opened["snapshot"]["postings"].as_array().cloned().unwrap_or_default();
                outcomes.push(Outcome {
                    step: step.id.clone(),
                    positions: opened["snapshot"]["positions"].clone(),
                    instalments: opened["snapshot"]["instalments"].clone(),
                    added: count(&rows),
                    refused: None,
                });
                account = Some((opened["id"].as_str().unwrap().to_owned(), opened["revision"].as_i64().unwrap(), rows));
            }
            _ => {
                let (id, at, before) = account.as_mut().expect("an account step comes after open");
                let attempt = block_on(service.preview_action(id, *at, action.clone()))
                    .and_then(|preview| block_on(service.apply_action(id, *at, preview["id"].as_str().unwrap())));
                match attempt {
                    Err(error) => {
                        let still = block_on(service.get_account(id)).unwrap();
                        assert_eq!(still["record"]["revision"].as_i64().unwrap(), *at, "{} {}: a refused step changed the account", tour.id, step.id);
                        outcomes.push(Outcome {
                            step: step.id.clone(), positions: Value::Null, instalments: Value::Null,
                            added: Added::new(), refused: Some(error.detail),
                        });
                    }
                    Ok(applied) => {
                        let rows = applied["snapshot"]["postings"].as_array().cloned().unwrap_or_default();
                        assert_eq!(&rows[..before.len()], &before[..], "{} {}: earlier postings changed", tour.id, step.id);
                        outcomes.push(Outcome {
                            step: step.id.clone(),
                            positions: applied["snapshot"]["positions"].clone(),
                            instalments: applied["snapshot"]["instalments"].clone(),
                            added: count(&rows[before.len()..]),
                            refused: None,
                        });
                        *at = applied["revision"].as_i64().unwrap();
                        *before = rows;
                    }
                }
            }
        }
    }
    outcomes
}

fn decimal(text: &str) -> Decimal {
    Decimal::from_str(text).unwrap().normalize()
}

#[test]
fn every_studio_tour_reaches_its_expected_figures() {
    for tour in studio_tours() {
        for outcome in replay(&tour) {
            let step = tour.steps.iter().find(|s| s.id == outcome.step).unwrap();
            let expect = step.expect.clone().unwrap_or_default();
            if let Some(name) = &expect.refused {
                let reason = tours::constraint_reason(&tour, name).unwrap();
                assert!(
                    outcome.refused.as_deref().is_some_and(|message| message.contains(&reason)),
                    "{} {}: expected a refusal with {reason:?}, got {:?}", tour.id, step.id, outcome.refused
                );
                continue;
            }
            assert!(outcome.refused.is_none(), "{} {}: refused: {:?}", tour.id, step.id, outcome.refused);
            for (name, value) in &expect.positions {
                let found = outcome.positions.as_array().unwrap().iter().find(|p| p["name"] == name.as_str())
                    .unwrap_or_else(|| panic!("{} {}: no position {name}", tour.id, step.id));
                assert_eq!(decimal(found["amount"].as_str().unwrap()), decimal(value), "{} {}: {name}", tour.id, step.id);
            }
            for (name, count) in &expect.new_postings {
                assert_eq!(outcome.added.get(name).copied().unwrap_or(0), *count, "{} {}: {name} rows", tour.id, step.id);
            }
            for (date, value) in &expect.instalments {
                let row = outcome.instalments.as_array().into_iter().flatten().find(|r| r["date"] == date.as_str())
                    .unwrap_or_else(|| panic!("{} {}: no instalment on {date}", tour.id, step.id));
                assert_eq!(decimal(row["amount"].as_str().unwrap()), decimal(value), "{} {}: instalment {date}", tour.id, step.id);
            }
        }
    }
}

#[test]
#[ignore = "prints the figures to pin; run with --ignored --nocapture"]
fn print_studio_tour_figures() {
    for tour in studio_tours() {
        for outcome in replay(&tour) {
            println!("{} {}: refused={:?} {} {:?}", tour.id, outcome.step, outcome.refused, outcome.positions, outcome.added);
            for row in outcome.instalments.as_array().into_iter().flatten().take(14) {
                println!("  {} {}", row["date"], row["amount"]);
            }
        }
    }
}
