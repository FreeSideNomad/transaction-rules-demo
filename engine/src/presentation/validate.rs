//! Checks an authored document against the names the engine reports.

use super::*;
use crate::currencies;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// Field id prefixes the fallback generates.
const RESERVED: [&str; 3] = ["property:", "date:", "opening:"];
const LEDGER_COLUMNS: [&str; 5] = [
    "value_date",
    "action_date",
    "transaction_type",
    "origin",
    "amount",
];
const SCHEDULE_COLUMNS: [&str; 3] = ["due_date", "status", "amount"];
/// The words an action input's default may use for a date of the account.
const DEFAULT_TOKENS: [&str; 3] = ["business_date", "opened_on", "as_of"];
const TRANSACTION_TYPE: &str = "/opening/opening_transaction/transaction_type";

/// Parses the document and reports every problem found in it.
pub fn validate(document: &Value, names: &EngineNames) -> Result<Presentation, Vec<Diagnostic>> {
    if document["presentation_version"].as_u64() != Some(1) {
        return Err(vec![Diagnostic::new(
            "/presentation_version",
            "unsupported_version",
            "Use presentation_version 1.",
        )]);
    }
    let mut out = Vec::new();
    let presentation = parse(document, &mut out)?;
    let tiers = tier_arena(&presentation);
    let mut checker = Checker {
        names,
        tiers: &tiers,
        fields: BTreeMap::new(),
        used: BTreeSet::new(),
        out,
    };
    checker.document(&presentation);
    if checker.out.is_empty() {
        Ok(presentation)
    } else {
        Err(checker.out)
    }
}

/// Reads the document. Shape problems end validation; an unknown placement is
/// reported and dropped so that the other checks still run.
fn parse(document: &Value, out: &mut Vec<Diagnostic>) -> Result<Presentation, Vec<Diagnostic>> {
    // No member of the document takes null, but serde reads it as an absent option.
    let mut nulls = Vec::new();
    find_nulls(document, "", &mut nulls);
    if !nulls.is_empty() {
        return Err(nulls);
    }
    let document = drop_unknown_placements(document, out);
    let presentation: Presentation = match serde_path_to_error::deserialize(&document) {
        Ok(presentation) => presentation,
        Err(error) => {
            out.push(shape_error(&document, &error));
            return Err(std::mem::take(out));
        }
    };
    // serde also accepts some other JSON types, such as an array for an object.
    // Those come back with a different type when the result is serialized.
    let parsed = serde_json::to_value(&presentation).expect("a presentation serializes");
    let before = out.len();
    find_changed_types(&document, &parsed, "", out);
    if out.len() > before {
        return Err(std::mem::take(out));
    }
    Ok(presentation)
}

fn children(value: &Value) -> Vec<(String, &Value)> {
    match value {
        Value::Object(map) => map.iter().map(|(k, v)| (k.clone(), v)).collect(),
        Value::Array(items) => items
            .iter()
            .enumerate()
            .map(|(i, v)| (i.to_string(), v))
            .collect(),
        _ => Vec::new(),
    }
}

fn find_nulls(value: &Value, path: &str, out: &mut Vec<Diagnostic>) {
    if value.is_null() {
        out.push(Diagnostic::new(
            path,
            "invalid_shape",
            "Leave the member out instead of setting it to null.",
        ));
    }
    for (key, child) in children(value) {
        find_nulls(child, &pointer(path, &key), out);
    }
}

fn find_changed_types(input: &Value, parsed: &Value, path: &str, out: &mut Vec<Diagnostic>) {
    if std::mem::discriminant(input) != std::mem::discriminant(parsed) {
        out.push(Diagnostic::new(
            path,
            "invalid_shape",
            "The value has the wrong JSON type.",
        ));
        return;
    }
    for (key, child) in children(input) {
        // Members left out of the serialized form are empty or false.
        let other = match parsed {
            Value::Array(items) => key.parse::<usize>().ok().and_then(|i| items.get(i)),
            _ => parsed.get(&key),
        };
        if let Some(other) = other {
            find_changed_types(child, other, &pointer(path, &key), out);
        }
    }
}

fn drop_unknown_placements(document: &Value, out: &mut Vec<Diagnostic>) -> Value {
    let mut document = document.clone();
    let actions = document.get_mut("actions").and_then(Value::as_array_mut);
    for (i, action) in actions.into_iter().flatten().enumerate() {
        let Some(action) = action.as_object_mut() else {
            continue;
        };
        let unknown = action
            .get("placement")
            .and_then(Value::as_str)
            .is_some_and(|p| p != "header" && p != "terms");
        if unknown {
            action.remove("placement");
            out.push(Diagnostic::new(
                format!("/actions/{i}/placement"),
                "invalid_action",
                "The placement of an action is header or terms.",
            ));
        }
    }
    document
}

fn shape_error(
    document: &Value,
    error: &serde_path_to_error::Error<serde_json::Error>,
) -> Diagnostic {
    use serde_path_to_error::Segment;
    let mut path = String::new();
    let mut last = None;
    for segment in error.path().iter() {
        let key = match segment {
            Segment::Map { key } => key.clone(),
            Segment::Seq { index } => index.to_string(),
            Segment::Enum { .. } => continue,
            Segment::Unknown => break,
        };
        path = pointer(&path, &key);
        last = Some(key);
    }
    let mut message = error.inner().to_string();
    let unknown = message
        .strip_prefix("unknown field `")
        .and_then(|rest| rest.split_once('`'));
    if let Some((name, _)) = unknown {
        // Inside a tagged enum the path stops early and the key is not there.
        let here = document
            .pointer(&path)
            .is_some_and(|v| v.get(name).is_some());
        if here && last.as_deref() != Some(name) {
            path = pointer(&path, name);
        }
    }
    if path == TRANSACTION_TYPE {
        message =
            "Use a transaction type name, or a source such as {\"source\": \"field\", \"field\": \"id\"}."
                .into();
    }
    Diagnostic::new(path, "invalid_shape", message)
}

/// The kind of value a source must produce.
#[derive(Clone, Copy)]
enum Kind {
    Decimal,
    Integer,
    Date,
}

impl Kind {
    fn accepts(self, field: FieldType) -> bool {
        matches!(
            (self, field),
            (Kind::Decimal, FieldType::Decimal | FieldType::Integer)
                | (Kind::Integer, FieldType::Integer)
                | (Kind::Date, FieldType::Date)
        )
    }

    fn parses(self, value: &str) -> bool {
        match self {
            Kind::Decimal => parse_decimal(value).is_some(),
            Kind::Integer => parse_decimal(value).is_some_and(|n| n.fract().is_zero()),
            Kind::Date => parse_date(value).is_some(),
        }
    }

    fn noun(self) -> &'static str {
        match self {
            Kind::Decimal => "a decimal number",
            Kind::Integer => "a whole number",
            Kind::Date => "a date",
        }
    }
}

/// The tier rate sources of each opening step, parsed out of override changes.
fn tier_arena(presentation: &Presentation) -> Vec<Vec<(usize, Source)>> {
    let steps = presentation.opening.iter().flat_map(|o| &o.steps);
    steps
        .map(|step| match step {
            Step::Override { change, .. } => tier_sources(change),
            _ => Vec::new(),
        })
        .collect()
}

struct Checker<'a> {
    names: &'a EngineNames,
    /// `tier_arena`, by step.
    tiers: &'a [Vec<(usize, Source)>],
    /// The first field with each id, and its position in the list.
    fields: BTreeMap<&'a str, (usize, &'a Field)>,
    /// Ids that some source refers to.
    used: BTreeSet<&'a str>,
    out: Vec<Diagnostic>,
}

impl<'a> Checker<'a> {
    fn push(&mut self, path: impl Into<String>, code: &str, message: impl Into<String>) {
        self.out.push(Diagnostic::new(path, code, message));
    }

    /// Reports `name` unless it is one of `known`.
    fn known(
        &mut self,
        known: &[String],
        name: &str,
        noun: &str,
        code: &str,
        path: String,
    ) -> bool {
        let found = known.iter().any(|k| k == name);
        if !found {
            let message = format!("{name} is not a {noun} of {}.", self.names.name);
            self.push(path, code, message);
        }
        found
    }

    fn position(&mut self, name: &str, path: String) {
        let names = self.names;
        self.known(&names.positions, name, "position", "unknown_position", path);
    }

    fn external(&mut self, name: &str, path: String) {
        if !self
            .names
            .external_transaction_types
            .iter()
            .any(|t| t == name)
        {
            let message = format!(
                "{name} is not an external transaction type of {}.",
                self.names.name
            );
            self.push(path, "transaction_not_external", message);
        }
    }

    fn document(&mut self, document: &'a Presentation) {
        self.labels(document);
        let offered = self.modes(document.opening.as_ref());
        if let Some(opening) = &document.opening {
            self.opening(opening, &offered, &document.properties);
        }
        if let Some(overview) = &document.overview {
            self.overview(overview, &offered);
        }
        let actions = document.actions.as_deref().unwrap_or_default();
        self.actions(actions, &offered, &document.properties);
        self.columns(document);
    }

    fn labels(&mut self, document: &'a Presentation) {
        let names = self.names;
        for key in document.positions.keys() {
            self.position(key, pointer("/positions", key));
        }
        for key in document.properties.keys() {
            let path = pointer("/properties", key);
            self.known(&names.properties, key, "property", "unknown_property", path);
        }
        for key in document.dates.keys() {
            let path = pointer("/dates", key);
            self.known(&names.dates, key, "date", "unknown_date", path);
        }
        for key in document.transaction_types.keys() {
            let path = pointer("/transaction_types", key);
            self.known(
                &names.transaction_types,
                key,
                "transaction type",
                "unknown_transaction_type",
                path,
            );
        }
    }

    /// The modes the opening offers that the account type also supports.
    fn modes(&mut self, opening: Option<&Opening>) -> Vec<Mode> {
        let names = self.names;
        let Some(modes) = opening.and_then(|o| o.modes.as_ref()) else {
            return names.modes.clone();
        };
        if modes.is_empty() {
            self.push(
                "/opening/modes",
                "mode_unavailable",
                format!("Offer at least one mode of {}.", names.name),
            );
        }
        for (i, mode) in modes.iter().enumerate() {
            if !names.modes.contains(mode) {
                let message = format!("{} does not support the {mode:?} mode.", names.name);
                self.push(format!("/opening/modes/{i}"), "mode_unavailable", message);
            }
        }
        modes
            .iter()
            .copied()
            .filter(|mode| names.modes.contains(mode))
            .collect()
    }

    fn opening(
        &mut self,
        opening: &'a Opening,
        offered: &[Mode],
        properties: &BTreeMap<String, Label>,
    ) {
        if let Some(date) = &opening.opened_on_default
            && date != "today"
            && parse_date(date).is_none()
        {
            self.push(
                "/opening/opened_on_default",
                "invalid_value",
                "Use today or a date written as YYYY-MM-DD.",
            );
        }
        if let Some(currency) = &opening.currency {
            for (key, code) in [("default", &currency.default), ("fixed", &currency.fixed)] {
                if let Some(code) = code
                    && !currencies::is_supported(code)
                {
                    self.push(
                        format!("/opening/currency/{key}"),
                        "invalid_value",
                        "Use a supported ISO currency code.",
                    );
                }
            }
        }
        for (i, field) in opening.fields.iter().enumerate() {
            self.field(i, field);
        }

        let names = self.names;
        for (key, source) in &opening.properties {
            let path = pointer("/opening/properties", key);
            if self.known(
                &names.properties,
                key,
                "property",
                "unknown_property",
                path.clone(),
            ) {
                self.source(source, Kind::Decimal, &path);
                if self.takes_percent_field(source) && !held_in_percent(properties, key) {
                    let message = format!(
                        "A field in percent would reach {key} a hundredfold. Bind it through a percent source."
                    );
                    self.push(path, "percent_unconverted", message);
                }
            } else {
                source.collect_fields(&mut self.used);
            }
        }
        for (key, source) in &opening.extensions {
            let path = pointer("/opening/extensions", key);
            if key == "customer.loyalty_boost" {
                self.source(source, Kind::Decimal, &path);
                if self.takes_percent_field(source) {
                    let message = format!(
                        "A field in percent would reach {key} a hundredfold. Bind it through a percent source."
                    );
                    self.push(path, "percent_unconverted", message);
                }
            } else {
                let message = format!("{key} is not an extension of {}.", names.name);
                self.push(path, "unknown_extension", message);
                source.collect_fields(&mut self.used);
            }
        }
        for (key, source) in &opening.dates {
            let path = pointer("/opening/dates", key);
            if self.known(&names.dates, key, "date", "unknown_date", path.clone()) {
                self.source(source, Kind::Date, &path);
            } else {
                source.collect_fields(&mut self.used);
            }
        }

        if let Some(transaction) = &opening.opening_transaction {
            if !offered.contains(&Mode::Live) {
                let message = format!(
                    "An opening transaction needs the live mode, which {} does not offer.",
                    names.name
                );
                self.push(
                    "/opening/opening_transaction",
                    "action_unavailable",
                    message,
                );
            }
            self.transaction_type(&transaction.transaction_type);
            self.source(
                &transaction.amount,
                Kind::Decimal,
                "/opening/opening_transaction/amount",
            );
        }

        let mut override_ids = BTreeSet::new();
        for (i, step) in opening.steps.iter().enumerate() {
            let path = format!("/opening/steps/{i}");
            let available = match step {
                Step::Solve { .. } => names.instalments,
                Step::Advance { .. } => offered.contains(&Mode::Live),
                Step::Override { .. } => true,
            };
            if !available {
                let message = format!("{} cannot run this opening step.", names.name);
                self.push(path.clone(), "action_unavailable", message);
            }
            match step {
                Step::Solve { from, fixed, .. } => {
                    self.source(from, Kind::Date, &format!("{path}/from"));
                    for (j, entry) in fixed.iter().enumerate() {
                        let path = format!("{path}/fixed/{j}");
                        if let Some(count) = &entry.count {
                            self.source(count, Kind::Integer, &format!("{path}/count"));
                        }
                        self.source(&entry.amount, Kind::Decimal, &format!("{path}/amount"));
                    }
                }
                Step::Advance { to } => self.source(to, Kind::Date, &format!("{path}/to")),
                Step::Override {
                    id,
                    from,
                    to,
                    change,
                } => {
                    if id.trim().is_empty() || id.contains(':') {
                        let message = "Enter an override id without a colon.";
                        self.push(format!("{path}/id"), "invalid_value", message);
                    } else if !override_ids.insert(id) {
                        let message = format!("The override id {id} is used twice.");
                        self.push(format!("{path}/id"), "invalid_value", message);
                    }
                    self.source(from, Kind::Date, &format!("{path}/from"));
                    if let Some(to) = to {
                        self.source(to, Kind::Date, &format!("{path}/to"));
                    }
                    let tiers = self.tiers;
                    for (t, source) in tiers.get(i).into_iter().flatten() {
                        let rate = format!("{path}/change/tiers/{t}/rate");
                        self.source(source, Kind::Decimal, &rate);
                    }
                    let mut plain = change.clone();
                    if let Some(tiers) = plain.get_mut("tiers").and_then(|t| t.as_array_mut()) {
                        for (t, tier) in tiers.iter_mut().enumerate() {
                            if !tier["rate"].is_object() {
                                continue;
                            }
                            if serde_json::from_value::<Source>(tier["rate"].clone()).is_err() {
                                let rate = format!("{path}/change/tiers/{t}/rate");
                                let message = "Choose where the rate comes from.";
                                self.push(rate, "invalid_value", message);
                            }
                            tier["rate"] = "0".into();
                        }
                    }
                    if serde_json::from_value::<crate::overrides::Override>(plain).is_err() {
                        let message = "This is not an account override. Check its type and the fields that type needs.";
                        self.push(format!("{path}/change"), "invalid_value", message);
                    }
                }
            }
        }

        for (i, field) in opening.fields.iter().enumerate() {
            if !self.used.contains(field.id.as_str()) {
                let message = format!("No value of the opening uses the field {}.", field.id);
                self.push(format!("/opening/fields/{i}"), "invalid_field", message);
            }
        }
        self.layout(&opening.layout);

        let chosen = opening.calendars.iter().flat_map(|c| &c.default);
        let mut listed = BTreeSet::new();
        for (i, name) in chosen.enumerate() {
            let path = format!("/opening/calendars/default/{i}");
            if self.known(
                &names.calendars,
                name,
                "calendar",
                "unknown_calendar",
                path.clone(),
            ) && !listed.insert(name)
            {
                let message = format!("The calendar {name} is listed twice.");
                self.push(path, "invalid_value", message);
            }
        }
    }

    fn field(&mut self, i: usize, field: &'a Field) {
        let path = format!("/opening/fields/{i}");
        let id = field.id.as_str();
        if self.fields.contains_key(id) {
            let message = format!("The field id {id} is used twice.");
            self.push(format!("{path}/id"), "invalid_field", message);
        } else {
            self.fields.insert(id, (i, field));
        }
        if RESERVED.iter().any(|prefix| id.starts_with(prefix)) {
            let message = format!("The field id {id} starts with a reserved prefix.");
            self.push(format!("{path}/id"), "invalid_field", message);
        }
        if field.kind == FieldType::Choice && field.options.is_empty() {
            self.push(
                format!("{path}/options"),
                "invalid_field",
                "A choice field needs options.",
            );
        }
        self.field_values(&path, field);
    }

    fn field_values(&mut self, path: &str, field: &Field) {
        let kind = match field.kind {
            FieldType::Decimal => Some(Kind::Decimal),
            FieldType::Integer => Some(Kind::Integer),
            FieldType::Date => Some(Kind::Date),
            FieldType::Choice => None,
        };
        for (key, value) in [("default", &field.default), ("fixed", &field.fixed)] {
            let Some(value) = value else { continue };
            let problem = match kind {
                Some(kind) => (!kind.parses(value)).then(|| kind.noun()),
                None => (!field.options.iter().any(|o| o.value == *value))
                    .then_some("one of the options"),
            };
            if let Some(expected) = problem {
                let message = format!("{value} is not {expected}.");
                self.push(format!("{path}/{key}"), "invalid_value", message);
            }
        }
        for (key, value) in [("min", &field.min), ("max", &field.max)] {
            let Some(value) = value else { continue };
            let message = match kind {
                Some(kind) if kind.parses(value) => continue,
                Some(kind) => format!("{value} is not {}.", kind.noun()),
                None => "A choice field has no minimum or maximum.".into(),
            };
            self.push(format!("{path}/{key}"), "invalid_value", message);
        }
        if let (Some(kind), Some(min), Some(max)) = (kind, &field.min, &field.max)
            && kind.parses(min)
            && kind.parses(max)
        {
            // Dates are all YYYY-MM-DD here, so they order as text.
            let reversed = match kind {
                Kind::Date => min > max,
                _ => parse_decimal(min) > parse_decimal(max),
            };
            if reversed {
                let message = format!("The maximum {max} is below the minimum {min}.");
                self.push(format!("{path}/max"), "invalid_value", message);
            }
        }
    }

    /// The field a `field` source names, reporting an unknown id.
    fn referenced(&mut self, id: &'a str, path: &str) -> Option<(usize, &'a Field)> {
        self.used.insert(id);
        let found = self.fields.get(id).copied();
        if found.is_none() {
            let message = format!("There is no field {id}.");
            self.push(format!("{path}/field"), "invalid_source", message);
        }
        found
    }

    fn source(&mut self, source: &'a Source, want: Kind, path: &str) {
        let fits = match source {
            Source::Field { field } => match self.referenced(field, path) {
                Some((_, found)) => want.accepts(found.kind),
                None => return,
            },
            Source::Fixed { value } => want.parses(value),
            Source::OpenedOn {} => matches!(want, Kind::Date),
            Source::DateOffset {
                from,
                years,
                months,
                days,
            } => {
                self.source(from, Kind::Date, &format!("{path}/from"));
                for (key, offset) in [("years", years), ("months", months), ("days", days)] {
                    if let Some(offset) = offset {
                        self.source(offset, Kind::Integer, &format!("{path}/{key}"));
                    }
                }
                matches!(want, Kind::Date)
            }
            Source::Percent { of } => {
                self.source(of, Kind::Decimal, &format!("{path}/of"));
                matches!(want, Kind::Decimal)
            }
        };
        if !fits {
            let message = format!("This source does not give {}.", want.noun());
            self.push(path, "invalid_source", message);
        }
    }

    /// Whether the source passes on a field entered in percent as it is.
    fn takes_percent_field(&self, source: &Source) -> bool {
        match source {
            Source::Field { field } => self
                .fields
                .get(field.as_str())
                .is_some_and(|(_, found)| found.unit == Some(Unit::Percent)),
            _ => false,
        }
    }

    fn transaction_type(&mut self, transaction_type: &'a TypeRef) {
        match transaction_type {
            TypeRef::Name(name) => self.external(name, TRANSACTION_TYPE.into()),
            TypeRef::Source(Source::Field { field }) => {
                match self.referenced(field, TRANSACTION_TYPE) {
                    Some((i, found)) if found.kind == FieldType::Choice => {
                        for (k, option) in found.options.iter().enumerate() {
                            self.external(
                                &option.value,
                                format!("/opening/fields/{i}/options/{k}"),
                            );
                        }
                    }
                    Some(_) => self.push(
                        TRANSACTION_TYPE,
                        "invalid_source",
                        "A transaction type is chosen through a choice field.",
                    ),
                    None => {}
                }
            }
            TypeRef::Source(source) => {
                source.collect_fields(&mut self.used);
                self.push(
                    TRANSACTION_TYPE,
                    "invalid_source",
                    "Name a transaction type or use a choice field.",
                );
            }
        }
    }

    fn layout(&mut self, layout: &'a [Group]) {
        let mut placed = BTreeSet::new();
        for (g, group) in layout.iter().enumerate() {
            for (j, id) in group.fields.iter().enumerate() {
                let message = if !self.fields.contains_key(id.as_str()) {
                    format!("There is no field {id}.")
                } else if !placed.insert(id) {
                    format!("The field {id} is already in the layout.")
                } else {
                    continue;
                };
                let path = format!("/opening/layout/{g}/fields/{j}");
                self.push(path, "invalid_field", message);
            }
        }
    }

    fn overview(&mut self, overview: &Overview, offered: &[Mode]) {
        let featured = overview.featured_positions.iter().flatten();
        for (i, name) in featured.enumerate() {
            self.position(name, format!("/overview/featured_positions/{i}"));
        }
        if let Some(name) = &overview.summary_position {
            self.position(name, "/overview/summary_position".into());
        }
        if let Some(instalment) = &overview.summary_instalment {
            if instalment.label.trim().is_empty() {
                self.push(
                    "/overview/summary_instalment/label",
                    "invalid_value",
                    "Give the summary instalment a label.",
                );
            }
            if !self.names.instalments && !offered.contains(&Mode::Forecast) {
                let message = format!(
                    "The summary instalment needs an instalment rule or the forecast mode, and {} has neither.",
                    self.names.name
                );
                self.push("/overview/summary_instalment", "mode_unavailable", message);
            }
        }
        if let Some(chart) = &overview.chart {
            let names = self.names;
            if let Some(future) = &chart.future {
                self.known(
                    &names.dates,
                    &future.until,
                    "date",
                    "unknown_date",
                    "/overview/chart/future/until".into(),
                );
            }
            // The limit is drawn as a series called `limit`.
            let mut ids = std::collections::HashSet::new();
            if chart.limit.is_some() {
                ids.insert("limit");
            }
            for (i, area) in chart.areas.iter().enumerate() {
                let path = format!("/overview/chart/areas/{i}");
                if !ids.insert(area.id.as_str()) {
                    self.push(
                        format!("{path}/id"),
                        "duplicate_series",
                        format!("Another series is already called {}.", area.id),
                    );
                }
                for (key, list) in [("add", &area.add), ("subtract", &area.subtract)] {
                    for (j, name) in list.iter().enumerate() {
                        let at = format!("{path}/{key}/{j}");
                        // Internal postings are never journalled: posted history would count
                        // none of them, and the forecast all of them.
                        if names.internal_transaction_types.contains(name) {
                            let message = format!(
                                "{name} is an internal transaction type, which the account's history does not record."
                            );
                            self.push(at, "internal_transaction_type", message);
                            continue;
                        }
                        self.known(
                            &names.transaction_types,
                            name,
                            "transaction type",
                            "unknown_transaction_type",
                            at,
                        );
                    }
                }
            }
            for (i, line) in chart.lines.iter().enumerate() {
                let path = format!("/overview/chart/lines/{i}");
                if !ids.insert(line.id.as_str()) {
                    self.push(
                        format!("{path}/id"),
                        "duplicate_series",
                        format!("Another series is already called {}.", line.id),
                    );
                }
                for (j, name) in line.positions.iter().enumerate() {
                    self.position(name, format!("{path}/positions/{j}"));
                }
            }
            if let Some(limit) = &chart.limit {
                self.known(
                    &names.properties,
                    limit,
                    "property",
                    "unknown_property",
                    "/overview/chart/limit".into(),
                );
            }
            if chart.areas.is_empty() && chart.lines.is_empty() {
                self.push(
                    "/overview/chart",
                    "empty_chart",
                    "Give the chart at least one area or line.",
                );
            }
        }
    }

    /// The default and unit of an input the action has.
    fn input(
        &mut self,
        action: &ActionSpec,
        key: &str,
        input: &ActionInput,
        properties: &BTreeMap<String, Label>,
        path: &str,
    ) {
        let kind = match key {
            "amount" | "value" => Kind::Decimal,
            _ => Kind::Date,
        };
        if let Some(value) = &input.default {
            let token = matches!(kind, Kind::Date) && DEFAULT_TOKENS.contains(&value.as_str());
            if !token && !kind.parses(value) {
                let expected = match kind {
                    Kind::Date => "business_date, opened_on, as_of or a date",
                    _ => kind.noun(),
                };
                let message = format!("{value} is not {expected}.");
                self.push(format!("{path}/default"), "invalid_value", message);
            }
        }
        if input.unit == Some(Unit::Percent) && input.convert.is_none() {
            // Without a fixed property the user picks one, so all must take percent.
            let held = key == "value"
                && match &action.property {
                    Some(name) => held_in_percent(properties, name),
                    None => self
                        .names
                        .properties
                        .iter()
                        .all(|name| held_in_percent(properties, name)),
                };
            if !held {
                self.push(
                    format!("{path}/unit"),
                    "percent_unconverted",
                    "A percentage would be sent a hundredfold. Set convert to percent.",
                );
            }
        }
    }

    fn actions(
        &mut self,
        actions: &[ActionSpec],
        offered: &[Mode],
        properties: &BTreeMap<String, Label>,
    ) {
        let names = self.names;
        let mut ids = BTreeSet::new();
        for (i, action) in actions.iter().enumerate() {
            let path = format!("/actions/{i}");
            if !ids.insert(&action.id) {
                let message = format!("The action id {} is used twice.", action.id);
                self.push(format!("{path}/id"), "invalid_action", message);
            }
            let inputs: &[&str] = match action.kind {
                ActionKind::Post => &["amount", "value_date"],
                ActionKind::Advance | ActionKind::Forecast => &["to"],
                ActionKind::Solve => &["from"],
                ActionKind::Property => &["from", "value"],
                ActionKind::Date => &["from", "value"],
                ActionKind::Override => &[],
            };
            let modes = action.kind.modes(names.instalments);
            if !modes.iter().any(|mode| offered.contains(mode)) {
                let message = format!("{} cannot offer the action {}.", names.name, action.id);
                self.push(path.clone(), "action_unavailable", message);
            }
            if let Some(name) = &action.transaction_type {
                let at = format!("{path}/transaction_type");
                if action.kind == ActionKind::Post {
                    self.external(name, at);
                } else {
                    self.push(
                        at,
                        "invalid_action",
                        "Only a post action takes a transaction type.",
                    );
                }
            }
            if let Some(name) = &action.property {
                let at = format!("{path}/property");
                if action.kind == ActionKind::Property {
                    self.known(&names.properties, name, "property", "unknown_property", at);
                } else {
                    self.push(
                        at,
                        "invalid_action",
                        "Only a property action takes a property.",
                    );
                }
            }
            if let Some(name) = &action.date {
                let at = format!("{path}/date");
                if action.kind == ActionKind::Date {
                    self.known(&names.dates, name, "date", "unknown_date", at);
                } else {
                    self.push(at, "invalid_action", "Only a date action takes a date.");
                }
            }
            for (key, input) in &action.inputs {
                let at = pointer(&format!("{path}/inputs"), key);
                if inputs.contains(&key.as_str()) {
                    self.input(action, key, input, properties, &at);
                } else {
                    let message = format!("This action has no input {key}.");
                    self.push(at, "invalid_action", message);
                }
            }
        }
    }

    fn columns(&mut self, document: &Presentation) {
        let ledger = document.ledger.as_ref().and_then(|l| l.columns.as_ref());
        for (i, column) in ledger.into_iter().flatten().enumerate() {
            let known = match column.strip_prefix("running:") {
                Some(position) => self.names.positions.iter().any(|p| p == position),
                None => LEDGER_COLUMNS.contains(&column.as_str()),
            };
            if !known {
                let message = format!("{column} is not a ledger column of {}.", self.names.name);
                self.push(format!("/ledger/columns/{i}"), "invalid_column", message);
            }
        }
        let schedule = document.schedule.as_ref().and_then(|s| s.columns.as_ref());
        for (i, column) in schedule.into_iter().flatten().enumerate() {
            if !SCHEDULE_COLUMNS.contains(&column.as_str()) {
                let message = format!("{column} is not a schedule column.");
                self.push(format!("/schedule/columns/{i}"), "invalid_column", message);
            }
        }
    }
}

/// Whether the engine holds the property as a number of percent rather than a fraction.
fn held_in_percent(properties: &BTreeMap<String, Label>, name: &str) -> bool {
    properties.get(name).and_then(|label| label.unit) == Some(Unit::Percent)
}
