//! The Account Type presentation document: how to open an account and how the
//! shared screens label and lay it out. The engine never reads it.

pub mod model;
pub mod recipe;
pub mod resolve;
pub mod validate;

#[cfg(test)]
mod tests;

pub use model::*;

use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Diagnostic {
    pub path: String,
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
}

/// A byte range within an expression's source text.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

impl Diagnostic {
    pub fn new(path: impl Into<String>, code: &str, message: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            code: code.into(),
            message: message.into(),
            span: None,
        }
    }

    pub fn with_span(mut self, start: usize, end: usize) -> Self {
        self.span = Some(Span { start, end });
        self
    }
}

/// Names the document may reference, taken from the engine descriptor and the configuration.
#[derive(Debug, Clone, PartialEq)]
pub struct EngineNames {
    pub name: String,
    pub positions: Vec<String>,
    pub properties: Vec<String>,
    pub dates: Vec<String>,
    /// The calendars the configuration registers.
    pub calendars: Vec<String>,
    /// Every type in the configuration, in engine order.
    pub transaction_types: Vec<String>,
    /// The descriptor's `transactionTypes`.
    pub external_transaction_types: Vec<String>,
    /// The configuration's internal types, which change positions but are never journalled.
    pub internal_transaction_types: Vec<String>,
    pub modes: Vec<Mode>,
    pub instalments: bool,
}

impl EngineNames {
    pub fn new(configuration: &Value, descriptor: &Value) -> Self {
        fn items(value: &Value) -> impl Iterator<Item = &Value> {
            value.as_array().into_iter().flatten()
        }
        fn strings(value: &Value) -> Vec<String> {
            items(value)
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        }
        Self {
            name: descriptor["name"].as_str().unwrap_or_default().into(),
            positions: strings(&descriptor["positions"]),
            properties: strings(&descriptor["properties"]),
            dates: strings(&descriptor["dates"]),
            calendars: strings(&descriptor["calendars"]),
            transaction_types: items(&configuration["transaction_types"])
                .filter_map(|kind| kind["name"].as_str())
                .map(String::from)
                .collect(),
            external_transaction_types: strings(&descriptor["transactionTypes"]),
            internal_transaction_types: items(&configuration["transaction_types"])
                .filter(|kind| kind["internal"] == true)
                .filter_map(|kind| kind["name"].as_str())
                .map(String::from)
                .collect(),
            modes: items(&descriptor["modes"])
                .filter_map(|mode| Mode::deserialize(mode).ok())
                .collect(),
            instalments: descriptor["capabilities"]["instalments"] == true,
        }
    }
}

/// A plain decimal: an optional sign, digits and an optional fraction, all of
/// it representable. `Decimal`'s own parsing also takes digit separators and
/// rounds surplus digits.
fn parse_decimal(value: &str) -> Option<Decimal> {
    let digits = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    let unsigned = value.strip_prefix(['+', '-']).unwrap_or(value);
    let plain = match unsigned.split_once('.') {
        Some((whole, fraction)) => digits(whole) && digits(fraction),
        None => digits(unsigned),
    };
    if !plain {
        return None;
    }
    Decimal::from_str_exact(value).ok()
}

/// Only the YYYY-MM-DD form; jiff also reads longer ISO 8601 strings.
fn parse_date(value: &str) -> Option<jiff::civil::Date> {
    value
        .parse::<jiff::civil::Date>()
        .ok()
        .filter(|date| date.to_string() == value)
}

/// Appends one reference token to a JSON Pointer.
fn pointer(base: &str, key: &str) -> String {
    format!("{base}/{}", key.replace('~', "~0").replace('/', "~1"))
}

/// Rust port of the UI's `displayModelName`: "interestAccrued" becomes
/// "Interest Accrued" and "end_date" becomes "End date".
pub fn display_name(name: &str) -> String {
    let mut words = String::with_capacity(name.len());
    let mut previous = None;
    for letter in name.chars() {
        if letter.is_ascii_uppercase()
            && previous.is_some_and(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        {
            words.push(' ');
        }
        words.push(if letter == '_' { ' ' } else { letter });
        previous = Some(letter);
    }
    let mut letters = words.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => words,
    }
}
