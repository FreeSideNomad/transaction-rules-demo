//! Guided tours: scripted steps over a fresh account opened from a bundled seed.

use crate::seed;
use serde::{Deserialize, Serialize};
use rust_decimal::Decimal;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::str::FromStr;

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

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) const STUDIO_SCREENS: &[&str] = &[
    "studio:overview", "studio:rates", "studio:schedules", "studio:rules",
    "studio:instalment", "studio:opening", "studio:screen", "studio:publish", "studio:revision",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    #[default]
    Account,
    Studio,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Start {
    pub name_prefix: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Tier {
    pub from: String,
    pub to: String,
    /// Percent a year, as the rate editor shows it.
    pub rate: String,
}

/// One thing a studio step adds to the draft. Field names follow the configuration and
/// presentation documents.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Piece {
    Identity { description: String },
    /// A position is always an amount in the account's currency: it has no unit.
    Position {
        name: String, label: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] replay_minimum: Option<String>,
    },
    Property { name: String, label: String, unit: String },
    Date { name: String, label: String },
    Rate { name: String, effective: String, tiers: Vec<Tier> },
    Calendar { name: String },
    Schedule {
        name: String, frequency: String, interval: String, start: String, end_type: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] end: Option<String>,
        adjustment: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] calendar: Option<String>,
    },
    TransactionType {
        name: String, label: String, rules: Vec<(String, String)>,
        #[serde(default, skip_serializing_if = "Option::is_none")] accrual: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")] maximum_precision: Option<bool>,
    },
    Rule { name: String, schedule: String, timing: String, transaction_type: String, amount: String },
    Trigger { name: String, trigger: String, generated: String, amount: String },
    Constraint { name: String, expression: String, reason: String },
    Instalment { schedule: String, transaction_type: String, solve_for_zero: String, solve_for_date: String, timing: String },
    Field {
        id: String, label: String,
        #[serde(rename = "type")] field_type: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] unit: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")] required: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")] min: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")] default: Option<String>,
    },
    /// `target` is `property:<name>` or `date:<name>`; `value` is a presentation source.
    Source { target: String, value: Value },
    OpeningTransaction { transaction_type: String, amount: Value },
    OpeningStep { step: Value },
    Overview {
        featured_positions: Vec<String>, summary_position: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] summary_instalment_label: Option<String>,
    },
    Action {
        id: String, action: String, label: String,
        #[serde(default, skip_serializing_if = "Option::is_none")] transaction_type: Option<String>,
    },
    ScheduleView {
        #[serde(default, skip_serializing_if = "Option::is_none")] columns: Option<Vec<String>>,
        fixable: bool,
    },
}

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
    tour!("build-simple-savings.tour.json"),
    tour!("build-term-loan.tour.json"),
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct Expect {
    #[serde(default)]
    pub positions: BTreeMap<String, String>,
    #[serde(default)]
    pub new_postings: BTreeMap<String, u32>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub instalments: BTreeMap<String, String>,
    /// A studio checkpoint: the draft describes without problems.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub valid: bool,
    /// The engine refuses the step's post with this constraint.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refused: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Step {
    pub id: String,
    pub screen: String,
    pub anchor: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub build: Vec<Piece>,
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
    #[serde(default)]
    pub kind: Kind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<Start>,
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

fn account_problems(tour: &Tour) -> Vec<String> {
    let Some(seed_id) = tour.seed.as_deref() else {
        return vec!["an account tour needs a seed".to_owned()];
    };
    let Some((bundle, tour_seed)) = seed::find_seed(seed_id) else {
        return vec![format!("unknown seed {seed_id}")];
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
        if !step.build.is_empty() || step.title.is_some() || step.why.is_some() {
            say("build, title and why are for studio tours".to_owned());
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

/// What is wrong with a tour, as one line per problem.
#[cfg_attr(not(test), allow(dead_code))]
pub fn problems(tour: &Tour) -> Vec<String> {
    match tour.kind {
        Kind::Account => account_problems(tour),
        Kind::Studio => studio_problems(tour),
    }
}

/// The names a studio tour has added so far, by what they name.
#[derive(Default)]
struct Declared {
    names: BTreeMap<&'static str, Vec<String>>,
    instalment: bool,
    pieces: usize,
}

impl Declared {
    fn has(&self, what: &'static str, name: &str) -> bool {
        self.names.get(what).is_some_and(|list| list.iter().any(|n| n == name))
    }
    fn add(&mut self, what: &'static str, name: &str) -> Option<String> {
        if self.has(what, name) {
            return Some(format!("{what} {name} is added twice"));
        }
        self.names.entry(what).or_default().push(name.to_owned());
        None
    }
}

const TIMINGS: &[&str] = &["StartOfDay", "EndOfDay"];
const FREQUENCIES: &[&str] = &["Daily", "Monthly", "MonthEnd"];
const END_TYPES: &[&str] = &["NoEnd", "EndDate", "EndRepeats"];
const OPERATIONS: &[&str] = &["Credit", "Debit", "Set"];
/// business-calendar's `BusinessDayCalculation`, by the names its configuration takes.
const ADJUSTMENTS: &[&str] = &[
    "AnyDay", "PreviousBusinessDay", "NextBusinessDay", "ClosestBusinessDayOrNext", "NextBusinessDayThisMonthOrPrevious",
];

/// The field ids a presentation source reads, at any depth.
fn source_fields(value: &Value) -> Vec<String> {
    let mut found = Vec::new();
    if value["source"] == "field" {
        if let Some(field) = value["field"].as_str() {
            found.push(field.to_owned());
        }
    }
    if let Some(object) = value.as_object() {
        for nested in object.values().filter(|v| v.is_object()) {
            found.extend(source_fields(nested));
        }
    }
    found
}

fn piece_problems(piece: &Piece, d: &mut Declared) -> Vec<String> {
    let mut out = Vec::new();
    let need = |d: &Declared, what: &'static str, name: &str, out: &mut Vec<String>| {
        if !d.has(what, name) {
            out.push(format!("unknown {what} {name}"));
        }
    };
    let one_of = |what: &str, value: &str, allowed: &[&str], out: &mut Vec<String>| {
        if !allowed.contains(&value) {
            out.push(format!("{what} {value} is not one of {}", allowed.join(", ")));
        }
    };
    match piece {
        Piece::Identity { .. } => {}
        Piece::Position { name, .. } => out.extend(d.add("position", name)),
        Piece::Property { name, .. } => out.extend(d.add("property", name)),
        Piece::Date { name, .. } => out.extend(d.add("date", name)),
        Piece::Rate { name, tiers, .. } => {
            out.extend(d.add("rate", name));
            if tiers.is_empty() {
                out.push(format!("rate {name} has no tiers"));
            }
            // Folding divides each rate by 100, and the Studio's cells take only numbers.
            for (index, tier) in tiers.iter().enumerate() {
                for (field, value) in [("from", &tier.from), ("to", &tier.to), ("rate", &tier.rate)] {
                    if Decimal::from_str(value).is_err() {
                        out.push(format!("rate {name} tier {}: {field} {value} is not a decimal", index + 1));
                    }
                }
            }
        }
        Piece::Calendar { name } => out.extend(d.add("calendar", name)),
        Piece::Schedule { name, frequency, end_type, end, calendar, adjustment, .. } => {
            one_of("frequency", frequency, FREQUENCIES, &mut out);
            one_of("adjustment", adjustment, ADJUSTMENTS, &mut out);
            one_of("end type", end_type, END_TYPES, &mut out);
            if (end_type == "NoEnd") != end.is_none() {
                out.push(format!("schedule {name}: end goes with an EndDate or EndRepeats end type"));
            }
            if let Some(calendar) = calendar {
                need(d, "calendar", calendar, &mut out);
            }
            out.extend(d.add("schedule", name));
        }
        Piece::TransactionType { name, rules, .. } => {
            for (operation, position) in rules {
                one_of("operation", operation, OPERATIONS, &mut out);
                need(d, "position", position, &mut out);
            }
            out.extend(d.add("transaction type", name));
        }
        Piece::Rule { name, schedule, timing, transaction_type, .. } => {
            need(d, "schedule", schedule, &mut out);
            need(d, "transaction type", transaction_type, &mut out);
            one_of("timing", timing, TIMINGS, &mut out);
            out.extend(d.add("rule", name));
        }
        Piece::Trigger { name, trigger, generated, .. } => {
            need(d, "transaction type", trigger, &mut out);
            need(d, "transaction type", generated, &mut out);
            out.extend(d.add("rule", name));
        }
        Piece::Constraint { name, .. } => out.extend(d.add("constraint", name)),
        Piece::Instalment { schedule, transaction_type, solve_for_zero, solve_for_date, timing } => {
            need(d, "schedule", schedule, &mut out);
            need(d, "transaction type", transaction_type, &mut out);
            need(d, "position", solve_for_zero, &mut out);
            need(d, "date", solve_for_date, &mut out);
            one_of("timing", timing, TIMINGS, &mut out);
            if d.instalment {
                out.push("the instalment is added twice".to_owned());
            }
            d.instalment = true;
        }
        Piece::Field { id, .. } => out.extend(d.add("field", id)),
        Piece::Source { target, value } => {
            match target.split_once(':') {
                Some(("property", name)) => need(d, "property", name, &mut out),
                Some(("date", name)) => need(d, "date", name, &mut out),
                _ => out.push(format!("source target {target} is not property:<name> or date:<name>")),
            }
            for field in source_fields(value) {
                need(d, "field", &field, &mut out);
            }
        }
        Piece::OpeningTransaction { transaction_type, amount } => {
            need(d, "transaction type", transaction_type, &mut out);
            for field in source_fields(amount) {
                need(d, "field", &field, &mut out);
            }
        }
        Piece::OpeningStep { step } => {
            // The Studio's "Add step" makes a step of a kind with its defaults, and a tour plays only that.
            let defaults = [
                json!({ "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true }),
                json!({ "kind": "advance", "to": { "source": "opened_on" } }),
            ];
            if !defaults.contains(step) {
                out.push("an opening step is a solve or advance step as the Studio adds it".to_owned());
            }
        }
        Piece::Overview { featured_positions, summary_position, summary_instalment_label } => {
            for position in featured_positions.iter().chain(std::iter::once(summary_position)) {
                need(d, "position", position, &mut out);
            }
            if summary_instalment_label.is_some() && !d.instalment {
                out.push("a summary instalment needs the instalment".to_owned());
            }
        }
        Piece::Action { id, action, transaction_type, .. } => {
            if !INPUTS.iter().any(|(kind, _)| kind == action) {
                out.push(format!("action {id}: unknown action kind {action}"));
            }
            if let Some(name) = transaction_type {
                need(d, "transaction type", name, &mut out);
            }
            out.extend(d.add("action", id));
        }
        Piece::ScheduleView { .. } => {
            if !d.instalment {
                out.push("a schedule view needs the instalment".to_owned());
            }
        }
    }
    d.pieces += 1;
    out
}

fn studio_problems(tour: &Tour) -> Vec<String> {
    let mut problems = Vec::new();
    if tour.start.is_none() {
        problems.push("a studio tour needs a start".to_owned());
    }
    if tour.seed.is_some() {
        problems.push("a studio tour names no seed".to_owned());
    }
    let mut declared = Declared::default();
    let mut actions: BTreeMap<String, (String, Option<String>)> = BTreeMap::new();
    let (mut published, mut opened) = (false, false);
    let mut seen = std::collections::HashSet::new();
    for step in &tour.steps {
        let mut say = |problem: String| problems.push(format!("step {}: {problem}", step.id));
        if !seen.insert(step.id.as_str()) {
            say(format!("duplicate step id {}", step.id));
        }
        let studio_screen = STUDIO_SCREENS.contains(&step.screen.as_str());
        let account_screen = SCREENS.contains(&step.screen.as_str());
        if !studio_screen && !account_screen {
            say(format!("unknown screen {}", step.screen));
        } else if account_screen && !opened {
            say("an account screen before the open step".to_owned());
        } else if studio_screen && opened {
            say("a studio screen after the open step".to_owned());
        }
        if step.with.is_some() {
            say("with is for account tours".to_owned());
        }
        for piece in &step.build {
            for problem in piece_problems(piece, &mut declared) {
                say(problem);
            }
            if let Piece::Action { id, action, transaction_type, .. } = piece {
                actions.insert(id.clone(), (action.clone(), transaction_type.clone()));
            }
        }
        if !step.build.is_empty() && (published || matches!(step.screen.as_str(), "studio:publish" | "studio:revision")) {
            say("pieces belong on a draft section before publishing".to_owned());
        }
        let values = step.values.clone().unwrap_or_default();
        for name in placeholders(&step.text) {
            if !values.contains_key(&name) {
                say(format!("placeholder {name} has no value"));
            }
        }
        // The browser plays the values, the native replay plays the action: they must say the same thing.
        if let Some(action) = &step.action {
            for (name, value) in &values {
                let input = match name.as_str() {
                    "label" => &action["label"],
                    "opened_on" | "mode" => &action["form"][name.as_str()],
                    _ => match name.strip_prefix("value:") {
                        Some(field) => &action["form"]["values"][field],
                        None => &action[name.as_str()],
                    },
                };
                match input.as_str() {
                    None => say(format!("value {name} is not an input of the action")),
                    Some(text) if Some(text) != value.as_str() => {
                        let shown = value.as_str().map_or_else(|| value.to_string(), str::to_owned);
                        say(format!("value {name} is {shown} but the action's is {text}"));
                    }
                    Some(_) => {}
                }
            }
        }
        let expect = step.expect.clone().unwrap_or_default();
        if expect.valid && declared.pieces == 0 {
            say("a checkpoint before any piece".to_owned());
        }
        if expect.valid && published {
            say("a checkpoint after publishing: there is no draft left to check".to_owned());
        }
        let kind = step.action.as_ref().and_then(|a| a["kind"].as_str()).unwrap_or("");
        match kind {
            "" => {
                if step.control.is_some() || step.values.is_some() {
                    say("control and values need an action".to_owned());
                }
            }
            "publish" => {
                if step.screen != "studio:publish" {
                    say("publish is on the studio:publish screen".to_owned());
                }
                if published {
                    say("the tour publishes twice".to_owned());
                }
                published = true;
            }
            "open" => {
                if step.screen != "studio:revision" {
                    say("open is on the studio:revision screen".to_owned());
                }
                if !published {
                    say("open before publish".to_owned());
                }
                let action = step.action.as_ref().unwrap();
                if !action["label"].is_string() || !action["form"]["opened_on"].is_string() {
                    say("open needs a label and a form with opened_on".to_owned());
                }
                // The native replay opens with the action's form; the browser fills only the step's values.
                // A field the browser would leave blank opens a different account, or none.
                for field in action["form"]["values"].as_object().map(|values| values.keys()).into_iter().flatten() {
                    if !values.contains_key(&format!("value:{field}")) {
                        say(format!("the form value {field} has no browser value value:{field}"));
                    }
                }
                let mut asked = vec!["label", "opened_on"];
                if action["form"]["mode"].is_string() {
                    asked.push("mode");
                }
                for name in asked.into_iter().filter(|name| !values.contains_key(*name)) {
                    say(format!("the opening's {name} has no browser value"));
                }
                if opened {
                    say("the tour opens twice".to_owned());
                }
                opened = true;
            }
            other => {
                if !opened {
                    say(format!("{other} before the open step"));
                }
                match step.control.as_ref().and_then(|c| actions.get(c).map(|found| (c, found))) {
                    None => say(format!("unknown control {}", step.control.as_deref().unwrap_or(""))),
                    Some((control, (action_kind, fixed))) => {
                        let action = step.action.as_ref().unwrap();
                        let same = action_kind == other
                            && fixed.as_deref().is_none_or(|t| action["transaction_type"] == t);
                        if !same {
                            say(format!("control {control} does not {other}"));
                        }
                    }
                }
            }
        }
        if let Some(name) = &expect.refused {
            if kind != "post" {
                say("refused is only for a post".to_owned());
            }
            if !declared.has("constraint", name) {
                say(format!("unknown constraint {name}"));
            }
        }
        for name in expect.positions.keys().filter(|n| !declared.has("position", n)) {
            say(format!("unknown position {name}"));
        }
        for name in expect.new_postings.keys().filter(|n| *n != "adjustment" && !declared.has("transaction type", n)) {
            say(format!("unknown transaction type {name}"));
        }
        if !expect.instalments.is_empty() && !declared.instalment {
            say("instalment expectations need the instalment".to_owned());
        }
    }
    // A build tour publishes its product once and opens one account on it.
    if !published {
        problems.push("a studio tour publishes its product".to_owned());
    }
    if !opened {
        problems.push("a studio tour opens an account".to_owned());
    }
    problems
}

/// The reason of a constraint a studio tour adds, which the engine's refusal message carries.
#[cfg_attr(not(test), allow(dead_code))]
pub fn constraint_reason(tour: &Tour, name: &str) -> Option<String> {
    tour.steps.iter().flat_map(|step| &step.build).find_map(|piece| match piece {
        Piece::Constraint { name: n, reason, .. } if n == name => Some(reason.clone()),
        _ => None,
    })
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

/// The configuration, presentation and bound calendar names a studio tour has built after one step.
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, PartialEq)]
pub struct Built {
    pub step: String,
    pub configuration: Value,
    pub presentation: Value,
    pub calendars: Vec<String>,
}

/// Applies each step's pieces, in order, to the empty draft a run starts with (run number 1).
#[cfg_attr(not(test), allow(dead_code))]
pub fn fold(tour: &Tour) -> Vec<Built> {
    let start = tour.start.as_ref().expect("a studio tour has a start");
    let mut configuration = json!({
        "name": format!("{}_1", start.name_prefix),
        "positions": [], "properties": [], "dates": [], "rates": [], "transaction_types": [],
        "schedule_types": [], "scheduled_transactions": [], "triggered_transactions": [],
    });
    let mut presentation = json!({
        "presentation_version": 1,
        "account_type": { "label": format!("{} (tour 1)", start.label) },
    });
    let mut calendars = Vec::new();
    let mut built = Vec::new();
    for step in &tour.steps {
        for piece in &step.build {
            apply(piece, &mut configuration, &mut presentation, &mut calendars);
        }
        built.push(Built {
            step: step.id.clone(),
            configuration: configuration.clone(),
            presentation: presentation.clone(),
            calendars: calendars.clone(),
        });
    }
    built
}

#[cfg_attr(not(test), allow(dead_code))]
fn push(target: &mut Value, key: &str, item: Value) {
    if !target[key].is_array() {
        target[key] = json!([]);
    }
    target[key].as_array_mut().unwrap().push(item);
}

#[cfg_attr(not(test), allow(dead_code))]
fn fraction(percent: &str) -> String {
    (Decimal::from_str(percent).expect("a decimal rate") / Decimal::from(100)).normalize().to_string()
}

#[cfg_attr(not(test), allow(dead_code))]
fn apply(piece: &Piece, c: &mut Value, p: &mut Value, calendars: &mut Vec<String>) {
    match piece {
        Piece::Identity { description } => p["account_type"]["description"] = json!(description),
        Piece::Position { name, label, replay_minimum } => {
            push(c, "positions", json!(name));
            p["positions"][name] = json!({ "label": label });
            if let Some(minimum) = replay_minimum {
                c["replay_minimums"][name] = json!(minimum);
            }
        }
        Piece::Property { name, label, unit } => {
            push(c, "properties", json!(name));
            p["properties"][name] = json!({ "label": label, "unit": unit });
        }
        Piece::Date { name, label } => {
            push(c, "dates", json!(name));
            p["dates"][name] = json!({ "label": label });
        }
        Piece::Rate { name, effective, tiers } => {
            let rows: Vec<Value> = tiers
                .iter()
                .map(|t| json!({ "from": t.from, "to": t.to, "rate": fraction(&t.rate) }))
                .collect();
            let mut by_date = Map::new();
            by_date.insert(effective.clone(), Value::Array(rows));
            push(c, "rates", json!({ "name": name, "tiers": by_date }));
        }
        Piece::Calendar { name } => calendars.push(name.clone()),
        Piece::Schedule { name, frequency, interval, start, end_type, end, adjustment, calendar } => {
            let mut schedule = json!({
                "name": name,
                // The Studio's "Month end" choice: the engine writes it as monthly on day 31.
                "frequency": if frequency == "MonthEnd" { "Monthly" } else { frequency.as_str() },
                "day_of_month_expression": (frequency == "MonthEnd").then_some("31"),
                "interval_expression": interval,
                "start_date_expression": start, "end_type": end_type,
                "end_date_expression": if end_type == "EndDate" { json!(end) } else { Value::Null },
                "number_of_repeats_expression": if end_type == "EndRepeats" { json!(end) } else { Value::Null },
                "business_day_adjustment": adjustment,
            });
            if let Some(calendar) = calendar {
                schedule["calendar_names"] = json!([calendar]);
            }
            push(c, "schedule_types", schedule);
        }
        Piece::TransactionType { name, label, rules, accrual, maximum_precision } => {
            push(c, "transaction_types", json!({
                "name": name, "rules": rules, "maximum_precision": maximum_precision.unwrap_or(false),
            }));
            p["transaction_types"][name] = json!({ "label": label });
            if *accrual == Some(true) {
                p["transaction_types"][name]["accrual"] = json!(true);
            }
        }
        Piece::Rule { name, schedule, timing, transaction_type, amount } => push(c, "scheduled_transactions", json!({
            "name": name, "schedule": schedule, "timing": timing,
            "transaction_type": transaction_type, "amount_expression": amount,
        })),
        Piece::Trigger { name, trigger, generated, amount } => push(c, "triggered_transactions", json!({
            "name": name, "trigger": trigger, "generated": generated, "amount_expression": amount,
        })),
        Piece::Constraint { name, expression, reason } => {
            push(c, "constraints", json!({ "name": name, "expression": expression, "reason": reason }));
        }
        Piece::Instalment { schedule, transaction_type, solve_for_zero, solve_for_date, timing } => {
            c["instalment"] = json!({
                "schedule": schedule, "transaction_type": transaction_type,
                "solve_for_zero": solve_for_zero, "solve_for_date": solve_for_date, "timing": timing,
            });
        }
        Piece::Field { id, label, field_type, unit, required, min, default } => {
            let mut field = json!({ "id": id, "label": label, "type": field_type });
            if let Some(unit) = unit { field["unit"] = json!(unit); }
            if *required == Some(true) { field["required"] = json!(true); }
            if let Some(min) = min { field["min"] = json!(min); }
            if let Some(default) = default { field["default"] = json!(default); }
            push(&mut p["opening"], "fields", field);
        }
        Piece::Source { target, value } => {
            let (kind, name) = target.split_once(':').expect("a checked source target");
            let key = if kind == "property" { "properties" } else { "dates" };
            p["opening"][key][name] = value.clone();
        }
        Piece::OpeningTransaction { transaction_type, amount } => {
            p["opening"]["opening_transaction"] = json!({ "transaction_type": transaction_type, "amount": amount });
        }
        Piece::OpeningStep { step } => push(&mut p["opening"], "steps", step.clone()),
        Piece::Overview { featured_positions, summary_position, summary_instalment_label } => {
            p["overview"] = json!({ "featured_positions": featured_positions, "summary_position": summary_position });
            if let Some(label) = summary_instalment_label {
                p["overview"]["summary_instalment"] = json!({ "label": label });
            }
        }
        Piece::Action { id, action, label, transaction_type } => {
            let mut item = json!({ "id": id, "kind": action, "label": label });
            if let Some(name) = transaction_type {
                item["transaction_type"] = json!(name);
            }
            push(p, "actions", item);
        }
        Piece::ScheduleView { columns, fixable } => {
            p["schedule"]["fixable"] = json!(fixable);
            if let Some(columns) = columns {
                p["schedule"]["columns"] = json!(columns);
            }
        }
    }
}
