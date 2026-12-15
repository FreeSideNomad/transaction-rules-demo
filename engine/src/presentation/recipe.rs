//! Checks an opening form against the resolved document and expands it into the
//! engine's opening inputs and follow-up actions.

use super::*;
use jiff::{Span, civil::Date};
use rust_decimal::Decimal;
use serde_json::{Map, Value as Json, json};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

/// What the user submitted to open an account.
#[derive(Debug, Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct OpeningForm {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<Mode>,
    pub opened_on: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<String>,
    /// Omitted takes the document's default, an empty list takes none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calendars: Option<Vec<String>>,
    /// Field id to the entered text.
    #[serde(default)]
    pub values: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Expansion {
    /// An `AccountOpening`.
    pub inputs: Json,
    /// `AccountAction`s to run on the opened account, in order.
    pub steps: Vec<Json>,
}

/// The value of a field or a source.
#[derive(Clone)]
enum Value {
    /// The number, and the text to send: as entered unless it was computed.
    Decimal(Decimal, String),
    Date(Date),
    Choice(String),
}

/// Applies the opening recipe to the form, or reports what is wrong with it.
pub fn expand(display: &Display, form: &OpeningForm) -> Result<Expansion, Vec<Diagnostic>> {
    let opening = &display.opening;
    let Some(default_mode) = opening.modes.first().copied() else {
        return Err(vec![Diagnostic::new(
            "/form/mode",
            "mode_unavailable",
            "This account type offers no mode.",
        )]);
    };
    let mut out = Vec::new();
    let mut mode = form.mode.unwrap_or(default_mode);
    if !opening.modes.contains(&mode) {
        out.push(Diagnostic::new(
            "/form/mode",
            "mode_unavailable",
            format!("The {mode:?} mode is not offered."),
        ));
        // Carry on so that the rest of the form is checked too.
        mode = default_mode;
    }
    let currency = match &opening.currency_fixed {
        Some(fixed) => {
            if form.currency.as_ref().is_some_and(|chosen| chosen != fixed) {
                out.push(Diagnostic::new(
                    "/form/currency",
                    "invalid_value",
                    format!("The currency is fixed to {fixed}."),
                ));
            }
            fixed
        }
        None => form.currency.as_ref().unwrap_or(&opening.currency_default),
    };
    let opened_on = parse_date(&form.opened_on);
    if opened_on.is_none() {
        out.push(Diagnostic::new(
            "/form/opened_on",
            "invalid_value",
            "Use a date written as YYYY-MM-DD.",
        ));
    }
    let values = read_values(&opening.fields, mode, &form.values, &mut out);
    let calendars = form
        .calendars
        .as_ref()
        .unwrap_or(&opening.calendars.default);
    check_calendars(&opening.calendars, calendars, &mut out);
    // Sources are evaluated even when fields are wrong, to report everything at
    // once. They all may rest on the opening date, so that one is needed.
    let Some(opened_on) = opened_on else {
        return Err(out);
    };
    let context = Context { opened_on, values };

    let mut properties = Map::new();
    for (name, source) in &opening.properties {
        if let Some(Value::Decimal(_, text)) = context.value(source, &mut out) {
            properties.insert(name.clone(), text.into());
        }
    }
    let mut dates = Map::new();
    for (name, source) in &opening.dates {
        if let Some(Value::Date(date)) = context.value(source, &mut out) {
            dates.insert(name.clone(), date.to_string().into());
        }
    }
    let mut extensions = Map::new();
    for (name, source) in &opening.extensions {
        if let Some(Value::Decimal(_, text)) = context.value(source, &mut out)
            && let Some((namespace, field)) = name.split_once('.')
        {
            let entry = extensions
                .entry(namespace.to_owned())
                .or_insert_with(|| json!({}));
            entry[field] = text.into();
        }
    }
    let mut inputs = json!({
        "mode": mode,
        "opened_on": opened_on.to_string(),
        "currency": currency,
        "properties": properties,
        "dates": dates,
    });
    if !extensions.is_empty() {
        inputs["extensions"] = extensions.into();
    }
    if !calendars.is_empty() {
        inputs["calendars"] = json!(calendars);
    }
    if mode == Mode::Live
        && let Some(transaction) = &opening.opening_transaction
        && let Some(posting) = context.posting(transaction, &mut out)
    {
        inputs["opening_posting"] = posting;
    }

    let mut steps = Vec::new();
    for step in &opening.steps {
        // A step whose date was left empty does not run.
        match step {
            Step::Solve {
                from,
                adjust_final,
                fixed,
            } if mode == Mode::Forecast => {
                if let Some(Value::Date(from)) = context.value(from, &mut out) {
                    let mut step = json!({
                        "kind": "solve",
                        "from": from.to_string(),
                        "fixed": {},
                        "adjust_final": adjust_final,
                    });
                    let held = context.fixed_instalments(fixed, &mut out);
                    if !held.is_empty() {
                        step["fixed_instalments"] = held.into();
                    }
                    steps.push(step);
                }
            }
            Step::Advance { to } if mode == Mode::Live => {
                if let Some(Value::Date(to)) = context.value(to, &mut out) {
                    steps.push(json!({ "kind": "advance", "to": to.to_string() }));
                }
            }
            Step::Override {
                id,
                from,
                to,
                change,
            } => {
                let from = context.value(from, &mut out);
                let to = to.as_ref().and_then(|to| context.value(to, &mut out));
                if let Some(Value::Date(from)) = from {
                    let change = context.override_change(id, change, &mut out);
                    steps.push(json!({
                        "kind": "override",
                        "id": id,
                        "from": from.to_string(),
                        "to": match to {
                            Some(Value::Date(to)) => Json::String(to.to_string()),
                            _ => Json::Null,
                        },
                        "change": change,
                    }));
                }
            }
            _ => {}
        }
    }

    if out.is_empty() {
        Ok(Expansion { inputs, steps })
    } else {
        Err(out)
    }
}

fn check_calendars(offered: &DisplayCalendars, chosen: &[String], out: &mut Vec<Diagnostic>) {
    let mut listed = BTreeSet::new();
    for name in chosen {
        let (code, message) = if !offered.available.iter().any(|c| c.name == *name) {
            ("unknown_calendar", format!("There is no calendar {name}."))
        } else if !listed.insert(name) {
            (
                "invalid_value",
                format!("The calendar {name} is chosen twice."),
            )
        } else {
            continue;
        };
        out.push(Diagnostic::new("/form/calendars", code, message));
    }
}

/// The value of every field that is active in the mode and not empty.
fn read_values<'a>(
    fields: &'a [Field],
    mode: Mode,
    submitted: &BTreeMap<String, String>,
    out: &mut Vec<Diagnostic>,
) -> BTreeMap<&'a str, Value> {
    let active = || fields.iter().filter(|field| field.modes.contains(&mode));
    for key in submitted.keys() {
        if !active().any(|field| field.id == *key) {
            out.push(Diagnostic::new(
                pointer("/form/values", key),
                "unknown_field",
                format!("There is no field {key} in this mode."),
            ));
        }
    }
    let mut values = BTreeMap::new();
    for field in active() {
        let mut report = |code: &str, message: String| {
            let path = pointer("/form/values", &field.id);
            out.push(Diagnostic::new(path, code, message));
        };
        let entered = submitted
            .get(&field.id)
            .map(|text| text.trim())
            .filter(|text| !text.is_empty());
        let Some(text) = field
            .fixed
            .as_deref()
            .or(entered)
            .or(field.default.as_deref())
        else {
            if field.required {
                report("required", format!("{} is required.", field.label));
            }
            continue;
        };
        let Some(value) = parse_value(field, text) else {
            let expected = match field.kind {
                FieldType::Decimal => "a decimal number",
                FieldType::Integer => "a whole number",
                FieldType::Date => "a date written as YYYY-MM-DD",
                FieldType::Choice => "one of the options",
            };
            report("invalid_value", format!("{text} is not {expected}."));
            continue;
        };
        let beyond = |bound: &Option<String>, side: Ordering| {
            let bound = bound.as_deref().and_then(|b| parse_value(field, b));
            bound.is_some_and(|bound| compare(&value, &bound) == Some(side))
        };
        if beyond(&field.min, Ordering::Less) {
            let min = field.min.as_deref().unwrap_or_default();
            report("out_of_range", format!("The minimum is {min}."));
        } else if beyond(&field.max, Ordering::Greater) {
            let max = field.max.as_deref().unwrap_or_default();
            report("out_of_range", format!("The maximum is {max}."));
        } else {
            values.insert(field.id.as_str(), value);
        }
    }
    values
}

fn parse_value(field: &Field, text: &str) -> Option<Value> {
    let decimal = || parse_decimal(text).map(|n| Value::Decimal(n, text.into()));
    match field.kind {
        FieldType::Decimal => decimal(),
        FieldType::Integer => {
            decimal().filter(|v| matches!(v, Value::Decimal(n, _) if n.fract().is_zero()))
        }
        FieldType::Date => parse_date(text).map(Value::Date),
        FieldType::Choice => field
            .options
            .iter()
            .any(|option| option.value == text)
            .then(|| Value::Choice(text.into())),
    }
}

fn compare(value: &Value, bound: &Value) -> Option<Ordering> {
    match (value, bound) {
        (Value::Decimal(a, _), Value::Decimal(b, _)) => Some(a.cmp(b)),
        (Value::Date(a), Value::Date(b)) => Some(a.cmp(b)),
        _ => None,
    }
}

/// Reports a source that cannot be computed, at the field that fed it.
fn out_of_range(source: &Source, message: &str) -> Diagnostic {
    let mut ids = BTreeSet::new();
    if let Source::DateOffset {
        years,
        months,
        days,
        ..
    } = source
    {
        for offset in [years, months, days].into_iter().flatten() {
            offset.collect_fields(&mut ids);
        }
    }
    if ids.is_empty() {
        source.collect_fields(&mut ids);
    }
    let path = match ids.first() {
        Some(id) => pointer("/form/values", id),
        None => "/form/values".into(),
    };
    Diagnostic::new(path, "out_of_range", message)
}

struct Context<'a> {
    opened_on: Date,
    values: BTreeMap<&'a str, Value>,
}

impl Context<'_> {
    /// Like `eval`, but collects the problem.
    fn value(&self, source: &Source, out: &mut Vec<Diagnostic>) -> Option<Value> {
        self.eval(source).unwrap_or_else(|problem| {
            out.push(problem);
            None
        })
    }

    /// `None` when the source rests on a field that was left empty.
    fn eval(&self, source: &Source) -> Result<Option<Value>, Diagnostic> {
        Ok(match source {
            Source::Field { field } => self.values.get(field.as_str()).cloned(),
            Source::Fixed { value } => parse_decimal(value)
                .map(|n| Value::Decimal(n, value.clone()))
                .or_else(|| parse_date(value).map(Value::Date)),
            Source::OpenedOn {} => Some(Value::Date(self.opened_on)),
            Source::DateOffset {
                from,
                years,
                months,
                days,
            } => {
                let from = self.eval(from)?;
                let offset = |part: &Option<Box<Source>>| {
                    let value = match part {
                        Some(part) => self.eval(part)?,
                        None => None,
                    };
                    match value {
                        Some(Value::Decimal(n, _)) => i64::try_from(n)
                            .map_err(|_| out_of_range(source, "The offset is too large.")),
                        _ => Ok(0),
                    }
                };
                let (years, months, days) = (offset(years)?, offset(months)?, offset(days)?);
                let Some(Value::Date(from)) = from else {
                    return Ok(None);
                };
                // The plain `Span` setters panic on large values.
                let date = Span::new()
                    .try_years(years)
                    .and_then(|span| span.try_months(months))
                    .and_then(|span| span.try_days(days))
                    .and_then(|span| from.checked_add(span))
                    .map_err(|_| out_of_range(source, "The date is out of range."))?;
                Some(Value::Date(date))
            }
            Source::Percent { of } => {
                let Some(Value::Decimal(of, _)) = self.eval(of)? else {
                    return Ok(None);
                };
                let fraction = of / Decimal::ONE_HUNDRED;
                // Division rounds what does not fit in 28 places.
                if fraction.checked_mul(Decimal::ONE_HUNDRED) != Some(of) {
                    return Err(out_of_range(source, "There are too many decimal places."));
                }
                let fraction = fraction.normalize();
                Some(Value::Decimal(fraction, fraction.to_string()))
            }
        })
    }

    /// The fixed instalments whose amount is not empty.
    fn fixed_instalments(&self, fixed: &[FixedInstalment], out: &mut Vec<Diagnostic>) -> Vec<Json> {
        let mut held = Vec::new();
        for entry in fixed {
            let Some(Value::Decimal(_, amount)) = self.value(&entry.amount, out) else {
                continue;
            };
            let count = match &entry.count {
                None => 1,
                Some(source) => match self.value(source, out) {
                    Some(Value::Decimal(n, _)) if n.fract().is_zero() && n.is_sign_positive() => {
                        match u64::try_from(n) {
                            Ok(n) => n,
                            Err(_) => {
                                out.push(out_of_range(source, "The count is too large."));
                                continue;
                            }
                        }
                    }
                    Some(_) => {
                        let message = "The count must be a whole number of instalments.";
                        out.push(out_of_range(source, message));
                        continue;
                    }
                    None => continue,
                },
            };
            let at = match entry.at {
                InstalmentEnd::First => "first",
                InstalmentEnd::Last => "last",
            };
            held.push(json!({ "at": at, "count": count, "amount": amount }));
        }
        held
    }

    /// The authored change with each tier rate source replaced by its text.
    fn override_change(&self, id: &str, change: &Json, out: &mut Vec<Diagnostic>) -> Json {
        let mut change = change.clone();
        let Some(tiers) = change.get_mut("tiers").and_then(|t| t.as_array_mut()) else {
            return change;
        };
        for tier in tiers {
            if !tier["rate"].is_object() {
                continue;
            }
            let Ok(source) = serde_json::from_value::<Source>(tier["rate"].clone()) else {
                continue;
            };
            match self.value(&source, out) {
                Some(Value::Decimal(_, text)) => tier["rate"] = text.into(),
                Some(_) => {}
                None => {
                    let mut ids = BTreeSet::new();
                    source.collect_fields(&mut ids);
                    let path = ids
                        .first()
                        .map_or("/form".to_owned(), |id| pointer("/form/values", id));
                    // The field may already say what is wrong with it.
                    if !out.iter().any(|d| d.path == path) {
                        let message = format!("Enter the rate for override {id}.");
                        out.push(Diagnostic::new(path, "required", message));
                    }
                }
            }
        }
        change
    }

    /// The opening posting, unless no transaction type was chosen.
    fn posting(&self, transaction: &OpeningTransaction, out: &mut Vec<Diagnostic>) -> Option<Json> {
        let kind = match &transaction.transaction_type {
            TypeRef::Name(name) => name.clone(),
            TypeRef::Source(source) => match self.value(source, out)? {
                Value::Choice(name) => name,
                _ => return None,
            },
        };
        match self.eval(&transaction.amount) {
            Ok(Some(Value::Decimal(_, amount))) => {
                return Some(json!({ "transaction_type": kind, "amount": amount }));
            }
            Ok(_) => {
                let path = match &transaction.amount {
                    Source::Field { field } => pointer("/form/values", field),
                    _ => "/form/values".into(),
                };
                // The field may already say what is wrong with it.
                if !out.iter().any(|d| d.path == path) {
                    let message = format!("Enter the amount of the {kind} transaction.");
                    out.push(Diagnostic::new(path, "required", message));
                }
            }
            Err(problem) => out.push(problem),
        }
        None
    }
}
