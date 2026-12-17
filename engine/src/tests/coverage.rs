//! Every seeded demo account fires every rule of its Account Type between 2026-01-01
//! and 2026-12-31. A posting names only its transaction type, so rules are attributed:
//! - a trigger: a system posting of the trigger's generated type whose parent has the
//!   trigger type. Forecast postings carry no parent, so there the type alone decides.
//! - a scheduled transaction: a system posting of its type with no parent. When several
//!   rules share the type, the posting's date must be due on the rule's schedule.
//! - the instalment: a system posting of its type that no scheduled rule claims.
//! - a rule of an internal type: the engine never stores such postings, so the report says
//!   "n/a: internal, never stored" and the test does not require a count.
//! `UPDATE_COVERAGE=1` rewrites `docs/seed-coverage.md` from the result.

use crate::accounts::schedule_due;
use crate::seed::BUNDLES;
use crate::service::Service;
use futures::executor::block_on;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use transaction_rules::Date;

const FROM: &str = "2026-01-01";
const TO: &str = "2026-12-31";
const FORECAST: &str = "n/a in a forecast";
const INTERNAL: &str = "n/a: internal, never stored";
const SIBLING: &str = "n/a: fired by the sibling seed";
const LIVE_SIBLING: &str = "n/a: fired by the live sibling";

/// Forecast twins of a live seed, as (twin, live sibling). A twin fires nothing a forecast
/// to year end does not reach; a rule it does not fire counts as covered when the live
/// sibling fires it.
const FORECAST_TWINS: &[(&str, &str)] = &[("fixed-mortgage-forecast", "fixed-mortgage")];

/// Rules one seed cannot fire because a branch excludes them: cap_def and waive_def run on
/// the one promo_check date, so a paid-off account never carries a balance and a carried
/// account never waives. The sibling seed of the same type covers the other branch.
const SIBLING_COVERED: &[(&str, &[&str])] = &[
    ("deferred-interest-financing", &["cap_def", "post_promo_cap", "cap_deferred"]),
    ("deferred-interest-financing-carried", &["waive_def", "waive_deferred"]),
];

struct Rule {
    kind: &'static str, // "transaction type" | "scheduled" | "trigger" | "instalment"
    name: String,
    generated: String,
    count: usize,
    /// Why the rule cannot be counted from stored postings, if so: a forecast cannot
    /// post a customer-only type, and the engine never stores postings of an internal type.
    exempt: Option<&'static str>,
}

struct Coverage {
    id: String,
    label: String,
    mode: String,
    rules: Vec<Rule>,
}

fn service() -> &'static Service {
    static SERVICE: OnceLock<Service> = OnceLock::new();
    SERVICE.get_or_init(|| {
        let service = Service::new(Arc::new(crate::tests::seeded_store()));
        block_on(service.ensure_seeded()).unwrap();
        service
    })
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// The 2026 postings of a seed account: stored ones for live, a forecast preview otherwise.
fn ledger(id: &str, mode: &str) -> Vec<Value> {
    let service = service();
    let rows = if mode == "live" {
        let page = block_on(service.postings(id, 0, u64::MAX)).unwrap();
        page["items"].as_array().unwrap().clone()
    } else {
        let account = block_on(service.get_account(id)).unwrap();
        let revision = account["record"]["revision"].as_i64().unwrap();
        let preview = block_on(service.preview_action(
            id,
            revision,
            json!({ "kind": "forecast", "to": TO }),
        ))
        .unwrap();
        preview["snapshot"]["projection"]["postings"]
            .as_array()
            .unwrap()
            .clone()
    };
    rows.into_iter()
        .filter(|row| {
            let date = text(&row["valueDate"]);
            date.as_str() >= FROM && date.as_str() <= TO && text(&row["amount"]) != "0"
        })
        .collect()
}

fn measure(configuration: &Value, id: &str, label: &str) -> Coverage {
    let service = service();
    let account = block_on(service.get_account(id)).unwrap();
    let mode = text(&account["record"]["snapshot"]["mode"]);
    let state = block_on(service.stored_state(id)).unwrap();
    let rows = ledger(id, &mode);
    let by_sequence: BTreeMap<String, &Value> = rows
        .iter()
        .map(|row| (text(&row["sequence"]), row))
        .collect();
    let system = |row: &&Value| {
        row["systemGenerated"] == true && row["adjustment"] != true
    };

    // Types some rule posts. Any other type only a customer posts, which a forecast cannot do.
    let mut generated_types: Vec<String> = Vec::new();
    for rule in configuration["scheduled_transactions"].as_array().into_iter().flatten() {
        generated_types.push(text(&rule["transaction_type"]));
    }
    for rule in configuration["triggered_transactions"].as_array().into_iter().flatten() {
        generated_types.push(text(&rule["generated"]));
    }
    if let Some(instalment) = configuration["instalment"].as_object() {
        generated_types.push(text(&instalment["transaction_type"]));
    }
    let internal = |name: &str| {
        configuration["transaction_types"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|kind| text(&kind["name"]) == name && kind["internal"] == true)
    };
    let mut rules = Vec::new();
    for kind in configuration["transaction_types"].as_array().unwrap() {
        let name = text(&kind["name"]);
        let count = rows.iter().filter(|row| text(&row["type"]) == name).count();
        let exempt = if internal(&name) {
            Some(INTERNAL)
        } else if mode != "live" && count == 0 && !generated_types.contains(&name) {
            Some(FORECAST)
        } else {
            None
        };
        rules.push(Rule { kind: "transaction type", name: name.clone(), generated: name, count, exempt });
    }

    let scheduled = configuration["scheduled_transactions"].as_array().cloned().unwrap_or_default();
    for rule in &scheduled {
        let generated = text(&rule["transaction_type"]);
        let schedule = text(&rule["schedule"]);
        let shared = scheduled
            .iter()
            .filter(|other| text(&other["transaction_type"]) == generated)
            .count()
            > 1;
        let count = rows
            .iter()
            .filter(system)
            .filter(|row| text(&row["type"]) == generated && row["parent"].is_null())
            .filter(|row| {
                !shared || {
                    let date: Date = text(&row["valueDate"]).parse().unwrap();
                    schedule_due(configuration, &state, &schedule, date).unwrap()
                }
            })
            .count();
        let exempt = internal(&generated).then_some(INTERNAL);
        rules.push(Rule { kind: "scheduled", name: text(&rule["name"]), generated, count, exempt });
    }

    for rule in configuration["triggered_transactions"].as_array().cloned().unwrap_or_default() {
        let generated = text(&rule["generated"]);
        let trigger = text(&rule["trigger"]);
        let count = rows
            .iter()
            .filter(system)
            .filter(|row| text(&row["type"]) == generated)
            .filter(|row| match row["parent"].as_str() {
                Some(parent) => by_sequence
                    .get(parent)
                    .is_some_and(|parent| text(&parent["type"]) == trigger),
                None => mode != "live",
            })
            .count();
        let exempt = internal(&generated).then_some(INTERNAL);
        rules.push(Rule { kind: "trigger", name: text(&rule["name"]), generated, count, exempt });
    }

    if let Some(instalment) = configuration["instalment"].as_object() {
        let generated = text(&instalment["transaction_type"]);
        let claimed = scheduled.iter().any(|rule| text(&rule["transaction_type"]) == generated);
        let count = if claimed {
            0
        } else {
            rows.iter()
                .filter(system)
                .filter(|row| text(&row["type"]) == generated && row["parent"].is_null())
                .count()
        };
        rules.push(Rule { kind: "instalment", name: text(&instalment["schedule"]), generated, count, exempt: None });
    }

    for (sibling, names) in SIBLING_COVERED {
        if *sibling == id {
            for rule in rules.iter_mut().filter(|rule| rule.count == 0 && names.contains(&rule.name.as_str())) {
                rule.exempt = Some(SIBLING);
            }
        }
    }

    if let Some((_, sibling)) = FORECAST_TWINS.iter().find(|(twin, _)| *twin == id) {
        let live = measure(configuration, sibling, sibling);
        for rule in rules.iter_mut().filter(|rule| rule.count == 0 && rule.exempt.is_none()) {
            let fired = live.rules.iter().any(|r| r.kind == rule.kind && r.name == rule.name && r.count > 0);
            if fired {
                rule.exempt = Some(LIVE_SIBLING);
            }
        }
    }

    Coverage { id: id.to_owned(), label: label.to_owned(), mode, rules }
}

fn all() -> Vec<Coverage> {
    let mut out = Vec::new();
    for bundle in BUNDLES {
        let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
        for seed in bundle.seeds().unwrap() {
            out.push(measure(&configuration, &seed.id, &seed.label));
        }
    }
    out
}

/// A rule exempted as "fired by the sibling seed" must fire on a seed of the same type
/// that is not exempt from it; otherwise the exemption would hide a rule nobody fires.
#[test]
fn sibling_exemptions_fire_on_a_sibling() {
    let coverages = all();
    for coverage in &coverages {
        for rule in coverage.rules.iter().filter(|rule| rule.exempt == Some(SIBLING)) {
            let fired = SIBLING_COVERED.iter().filter(|(id, _)| *id != coverage.id).any(|(id, _)| {
                coverages.iter().filter(|other| other.id == *id).any(|other| {
                    other.rules.iter().any(|r| r.kind == rule.kind && r.name == rule.name && r.count > 0)
                })
            });
            assert!(fired, "{} {} {} is fired by no sibling seed", coverage.id, rule.kind, rule.name);
        }
    }
}

/// Panics, naming every rule of `id` that fires no posting in 2026.
pub(super) fn covered(id: &str) {
    for bundle in BUNDLES {
        let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
        for seed in bundle.seeds().unwrap() {
            if seed.id == id {
                let coverage = measure(&configuration, id, &seed.label);
                let missing: Vec<String> = coverage
                    .rules
                    .iter()
                    .filter(|rule| rule.count == 0 && rule.exempt.is_none())
                    .map(|rule| format!("{} {} ({})", rule.kind, rule.name, rule.generated))
                    .collect();
                assert!(missing.is_empty(), "{id} fires no 2026 posting for: {}", missing.join(", "));
                return;
            }
        }
    }
    panic!("no seed account {id}");
}

fn report(coverages: &[Coverage]) -> String {
    let mut out = String::from(
        "# Seed rule coverage\n\nGenerated by `engine/src/tests/coverage.rs` \
         (`UPDATE_COVERAGE=1 cargo test coverage`). Postings dated 2026-01-01 to 2026-12-31 \
         per rule of each seeded account's Account Type. Forecast accounts are counted from a \
         forecast to 2026-12-31.\n",
    );
    for coverage in coverages {
        out += &format!("\n## {} (`{}`, {})\n\n| Rule | Name | Posts | 2026 postings |\n|---|---|---|---|\n", coverage.label, coverage.id, coverage.mode);
        for rule in &coverage.rules {
            let count = rule.exempt.map_or_else(|| rule.count.to_string(), str::to_owned);
            out += &format!("| {} | {} | {} | {} |\n", rule.kind, rule.name, rule.generated, count);
        }
    }
    out
}

#[test]
fn report_is_current() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../docs/seed-coverage.md");
    let fresh = report(&all());
    if std::env::var_os("UPDATE_COVERAGE").is_some() {
        std::fs::write(&path, fresh).unwrap();
        return;
    }
    let stored = std::fs::read_to_string(&path).unwrap_or_default();
    assert_eq!(stored, fresh, "docs/seed-coverage.md is stale; rerun with UPDATE_COVERAGE=1");
}

macro_rules! covered_tests {
    ($($test:ident => $id:literal),+ $(,)?) => {
        $(
            #[test]
            fn $test() {
                covered($id);
            }
        )+
    };
}

covered_tests! {
    certificate_of_deposit => "certificate-of-deposit",
    tiered_savings => "tiered-savings",
    tiered_savings_forecast => "tiered-savings-forecast",
    everyday_checking => "everyday-checking",
    goal_saver => "goal-saver",
    overdraft => "overdraft",
    credit_card => "credit-card",
    credit_card_twin => "credit-card-twin",
    tracker_mortgage => "tracker-mortgage",
    interest_only_mortgage => "interest-only-mortgage",
    balloon_mortgage => "balloon-mortgage",
    calendar_mortgage => "calendar-mortgage",
    fixed_mortgage => "fixed-mortgage",
    fixed_mortgage_forecast => "fixed-mortgage-forecast",
    personal_loan => "personal-loan",
    equipment_lease => "equipment-lease",
    deferred_interest_financing => "deferred-interest-financing",
    deferred_interest_financing_carried => "deferred-interest-financing-carried",
    student_loan => "student-loan",
    revolving_credit_facility => "revolving-credit-facility",
    invoice_factoring => "invoice-factoring",
    escrow => "escrow",
    treasury_bond => "treasury-bond",
    brokerage_margin => "brokerage-margin",
    treasury_sweep => "treasury-sweep",
}

/// The ledger shows a posting by its presentation label, so a bundled presentation labels every
/// transaction type the engine stores (the internal ones never post).
#[test]
fn every_bundled_presentation_labels_each_stored_transaction_type() {
    for bundle in BUNDLES {
        let configuration: Value = serde_json::from_str(bundle.configuration).unwrap();
        let presentation = bundle.presentation().unwrap();
        for kind in configuration["transaction_types"].as_array().unwrap() {
            if kind["internal"] == true {
                continue;
            }
            let name = text(&kind["name"]);
            let label = &presentation["transaction_types"][name.as_str()]["label"];
            assert!(label.as_str().is_some_and(|label| !label.is_empty()), "{} labels no {name}", text(&configuration["name"]));
        }
    }
}
