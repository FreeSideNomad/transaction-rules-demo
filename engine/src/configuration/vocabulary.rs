//! The expression vocabulary of an Account Type, for an editor palette.

use super::expressions::Place;
use transaction_rules::AccountType;

#[derive(Debug, serde::Serialize)]
pub struct FunctionDoc {
    pub name: &'static str,
    pub parameters: &'static [&'static str],
    pub returns: &'static str,
    pub description: &'static str,
}

const fn f(
    name: &'static str,
    parameters: &'static [&'static str],
    returns: &'static str,
    description: &'static str,
) -> FunctionDoc {
    FunctionDoc {
        name,
        parameters,
        returns,
        description,
    }
}

pub const FUNCTIONS: &[FunctionDoc] = &[
    f("abs", &["x"], "number", "Absolute value."),
    f(
        "floor",
        &["x"],
        "number",
        "Largest whole number not above x.",
    ),
    f(
        "ceil",
        &["x"],
        "number",
        "Smallest whole number not below x.",
    ),
    f("trunc", &["x"], "number", "x without its fraction."),
    f("sqrt", &["x"], "number", "Square root."),
    f("exp", &["x"], "number", "e raised to x."),
    f("ln", &["x"], "number", "Natural logarithm."),
    f("log10", &["x"], "number", "Base 10 logarithm."),
    f("min", &["a", "b"], "number", "The smallest of the numbers."),
    f("max", &["a", "b"], "number", "The largest of the numbers."),
    f("pow", &["x", "y"], "number", "x raised to the power y."),
    f(
        "round",
        &["x", "places"],
        "number",
        "Rounds x to a number of decimal places.",
    ),
    f(
        "date",
        &["year", "month", "day"],
        "date",
        "A date from its parts.",
    ),
    f("days", &["n"], "period", "A period of n days."),
    f("months", &["n"], "period", "A period of n months."),
    f("years", &["n"], "period", "A period of n years."),
    f(
        "add_months",
        &["date", "n"],
        "date",
        "A date n months later, clamped to month end.",
    ),
    f("year", &["date"], "number", "The year of a date."),
    f(
        "month",
        &["date"],
        "number",
        "The month of a date, 1 to 12.",
    ),
    f(
        "day",
        &["date"],
        "number",
        "The day of the month of a date.",
    ),
    f(
        "days_in_month",
        &["date"],
        "number",
        "The number of days in the month of a date.",
    ),
    f(
        "days_in_year",
        &["date"],
        "number",
        "The number of days in the year of a date.",
    ),
    f(
        "start_of_month",
        &["date"],
        "date",
        "The first day of the month of a date.",
    ),
    f(
        "end_of_month",
        &["date"],
        "date",
        "The last day of the month of a date.",
    ),
    f(
        "days_between",
        &["from", "to"],
        "number",
        "The days from one date to another.",
    ),
];

#[derive(Debug, serde::Serialize)]
pub struct PaletteItem {
    pub insert: String,
    pub label: String,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub places: Option<Vec<Place>>,
}

#[derive(Debug, serde::Serialize)]
pub struct Vocabulary {
    pub variables: Vec<PaletteItem>,
    pub account: Vec<PaletteItem>,
    pub rates: Vec<PaletteItem>,
    pub functions: Vec<PaletteItem>,
    pub operators: Vec<String>,
}

fn item(text: String, detail: &str, places: Option<Vec<Place>>) -> PaletteItem {
    PaletteItem {
        insert: text.clone(),
        label: text,
        detail: detail.into(),
        places,
    }
}

pub fn vocabulary(product: &AccountType) -> Vocabulary {
    let mut variables = vec![
        item("value_date".into(), "The day being processed", None),
        item(
            "transaction.amount".into(),
            "The amount of the transaction being processed",
            Some(vec![Place::TriggeredAmount, Place::Validation]),
        ),
    ];
    for (name, detail) in crate::accounts::EXTENSION_FIELDS {
        variables.push(item((*name).into(), detail, None));
    }
    let mut account = Vec::new();
    for (names, kind) in [
        (&product.positions, "position"),
        (&product.properties, "property"),
        (&product.dates, "date"),
    ] {
        for name in names {
            account.push(item(format!("account.{name}"), kind, None));
        }
    }
    if !account.iter().any(|i| i.insert == "account.start_date") {
        account.push(item("account.start_date".into(), "opening date", None));
    }
    let mut rates = Vec::new();
    for rate in &product.rates {
        let r = &rate.name;
        for (call, detail) in [
            ("get_rate(date, amount)", "The rate for an amount on a date"),
            (
                "get_fee(date, from, to)",
                "The fee between two amounts on a date",
            ),
            (
                "get_daily_fee(users, date)",
                "The daily fee for a number of users",
            ),
        ] {
            rates.push(item(format!("accountType.{r}.{call}"), detail, None));
        }
    }
    let functions = FUNCTIONS
        .iter()
        .map(|d| {
            let text = format!("{}({})", d.name, d.parameters.join(", "));
            item(
                text,
                &format!("{} Returns a {}.", d.description, d.returns),
                None,
            )
        })
        .collect();
    let operators = "( ) + - * / % ^ == != < <= > >= && || ! ? :"
        .split(' ')
        .map(String::from)
        .collect();
    Vocabulary {
        variables,
        account,
        rates,
        functions,
        operators,
    }
}

#[cfg(test)]
mod start_date_tests {
    use super::*;

    #[test]
    fn start_date_is_listed_once_even_when_a_product_date_has_that_name() {
        let mut json: serde_json::Value =
            serde_json::from_str(include_str!("../../fixtures/mortgage.json")).unwrap();
        json["dates"] = serde_json::json!(["start_date"]);
        let product: AccountType = serde_json::from_value(json).unwrap();
        let count = vocabulary(&product)
            .account
            .iter()
            .filter(|i| i.insert == "account.start_date")
            .count();
        assert_eq!(count, 1);
    }
}

#[cfg(test)]
mod extension_tests {
    use super::*;
    use crate::accounts::EXTENSION_FIELDS;
    use crate::configuration::expressions::{Place, Scope};

    fn mortgage() -> AccountType {
        serde_json::from_str(include_str!("../../fixtures/mortgage.json")).unwrap()
    }

    #[test]
    fn extension_fields_are_offered_as_variables() {
        let item = vocabulary(&mortgage())
            .variables
            .into_iter()
            .find(|i| i.insert == "customer.loyalty_boost")
            .expect("customer.loyalty_boost is in the palette");
        assert!(item.places.is_none());
        // Every Account Type's runtime registers the namespace, so the palette offers it
        // everywhere, and says what using it asks of the accounts.
        assert!(item.detail.contains("every account must then be opened with"));
    }

    #[test]
    fn every_extension_field_compiles_in_scope() {
        let scope = Scope::new(&mortgage()).unwrap();
        for (name, _) in EXTENSION_FIELDS {
            let found = scope.check(name, Place::ScheduledAmount, "p");
            assert!(
                found.iter().all(|d| d.code != "expression_invalid"),
                "{name} does not compile: {found:?}"
            );
        }
    }
}
