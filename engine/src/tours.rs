//! Guided tours: scripted steps over a fresh account opened from a bundled seed.

use crate::seed;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) const SCREENS: &[&str] = &["history", "terms", "compare", "schedule"];

/// The inputs each display-action kind offers, by the name its dialog gives them.
#[cfg_attr(not(test), allow(dead_code))]
const INPUTS: &[(&str, &[&str])] = &[
    ("post", &["amount", "value_date", "type"]),
    ("property", &["value", "from", "property"]),
    ("date", &["value", "from", "date"]),
    ("advance", &["to"]),
    ("forecast", &["to"]),
    ("solve", &["from"]),
    (
        "override",
        &[
            "override_type",
            "rule",
            "rule_change",
            "from",
            "to",
            "expression",
        ],
    ),
];

macro_rules! tour {
    ($file:literal) => {
        include_str!(concat!("../fixtures/tours/", $file))
    };
}

// One tour per line, so that branches adding tours merge cleanly.
#[rustfmt::skip]
const DOCUMENTS: &[&str] = &[
    tour!("tiered-savings-backdate.tour.json"),
    tour!("calendar-mortgage-future.tour.json"),
    tour!("credit-card-waiver.tour.json"),
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Expect {
    #[serde(default)]
    pub positions: BTreeMap<String, String>,
    #[serde(default)]
    pub new_postings: BTreeMap<String, u32>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub instalments: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Step {
    pub id: String,
    pub screen: String,
    pub anchor: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub with: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub control: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub values: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expect: Option<Expect>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Tour {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub order: u32,
    pub seed: String,
    pub steps: Vec<Step>,
}

/// Every bundled tour, by `order`. A document that does not parse is a build defect,
/// caught by `every_bundled_tour_is_valid`.
pub fn all() -> Vec<Tour> {
    let mut tours: Vec<Tour> = DOCUMENTS
        .iter()
        .map(|text| serde_json::from_str(text).expect("tour document"))
        .collect();
    tours.sort_by_key(|tour| tour.order);
    tours
}

pub fn find(id: &str) -> Option<Tour> {
    all().into_iter().find(|tour| tour.id == id)
}

/// What is wrong with a tour, as one line per problem.
#[cfg_attr(not(test), allow(dead_code))]
pub fn problems(tour: &Tour) -> Vec<String> {
    let Some((bundle, tour_seed)) = seed::find_seed(&tour.seed) else {
        return vec![format!("unknown seed {}", tour.seed)];
    };
    let configuration: Value = serde_json::from_str(bundle.configuration).expect("configuration");
    let presentation = bundle.presentation().expect("presentation");
    let names = |key: &str| -> Vec<String> {
        configuration[key]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|item| {
                item.as_str()
                    .or_else(|| item["name"].as_str())
                    .map(str::to_owned)
            })
            .collect()
    };
    let positions = names("positions");
    let types = names("transaction_types");
    let controls = presentation["actions"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let instalment_type = configuration
        .get("instalment")
        .is_some_and(|v| !v.is_null());
    let mut seen = std::collections::HashSet::new();
    let mut problems = Vec::new();
    for step in &tour.steps {
        let mut say = |problem: String| problems.push(format!("step {}: {problem}", step.id));
        if !SCREENS.contains(&step.screen.as_str()) {
            say(format!("unknown screen {}", step.screen));
        }
        if !seen.insert(step.id.as_str()) {
            say(format!("duplicate step id {}", step.id));
        }
        if let Some(other) = &step.with {
            if step.screen != "compare" {
                say("with is only on the compare screen".to_owned());
            }
            match seed::find_seed(other) {
                None => say(format!("unknown seed {other}")),
                Some((_, found)) if found.product_revision != tour_seed.product_revision => {
                    say(format!("with {other} is on another product revision"));
                }
                Some(_) => {}
            }
        }
        let values = step.values.clone().unwrap_or_default();
        for name in placeholders(&step.text) {
            if !values.contains_key(&name) {
                say(format!("placeholder {name} has no value"));
            }
        }
        if let Some(kind) = step
            .control
            .as_ref()
            .and_then(|control| controls.iter().find(|item| item["id"] == control.as_str()))
            .and_then(|item| item["kind"].as_str())
        {
            let inputs = INPUTS
                .iter()
                .find(|(k, _)| *k == kind)
                .map_or(&[][..], |(_, names)| *names);
            for (name, value) in &values {
                if !value.is_string() {
                    say(format!("value {name} is not a string"));
                }
                let fixed =
                    kind == "solve" && name.strip_prefix("fixed:").is_some_and(|d| d.len() == 10);
                if !fixed && !inputs.contains(&name.as_str()) {
                    say(format!(
                        "control {} has no input {name}",
                        step.control.as_deref().unwrap_or("")
                    ));
                }
            }
        }
        if step
            .expect
            .as_ref()
            .is_some_and(|e| !e.instalments.is_empty())
            && !instalment_type
        {
            say(format!(
                "{} has no instalments",
                bundle_name(&configuration)
            ));
        }
        match (&step.control, &step.values, &step.action) {
            (None, None, None) => {}
            (Some(control), Some(_), Some(action)) => {
                match controls.iter().find(|item| item["id"] == control.as_str()) {
                    None => say(format!("unknown control {control}")),
                    Some(item) => {
                        let fixed = item["transaction_type"].as_str();
                        let same = item["kind"] == action["kind"]
                            && fixed.is_none_or(|t| action["transaction_type"] == t);
                        if !same {
                            let what = action["transaction_type"].as_str().map_or_else(
                                || action["kind"].as_str().unwrap_or("").to_owned(),
                                |t| format!("{} {t}", action["kind"].as_str().unwrap_or("")),
                            );
                            say(format!("control {control} does not {what}"));
                        }
                    }
                }
            }
            _ => say("control, values and action go together".into()),
        }
        if let Some(expect) = &step.expect {
            for name in expect
                .positions
                .keys()
                .filter(|name| !positions.contains(name))
            {
                say(format!("unknown position {name}"));
            }
            for name in expect
                .new_postings
                .keys()
                .filter(|name| *name != "adjustment" && !types.contains(name))
            {
                say(format!("unknown transaction type {name}"));
            }
        }
    }
    problems
}

/// The `{name}` placeholders in a step's text.
#[cfg_attr(not(test), allow(dead_code))]
fn placeholders(text: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find('{') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else { break };
        let name = &after[..end];
        if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            names.push(name.to_owned());
        }
        rest = &after[end + 1..];
    }
    names
}

#[cfg_attr(not(test), allow(dead_code))]
fn bundle_name(configuration: &Value) -> String {
    configuration["name"]
        .as_str()
        .unwrap_or("the account type")
        .to_owned()
}
