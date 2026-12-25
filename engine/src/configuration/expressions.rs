//! Checks one expression in the scope of a draft Account Type.

use crate::configuration::lexer;
use crate::presentation::Diagnostic;
use std::cell::{OnceCell, RefCell};
use std::rc::Rc;
use transaction_rules::{
    AccountCore, AccountType, AccountTypeRuntime, Date, Environment, OpenParams, Value,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Place {
    ScheduleInterval,
    ScheduleStart,
    ScheduleEnd,
    ScheduleRepeats,
    ScheduledAmount,
    TriggeredAmount,
    Validation,
    Constraint,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ValueType {
    Number,
    WholeNumber,
    Bool,
    Date,
    Period,
    String,
}

impl Place {
    pub fn expects(self) -> ValueType {
        match self {
            Place::ScheduleInterval | Place::ScheduleRepeats => ValueType::WholeNumber,
            Place::ScheduleStart | Place::ScheduleEnd => ValueType::Date,
            Place::ScheduledAmount | Place::TriggeredAmount => ValueType::Number,
            Place::Validation | Place::Constraint => ValueType::Bool,
        }
    }

    pub fn allows_transaction_amount(self) -> bool {
        matches!(self, Place::TriggeredAmount | Place::Validation)
    }
}

impl ValueType {
    fn words(self) -> &'static str {
        match self {
            ValueType::Number => "number",
            ValueType::WholeNumber => "whole number",
            ValueType::Bool => "true/false value",
            ValueType::Date => "date",
            ValueType::Period => "period",
            ValueType::String => "text",
        }
    }
}

/// Inputs the type of an expression is judged on: a start date, the first property's
/// value and the first date's distance from the start. Zero alone hides `x / 12`;
/// the others are small, prime, large and month-end or leap-day values, and one
/// falls on an even day of the month, as the rest are all on odd days.
const SAMPLES: [(i16, i8, i8, i64, i64); 6] = [
    (2027, 1, 1, 0, 0),
    (2027, 1, 1, 1, 1),
    (2027, 1, 31, 7, 31),
    (2028, 2, 29, 13, 365),
    (2027, 12, 31, 1_000_003, 10_007),
    (2027, 6, 30, 100, 1_000),
];

/// Compiles in the scope of a product's names and rates. Built once per configuration.
pub struct Scope {
    env: Environment<AccountCore>,
    runtime: AccountTypeRuntime,
    sample: OnceCell<Vec<(Date, transaction_rules::ForecastAccount)>>,
}

impl Scope {
    pub fn new(product: &AccountType) -> Result<Scope, String> {
        let skeleton = AccountType {
            name: product.name.clone(),
            positions: product.positions.clone(),
            properties: product.properties.clone(),
            dates: product.dates.clone(),
            named_formulas: product.named_formulas.clone(),
            rates: product.rates.clone(),
            instalment: None,
            ..Default::default()
        };
        let captured: Rc<RefCell<Option<Environment<AccountCore>>>> = Rc::default();
        let slot = captured.clone();
        let runtime = crate::accounts::with_extensions(AccountTypeRuntime::builder(skeleton))
            .environment(move |env| *slot.borrow_mut() = Some(env.clone()))
            .build()
            .map_err(|e| e.message().into_owned())?;
        let env = captured
            .borrow_mut()
            .take()
            .ok_or("the expression environment was not captured")?;
        Ok(Scope {
            env,
            runtime,
            sample: OnceCell::new(),
        })
    }

    /// An account for each of `SAMPLES` that opens, with its start date.
    /// Each further property and date is moved on from the first so they differ.
    fn samples(&self) -> &[(Date, transaction_rules::ForecastAccount)] {
        self.sample.get_or_init(|| {
            let product = self.runtime.product();
            SAMPLES
                .iter()
                .filter_map(|&(year, month, day, base, offset)| {
                    let start = Date::constant(year, month, day);
                    // The first sample stays all zero.
                    let zero = base == 0 && offset == 0;
                    let mut params = OpenParams::new(start);
                    for (i, name) in (0_i64..).zip(&product.properties) {
                        let value = if zero { 0 } else { base + i };
                        params = params.with_property(name, rust_decimal::Decimal::from(value));
                    }
                    for (i, name) in (1_i64..).zip(&product.dates) {
                        let days = jiff::Span::new().try_days(offset * i).ok()?;
                        params = params.with_date(name, start.checked_add(days).ok()?);
                    }
                    Some((start, self.runtime.open(params).ok()?))
                })
                .collect()
        })
    }

    /// Problems with `source` at `place`; empty when valid.
    pub fn check(&self, source: &str, place: Place, path: &str) -> Vec<Diagnostic> {
        let whole = (0, source.len());
        if source.trim().is_empty() {
            return vec![Diagnostic::new(path, "required", "Enter an expression.")];
        }
        let invalid = |message: &str, (start, end): (usize, usize)| {
            vec![Diagnostic::new(path, "expression_invalid", message).with_span(start, end)]
        };
        if let Err(error) = self.env.compile(source) {
            let message = error.message();
            return invalid(message, error_span(source, message).unwrap_or(whole));
        }
        let amount = lexer::find_path(source, "transaction.amount");
        if let Some(span) = amount {
            if !place.allows_transaction_amount() {
                return invalid(
                    "transaction.amount is only available in triggered amounts and validations.",
                    span,
                );
            }
        }
        let expected = place.expects();
        // The runtime cannot be given a transaction when evaluating ad hoc, so
        // stand in a sample amount for `transaction.amount` to judge the type.
        let mut sampled = source.to_string();
        while let Some((start, end)) = lexer::find_path(&sampled, "transaction.amount") {
            sampled.replace_range(start..end, "(100)");
        }
        match self
            .types_of(&sampled)
            .find(|actual| !compatible(*actual, expected))
        {
            Some(actual) => vec![
                Diagnostic::new(
                    path,
                    "expression_type",
                    format!(
                        "This gives a {}; a {} is needed here.",
                        actual.words(),
                        expected.words()
                    ),
                )
                .with_span(whole.0, whole.1),
            ],
            None => Vec::new(),
        }
    }

    /// The type to show for `source` in `place`. A sample value being whole says
    /// nothing about the expression, so numbers are reported as `number` unless
    /// the place needs a whole number.
    pub fn reported_type(&self, source: &str, place: Place) -> Option<ValueType> {
        let kind = self.type_of(source)?;
        let whole_place = place.expects() == ValueType::WholeNumber;
        Some(if kind == ValueType::WholeNumber && !whole_place {
            ValueType::Number
        } else {
            kind
        })
    }

    /// The type `source` evaluates to on a sample account, when that can be found.
    pub fn type_of(&self, source: &str) -> Option<ValueType> {
        self.types_of(source).next()
    }

    /// The types `source` evaluates to, one per sample account it can be evaluated on.
    fn types_of<'a>(&'a self, source: &'a str) -> impl Iterator<Item = ValueType> + 'a {
        self.samples().iter().filter_map(move |(start, account)| {
            let value = self.runtime.evaluate(account, source, *start).ok()?;
            Some(match value {
                Value::Num(n) if n.fract().is_zero() => ValueType::WholeNumber,
                Value::Num(_) => ValueType::Number,
                Value::Bool(_) => ValueType::Bool,
                Value::Date(_) => ValueType::Date,
                Value::Period { .. } => ValueType::Period,
                Value::Str(_) => ValueType::String,
                _ => return None,
            })
        })
    }
}

fn compatible(actual: ValueType, expected: ValueType) -> bool {
    // A fractional number is its own type, so only whole numbers can stand in for a number.
    actual == expected || (actual == ValueType::WholeNumber && expected == ValueType::Number)
}

/// Where in `source` the safe-expr `message` points.
fn error_span(source: &str, message: &str) -> Option<(usize, usize)> {
    if let Some(rest) = message.strip_prefix("syntax error at ") {
        let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
        return digits.parse().ok().map(|n| lexer::token_at(source, n));
    }
    let named = [
        "unknown variable '",
        "unknown function '",
        "unknown method '",
    ]
    .iter()
    .any(|p| message.starts_with(p))
        || message.contains("cannot be indexed")
        || message.contains("must be indexed")
        || message.contains("does not accept");
    if !named {
        return None;
    }
    let start = message.find('\'')? + 1;
    let end = start + message[start..].find('\'')?;
    lexer::find_path(source, &message[start..end])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::configuration::vocabulary::{FUNCTIONS, vocabulary};

    fn mortgage() -> AccountType {
        serde_json::from_str(include_str!("../../fixtures/mortgage.json")).unwrap()
    }

    #[test]
    fn the_mortgage_interest_formula_is_valid() {
        let scope = Scope::new(&mortgage()).unwrap();
        let src = "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365";
        assert!(scope.check(src, Place::ScheduledAmount, "/x").is_empty());
        assert_eq!(
            scope.type_of("account.start_date + months(1)"),
            Some(ValueType::Date)
        );
    }

    #[test]
    fn a_numeric_amount_is_reported_as_a_number_not_a_whole_number() {
        let scope = Scope::new(&mortgage()).unwrap();
        let src = "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365";
        assert_eq!(
            scope.reported_type(src, Place::ScheduledAmount),
            Some(ValueType::Number)
        );
        assert_eq!(
            scope.reported_type("2", Place::ScheduleInterval),
            Some(ValueType::WholeNumber)
        );
    }

    #[test]
    fn transaction_amount_is_type_checked_with_a_sample() {
        let scope = Scope::new(&mortgage()).unwrap();
        let found = scope.check("transaction.amount", Place::Validation, "/v");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].code, "expression_type");
        assert!(
            scope
                .check("transaction.amount > 0", Place::Validation, "/v")
                .is_empty()
        );
        assert!(
            scope
                .check("transaction.amount * 2", Place::TriggeredAmount, "/v")
                .is_empty()
        );
    }

    #[test]
    fn a_syntax_error_points_at_its_token() {
        let scope = Scope::new(&mortgage()).unwrap();
        let src = "account.principal * (1 + 2";
        let found = scope.check(
            src,
            Place::ScheduledAmount,
            "/configuration/scheduled_transactions/0/amount_expression",
        );
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].code, "expression_invalid");
        assert_eq!(
            found[0].path,
            "/configuration/scheduled_transactions/0/amount_expression"
        );
        assert!(found[0].span.is_some());
    }

    #[test]
    fn an_unknown_name_is_spanned() {
        let scope = Scope::new(&mortgage()).unwrap();
        let found = scope.check("account.principl * 2", Place::ScheduledAmount, "/p");
        let span = found[0].span.unwrap();
        assert_eq!((span.start, span.end), (0, 16));
        assert!(found[0].message.contains("account.principl"));
    }

    #[test]
    fn types_and_transaction_amount_follow_the_place() {
        let scope = Scope::new(&mortgage()).unwrap();
        assert_eq!(
            scope.check("account.start_date", Place::ScheduledAmount, "/p")[0].code,
            "expression_type"
        );
        assert!(
            scope
                .check("account.start_date + months(1)", Place::ScheduleStart, "/p")
                .is_empty()
        );
        assert!(scope.check("1", Place::ScheduleInterval, "/p").is_empty());
        assert_eq!(
            scope.check("1.5", Place::ScheduleInterval, "/p")[0].code,
            "expression_type"
        );
        assert_eq!(
            scope.check("transaction.amount", Place::ScheduledAmount, "/p")[0].code,
            "expression_invalid"
        );
        assert!(
            scope
                .check("transaction.amount * 2", Place::TriggeredAmount, "/p")
                .is_empty()
        );
        assert_eq!(
            scope.check("  ", Place::Constraint, "/p")[0].code,
            "required"
        );
    }

    #[test]
    fn every_listed_function_exists_with_its_arity() {
        let scope = Scope::new(&mortgage()).unwrap();
        for f in FUNCTIONS {
            // Formulas are type-checked when compiled, so a date needs a date.
            let args: Vec<&str> = f
                .parameters
                .iter()
                .map(|name| match *name {
                    "date" | "from" | "to" => "account.start_date",
                    _ => "1",
                })
                .collect();
            let args = args.join(", ");
            let diags = scope.check(
                &format!("{}({})", f.name, args),
                Place::ScheduledAmount,
                "/p",
            );
            assert!(
                diags.iter().all(|d| d.code != "expression_invalid"),
                "{} {:?}",
                f.name,
                diags
            );
        }
    }

    #[test]
    fn the_vocabulary_lists_names_and_rates() {
        let v = vocabulary(&mortgage());
        assert!(v.account.iter().any(|t| t.insert == "account.principal"));
        assert!(
            v.rates
                .iter()
                .any(|t| t.insert == "accountType.interest.get_rate(date, amount)")
        );
        assert!(v.functions.iter().any(|t| t.insert == "months(n)"));
        assert_eq!(
            v.variables[1].places,
            Some(vec![Place::TriggeredAmount, Place::Validation])
        );
    }

    #[test]
    fn a_whole_number_setting_is_judged_beyond_the_all_zero_sample() {
        let scope = Scope::new(&mortgage()).unwrap();
        let property = &mortgage().properties[0];
        let date = &mortgage().dates[0];
        for source in [
            format!("account.{property} / 12"),
            format!("12 / (account.{property} + 1)"),
            format!("account.{property} > 12 ? account.{property} / 12 : 1"),
            format!("days_between(account.start_date, account.{date}) / 30"),
            "day(account.start_date) / 2 + 0.5".to_string(),
        ] {
            for place in [Place::ScheduleInterval, Place::ScheduleRepeats] {
                let found = scope.check(&source, place, "/p");
                assert_eq!(
                    found.first().map(|d| d.code.as_str()),
                    Some("expression_type"),
                    "{source}: {found:?}"
                );
            }
        }
    }

    #[test]
    fn whole_results_on_every_sample_are_accepted() {
        let scope = Scope::new(&mortgage()).unwrap();
        let property = &mortgage().properties[0];
        for source in [
            format!("account.{property} * 12"),
            format!("floor(account.{property} / 12)"),
            format!("max(1, account.{property})"),
        ] {
            assert!(
                scope
                    .check(&source, Place::ScheduleRepeats, "/p")
                    .is_empty(),
                "{source}"
            );
        }
    }
}
