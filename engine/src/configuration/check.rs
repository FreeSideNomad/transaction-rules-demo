//! Reports every problem of a draft configuration against its own fields.

use crate::accounts::ProductConfiguration;
use crate::configuration::expressions::{Place, Scope};
use crate::presentation::Diagnostic;
use rust_decimal::Decimal;
use serde_json::Value;
use std::collections::BTreeMap;
use std::collections::HashSet;
use transaction_rules::{AccountType, Calendar, EndType};

const NAME_HELP: &str = "Use letters, digits and _ only, starting with a letter or _.";

/// The problems of `configuration`, with paths under `/configuration`.
pub fn check(configuration: &Value) -> Vec<Diagnostic> {
    let parsed = match parse(configuration) {
        Ok(parsed) => parsed,
        Err(problem) => return vec![problem],
    };
    let mut out = Vec::new();
    names(&parsed, &mut out);
    let named = out.is_empty();
    references(&parsed, &mut out);
    schedules(&parsed, &mut out);
    kinds(&parsed, &mut out);
    trigger_cycles(&parsed, &mut out);
    if named {
        expressions(&parsed, &mut out);
    }
    out
}

/// The product is read on its own, because serde_path_to_error cannot see
/// through the flattened product of `ProductConfiguration`.
fn parse(configuration: &Value) -> Result<ProductConfiguration, Diagnostic> {
    #[derive(serde::Deserialize)]
    struct Members {
        #[serde(default)]
        replay_minimums: BTreeMap<String, Decimal>,
        #[serde(default)]
        calendars: Vec<Calendar>,
    }
    let product: AccountType =
        serde_path_to_error::deserialize(configuration).map_err(|e| shape_problem(&e))?;
    let members: Members =
        serde_path_to_error::deserialize(configuration).map_err(|e| shape_problem(&e))?;
    Ok(ProductConfiguration {
        product,
        replay_minimums: members.replay_minimums,
        calendars: members.calendars,
    })
}

fn shape_problem(error: &serde_path_to_error::Error<serde_json::Error>) -> Diagnostic {
    use serde_path_to_error::Segment;
    let mut path = String::from("/configuration");
    for segment in error.path().iter() {
        match segment {
            Segment::Map { key } => path = pointer(&path, key),
            Segment::Seq { index } => path = pointer(&path, &index.to_string()),
            Segment::Enum { .. } => {}
            Segment::Unknown => break,
        }
    }
    Diagnostic::new(path, "invalid_shape", error.inner().to_string())
}

fn pointer(base: &str, key: &str) -> String {
    format!("{base}/{}", key.replace('~', "~0").replace('/', "~1"))
}

fn is_identifier(name: &str) -> bool {
    let mut chars = name.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// What a kind of name must satisfy.
struct Kind {
    /// "position", used in "Another position is named x."
    noun: &'static str,
    /// The name appears in expressions.
    identifier: bool,
    /// `start_date` is taken by the account.
    reserves_start_date: bool,
}

fn check_names<'a>(
    kind: Kind,
    names: impl Iterator<Item = (String, &'a str)>,
    out: &mut Vec<Diagnostic>,
) {
    let mut seen = HashSet::new();
    for (path, name) in names {
        if name.trim().is_empty() {
            out.push(Diagnostic::new(path, "required", "Give it a name."));
            continue;
        }
        if !seen.insert(name) {
            out.push(Diagnostic::new(
                path,
                "duplicate_name",
                format!("Another {} is named {name}.", kind.noun),
            ));
        } else if kind.reserves_start_date && name == "start_date" {
            out.push(Diagnostic::new(
                path,
                "reserved_name",
                "start_date is the account's own date; choose another name.",
            ));
        } else if kind.identifier && !is_identifier(name) {
            out.push(Diagnostic::new(path, "invalid_name", NAME_HELP));
        }
    }
}

fn names(c: &ProductConfiguration, out: &mut Vec<Diagnostic>) {
    let p = &c.product;
    let simple = |list: &str, items: &[String]| -> Vec<(String, String)> {
        items
            .iter()
            .enumerate()
            .map(|(i, n)| (format!("/configuration/{list}/{i}"), n.clone()))
            .collect()
    };
    let field = |list: &str, items: Vec<&String>| -> Vec<(String, String)> {
        items
            .into_iter()
            .enumerate()
            .map(|(i, n)| (format!("/configuration/{list}/{i}/name"), n.clone()))
            .collect()
    };
    let run = |kind: Kind, items: Vec<(String, String)>, out: &mut Vec<Diagnostic>| {
        check_names(
            kind,
            items.iter().map(|(p, n)| (p.clone(), n.as_str())),
            out,
        );
    };
    let identifier = |noun, start| Kind {
        noun,
        identifier: true,
        reserves_start_date: start,
    };
    let loose = |noun| Kind {
        noun,
        identifier: false,
        reserves_start_date: false,
    };
    run(
        identifier("position", true),
        simple("positions", &p.positions),
        out,
    );
    run(
        identifier("property", true),
        simple("properties", &p.properties),
        out,
    );
    run(identifier("date", true), simple("dates", &p.dates), out);
    run(
        identifier("rate", false),
        field("rates", p.rates.iter().map(|r| &r.name).collect()),
        out,
    );
    run(
        loose("transaction type"),
        field(
            "transaction_types",
            p.transaction_types.iter().map(|t| &t.name).collect(),
        ),
        out,
    );
    run(
        loose("schedule"),
        field(
            "schedule_types",
            p.schedule_types.iter().map(|t| &t.name).collect(),
        ),
        out,
    );
    run(
        loose("scheduled transaction"),
        field(
            "scheduled_transactions",
            p.scheduled_transactions.iter().map(|t| &t.name).collect(),
        ),
        out,
    );
    run(
        loose("triggered transaction"),
        field(
            "triggered_transactions",
            p.triggered_transactions.iter().map(|t| &t.name).collect(),
        ),
        out,
    );
    shadowed(p, out);
}

/// Positions, properties and dates share the `account.` namespace and the engine resolves a
/// clash silently: positions win, then properties, then dates. Report the one that loses.
fn shadowed(p: &AccountType, out: &mut Vec<Diagnostic>) {
    let positions: HashSet<&str> = p.positions.iter().map(String::as_str).collect();
    let properties: HashSet<&str> = p.properties.iter().map(String::as_str).collect();
    let mut report = |list: &str, items: &[String], winners: &[(&str, &HashSet<&str>)]| {
        for (i, name) in items.iter().enumerate() {
            if let Some((winner, _)) = winners.iter().find(|(_, set)| set.contains(name.as_str())) {
                out.push(Diagnostic::new(
                    format!("/configuration/{list}/{i}"),
                    "shadowed_name",
                    format!("{name} is also a {winner}; expressions would read the {winner}."),
                ));
            }
        }
    };
    report(
        "properties",
        &p.properties,
        &[("position", &positions)],
    );
    report(
        "dates",
        &p.dates,
        &[("position", &positions), ("property", &properties)],
    );
}

fn references(c: &ProductConfiguration, out: &mut Vec<Diagnostic>) {
    let p = &c.product;
    let types: HashSet<&str> = p
        .transaction_types
        .iter()
        .map(|t| t.name.as_str())
        .collect();
    let schedules: HashSet<&str> = p.schedule_types.iter().map(|t| t.name.as_str()).collect();
    let positions: HashSet<&str> = p.positions.iter().map(String::as_str).collect();
    let dates: HashSet<&str> = p.dates.iter().map(String::as_str).collect();
    let calendars: HashSet<&str> = c.calendars.iter().map(|k| k.name.as_str()).collect();
    let mut need = |known: &HashSet<&str>, name: &str, path: String, code: &str, what: &str| {
        if !known.contains(name) {
            out.push(Diagnostic::new(
                path,
                code,
                format!("There is no {what} named {name}."),
            ));
        }
    };
    for (i, kind) in p.transaction_types.iter().enumerate() {
        for (j, (_, position)) in kind.rules.iter().enumerate() {
            let path = format!("/configuration/transaction_types/{i}/rules/{j}/1");
            need(&positions, position, path, "unknown_position", "position");
        }
    }
    for (i, t) in p.scheduled_transactions.iter().enumerate() {
        let base = format!("/configuration/scheduled_transactions/{i}");
        need(
            &schedules,
            &t.schedule,
            format!("{base}/schedule"),
            "unknown_schedule",
            "schedule",
        );
        need(
            &types,
            &t.transaction_type,
            format!("{base}/transaction_type"),
            "unknown_transaction_type",
            "transaction type",
        );
    }
    for (i, t) in p.triggered_transactions.iter().enumerate() {
        let base = format!("/configuration/triggered_transactions/{i}");
        for field in ["trigger", "generated"] {
            let name = if field == "trigger" {
                &t.trigger
            } else {
                &t.generated
            };
            need(
                &types,
                name,
                format!("{base}/{field}"),
                "unknown_transaction_type",
                "transaction type",
            );
        }
    }
    if let Some(i) = &p.instalment {
        let base = "/configuration/instalment";
        need(
            &schedules,
            &i.schedule,
            format!("{base}/schedule"),
            "unknown_schedule",
            "schedule",
        );
        need(
            &types,
            &i.transaction_type,
            format!("{base}/transaction_type"),
            "unknown_transaction_type",
            "transaction type",
        );
        // The engine also solves for a named formula.
        let solvable = p.named_formulas.iter().map(|f| f.name.as_str());
        need(
            &positions.iter().copied().chain(solvable).collect(),
            &i.solve_for_zero,
            format!("{base}/solve_for_zero"),
            "unknown_position",
            "position",
        );
        need(
            &dates,
            &i.solve_for_date,
            format!("{base}/solve_for_date"),
            "unknown_date",
            "date",
        );
    }
    for (i, s) in p.schedule_types.iter().enumerate() {
        for (k, name) in s.calendar_names.iter().enumerate() {
            let path = format!("/configuration/schedule_types/{i}/calendar_names/{k}");
            need(&calendars, name, path, "unknown_calendar", "calendar");
        }
    }
    for name in c.replay_minimums.keys() {
        let path = pointer("/configuration/replay_minimums", name);
        need(&positions, name, path, "unknown_position", "position");
    }
}

fn schedules(c: &ProductConfiguration, out: &mut Vec<Diagnostic>) {
    for (i, s) in c.product.schedule_types.iter().enumerate() {
        let base = format!("/configuration/schedule_types/{i}");
        let missing = |value: &Option<String>| value.as_deref().is_none_or(|v| v.trim().is_empty());
        match s.end_type {
            EndType::EndDate if missing(&s.end_date_expression) => out.push(Diagnostic::new(
                format!("{base}/end_date_expression"),
                "required",
                "A schedule that ends on a date needs an end date.",
            )),
            EndType::EndRepeats if missing(&s.number_of_repeats_expression) => {
                out.push(Diagnostic::new(
                    format!("{base}/number_of_repeats_expression"),
                    "required",
                    "A schedule that ends after a number of repeats needs that number.",
                ))
            }
            _ => {}
        }
    }
}

fn kinds(c: &ProductConfiguration, out: &mut Vec<Diagnostic>) {
    for (i, t) in c.product.transaction_types.iter().enumerate() {
        if t.frozen && t.internal {
            out.push(Diagnostic::new(
                format!("/configuration/transaction_types/{i}/internal"),
                "invalid_kind",
                "A transaction type cannot be both frozen and internal.",
            ));
        }
    }
}

fn trigger_cycles(c: &ProductConfiguration, out: &mut Vec<Diagnostic>) {
    let triggered = &c.product.triggered_transactions;
    // Report once, at the first triggered transaction that lies on a cycle.
    for (i, t) in triggered.iter().enumerate() {
        if let Some(mut route) = route(triggered, &t.generated, &t.trigger) {
            route.insert(0, t.trigger.as_str());
            out.push(Diagnostic::new(
                format!("/configuration/triggered_transactions/{i}"),
                "trigger_cycle",
                format!(
                    "Triggered transactions form a cycle: {}.",
                    route.join(" \u{2192} ")
                ),
            ));
            return;
        }
    }
}

/// Type names visited going from `from` to `to` through triggers, excluding
/// `from` itself when it is `to`.
fn route<'a>(
    triggered: &'a [transaction_rules::TriggeredTransaction],
    from: &'a str,
    to: &str,
) -> Option<Vec<&'a str>> {
    let mut seen = HashSet::new();
    let mut stack = vec![(from, vec![from])];
    while let Some((at, path)) = stack.pop() {
        if at == to {
            return Some(path);
        }
        if !seen.insert(at) {
            continue;
        }
        for t in triggered.iter().filter(|t| t.trigger == at) {
            let mut next = path.clone();
            next.push(t.generated.as_str());
            stack.push((t.generated.as_str(), next));
        }
    }
    None
}

fn expressions(c: &ProductConfiguration, out: &mut Vec<Diagnostic>) {
    let before = out.len();
    let scope = match Scope::new(&c.product) {
        Ok(scope) => scope,
        Err(message) => {
            // The earlier checks normally explain a rejected draft.
            if before == 0 {
                out.push(Diagnostic::new(
                    "/configuration",
                    "engine_rejected",
                    message,
                ));
            }
            return;
        }
    };
    let p = &c.product;
    for (i, s) in p.schedule_types.iter().enumerate() {
        let base = format!("/configuration/schedule_types/{i}");
        let mut one = |source: &str, place: Place, field: &str| {
            out.extend(scope.check(source, place, &format!("{base}/{field}")));
        };
        one(
            &s.interval_expression,
            Place::ScheduleInterval,
            "interval_expression",
        );
        one(
            &s.start_date_expression,
            Place::ScheduleStart,
            "start_date_expression",
        );
        if let Some(source) = &s.day_of_month_expression {
            // A whole number, as a number of repeats is.
            one(source, Place::ScheduleRepeats, "day_of_month_expression");
        }
        if let Some(source) = &s.end_date_expression {
            one(source, Place::ScheduleEnd, "end_date_expression");
        }
        if let Some(source) = &s.number_of_repeats_expression {
            one(
                source,
                Place::ScheduleRepeats,
                "number_of_repeats_expression",
            );
        }
    }
    for (i, t) in p.scheduled_transactions.iter().enumerate() {
        let path = format!("/configuration/scheduled_transactions/{i}/amount_expression");
        out.extend(scope.check(&t.amount_expression, Place::ScheduledAmount, &path));
    }
    for (i, t) in p.triggered_transactions.iter().enumerate() {
        let path = format!("/configuration/triggered_transactions/{i}/amount_expression");
        out.extend(scope.check(&t.amount_expression, Place::TriggeredAmount, &path));
    }
    for (i, t) in p.transaction_types.iter().enumerate() {
        for (j, rule) in t.validations.iter().enumerate() {
            let path = format!("/configuration/transaction_types/{i}/validations/{j}/expression");
            out.extend(scope.check(&rule.expression, Place::Validation, &path));
        }
    }
    for (j, rule) in p.constraints.iter().enumerate() {
        let path = format!("/configuration/constraints/{j}/expression");
        out.extend(scope.check(&rule.expression, Place::Constraint, &path));
    }
}
