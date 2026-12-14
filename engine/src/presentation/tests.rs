use super::*;
use serde_json::{Value, json};

const MORTGAGE: &str = include_str!("../../fixtures/mortgage.presentation.json");
const SAVINGS: &str = include_str!("../../fixtures/tiered-savings.presentation.json");

#[test]
fn bundled_documents_parse() {
    let m: Presentation = serde_json::from_str(MORTGAGE).unwrap();
    assert_eq!(m.presentation_version, 1);
    assert_eq!(m.opening.as_ref().unwrap().steps.len(), 1);
    let s: Presentation = serde_json::from_str(SAVINGS).unwrap();
    assert!(s.opening.as_ref().unwrap().opening_transaction.is_some());
}

#[test]
fn bundled_documents_serialize_as_authored() {
    for text in [MORTGAGE, SAVINGS] {
        let authored: Value = serde_json::from_str(text).unwrap();
        let document: Presentation = serde_json::from_value(authored.clone()).unwrap();
        assert_eq!(serde_json::to_value(&document).unwrap(), authored);
    }
}

#[test]
fn unknown_keys_are_rejected() {
    let doc =
        json!({ "presentation_version": 1, "positions": { "balance": { "lable": "Balance" } } });
    assert!(serde_json::from_value::<Presentation>(doc).is_err());
    let source = json!({ "source": "fixed", "value": "0", "extra": 1 });
    assert!(serde_json::from_value::<Source>(source).is_err());
    let opened_on = json!({ "source": "opened_on", "extra": 1 });
    assert!(serde_json::from_value::<Source>(opened_on).is_err());
    let step = json!({ "kind": "advance", "to": { "source": "opened_on" }, "extra": 1 });
    assert!(serde_json::from_value::<Step>(step).is_err());
}

#[test]
fn authored_fields_cannot_set_modes() {
    let field = json!({ "id": "a", "label": "A", "type": "decimal", "modes": ["live"] });
    assert!(serde_json::from_value::<Field>(field).is_err());
}

#[test]
fn diagnostics_serialize_path_code_and_message() {
    let diagnostic = Diagnostic::new("/opening", "invalid_shape", "Not an object.");
    assert_eq!(
        serde_json::to_value(diagnostic).unwrap(),
        json!({ "path": "/opening", "code": "invalid_shape", "message": "Not an object." })
    );
}

#[test]
fn display_names_match_the_typescript_helper() {
    assert_eq!(display_name("interestAccrued"), "Interest Accrued");
    assert_eq!(display_name("end_date"), "End date");
    assert_eq!(display_name("interest_capitalized"), "Interest capitalized");
    assert_eq!(display_name("balance"), "Balance");
    assert_eq!(display_name("tier2Rate"), "Tier2 Rate");
    assert_eq!(display_name(""), "");
}

pub(crate) fn mortgage_names() -> EngineNames {
    names(include_str!("../../fixtures/mortgage.json"))
}

pub(crate) fn savings_names() -> EngineNames {
    names(include_str!("../../fixtures/tiered-savings-v2.json"))
}

fn names(configuration: &str) -> EngineNames {
    let configuration: Value = serde_json::from_str(configuration).unwrap();
    let descriptor = crate::engine_call(
        json!({ "operation": "describe_account_type", "configuration": configuration }),
    )
    .unwrap();
    EngineNames::new(&configuration, &descriptor)
}

#[test]
fn engine_names_come_from_descriptor_and_configuration() {
    let m = mortgage_names();
    assert_eq!(m.name, "mortgage");
    assert_eq!(
        m.positions,
        ["principal", "accrued", "interest_capitalized"]
    );
    assert_eq!(m.properties, ["advance", "payment"]);
    assert_eq!(m.dates, ["end_date"]);
    assert_eq!(
        m.transaction_types,
        [
            "interestAccrued",
            "interestCapitalized",
            "redemption",
            "advance"
        ]
    );
    assert!(m.external_transaction_types.is_empty());
    assert_eq!(m.modes, [Mode::Forecast]);
    assert!(m.instalments);
    let s = savings_names();
    assert_eq!(s.external_transaction_types, ["deposit", "withdrawal"]);
    assert_eq!(s.modes, [Mode::Live, Mode::Forecast]);
    assert!(!s.instalments);
}
