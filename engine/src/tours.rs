//! Guided tours: scripted steps over a fresh account opened from a bundled seed.

use crate::seed;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) const SCREENS: &[&str] = &["history", "terms", "compare"];

macro_rules! tour {
    ($file:literal) => {
        include_str!(concat!("../fixtures/tours/", $file))
    };
}

// One tour per line, so that branches adding tours merge cleanly.
#[rustfmt::skip]
const DOCUMENTS: &[&str] = &[
    tour!("tiered-savings-backdate.tour.json"),
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Expect {
    #[serde(default)]
    pub positions: BTreeMap<String, String>,
    #[serde(default)]
    pub new_postings: BTreeMap<String, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Step {
    pub id: String,
    pub screen: String,
    pub anchor: String,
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
    let Some((bundle, _)) = seed::find_seed(&tour.seed) else {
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
    let mut problems = Vec::new();
    for step in &tour.steps {
        let mut say = |problem: String| problems.push(format!("step {}: {problem}", step.id));
        if !SCREENS.contains(&step.screen.as_str()) {
            say(format!("unknown screen {}", step.screen));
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
