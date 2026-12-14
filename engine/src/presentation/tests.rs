use super::validate::validate;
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

fn codes(doc: Value, names: &EngineNames) -> Vec<(String, String)> {
    validate(&doc, names)
        .unwrap_err()
        .into_iter()
        .map(|d| (d.path, d.code))
        .collect()
}

fn pair(path: &str, code: &str) -> (String, String) {
    (path.into(), code.into())
}

/// A version 1 document holding the given sections.
fn document(mut sections: Value) -> Value {
    sections["presentation_version"] = json!(1);
    sections
}

#[track_caller]
fn assert_found(found: &[(String, String)], code: &str, paths: &[&str]) {
    for path in paths {
        assert!(found.contains(&pair(path, code)), "{path} {found:?}");
    }
}

#[test]
fn bundled_documents_validate() {
    validate(&serde_json::from_str(MORTGAGE).unwrap(), &mortgage_names()).unwrap();
    validate(&serde_json::from_str(SAVINGS).unwrap(), &savings_names()).unwrap();
}

#[test]
fn version_is_required() {
    for doc in [
        json!({}),
        json!({ "presentation_version": 2 }),
        json!({ "presentation_version": "1" }),
        json!({ "presentation_version": null }),
        json!([1]),
    ] {
        assert_eq!(
            codes(doc, &savings_names()),
            [pair("/presentation_version", "unsupported_version")]
        );
    }
}

#[test]
fn shape_errors_carry_a_pointer() {
    for (sections, path) in [
        (
            json!({ "positions": { "balance": { "lable": "B" } } }),
            "/positions/balance/lable",
        ),
        (json!({ "positons": {} }), "/positons"),
        (
            json!({ "positions": { "a/b~c": { "label": 1 } } }),
            "/positions/a~1b~0c/label",
        ),
        (
            json!({ "opening": { "fields": [{ "id": "a", "label": "A", "type": "text" }] } }),
            "/opening/fields/0/type",
        ),
        (
            json!({ "opening": { "properties": { "margin": { "source": "fixed", "value": "0", "extra": 1 } } } }),
            "/opening/properties/margin/extra",
        ),
        // Tagged enums are buffered, so the pointer stops at the outer source.
        (
            json!({ "opening": { "dates": { "d": { "source": "date_offset", "from": { "source": "opened_on", "extra": 1 } } } } }),
            "/opening/dates/d",
        ),
    ] {
        assert_eq!(
            codes(document(sections), &savings_names()),
            [pair(path, "invalid_shape")]
        );
    }
}

#[test]
fn transaction_type_shape_errors_are_readable() {
    let doc = document(
        json!({ "opening": { "opening_transaction": { "transaction_type": 1, "amount": { "source": "fixed", "value": "1" } } } }),
    );
    let found = validate(&doc, &savings_names()).unwrap_err();
    assert_eq!(
        found[0].path,
        "/opening/opening_transaction/transaction_type"
    );
    assert_eq!(found[0].code, "invalid_shape");
    assert!(!found[0].message.contains("untagged"), "{found:?}");
}

#[test]
fn wrong_json_types_that_serde_accepts_are_rejected() {
    for (sections, path) in [
        (json!({ "account_type": null }), "/account_type"),
        (
            json!({ "positions": { "balance": { "label": null } } }),
            "/positions/balance/label",
        ),
        (json!({ "account_type": [] }), "/account_type"),
        (json!({ "account_type": ["Savings"] }), "/account_type"),
        (json!({ "ledger": [] }), "/ledger"),
        (
            json!({ "opening": { "properties": { "margin": ["fixed", "0"] } } }),
            "/opening/properties/margin",
        ),
        (
            json!({ "opening": { "properties": { "margin": { "source": 1, "value": "0" } } } }),
            "/opening/properties/margin/source",
        ),
        (
            json!({ "opening": { "modes": [{ "live": null }] } }),
            "/opening/modes/0/live",
        ),
    ] {
        let found = codes(document(sections), &savings_names());
        assert_eq!(found, [pair(path, "invalid_shape")]);
    }
}

#[test]
fn unknown_names_are_reported_together() {
    let found = codes(
        document(json!({
            "positions": { "balanse": { "label": "B" } },
            "transaction_types": { "refund": { "label": "R" } },
            "opening": {
                "properties": { "advanse": { "source": "fixed", "value": "x" } },
                "dates": { "start": { "source": "opened_on" } }
            }
        })),
        &mortgage_names(),
    );
    assert_eq!(
        found,
        [
            pair("/positions/balanse", "unknown_position"),
            pair("/transaction_types/refund", "unknown_transaction_type"),
            pair("/opening/properties/advanse", "unknown_property"),
            pair("/opening/dates/start", "unknown_date"),
        ]
    );
}

#[test]
fn messages_name_the_engine_type() {
    let doc = document(json!({ "properties": { "advanse": {} } }));
    let found = validate(&doc, &mortgage_names()).unwrap_err();
    assert_eq!(found[0].message, "advanse is not a property of mortgage.");
}

#[test]
fn field_rules() {
    let field = |id: &str| json!({ "id": id, "label": "L", "type": "decimal" });
    let found = codes(
        document(json!({ "opening": {
            "fields": [field("a"), field("a"), field("property:x"), field("unused"),
                       { "id": "c", "label": "C", "type": "choice" }],
            "layout": [{ "fields": ["a", "missing"] }, { "fields": ["a"] }],
            "properties": { "margin": { "source": "field", "field": "a" } },
            "opening_transaction": {
                "transaction_type": { "source": "field", "field": "c" },
                "amount": { "source": "field", "field": "property:x" }
            }
        } })),
        &savings_names(),
    );
    assert_found(
        &found,
        "invalid_field",
        &[
            "/opening/fields/1/id",
            "/opening/fields/2/id",
            "/opening/fields/3",
            "/opening/fields/4/options",
            "/opening/layout/0/fields/1",
            "/opening/layout/1/fields/0",
        ],
    );
    assert_eq!(found.len(), 6, "{found:?}");
}

#[test]
fn fields_used_only_inside_nested_sources_count_as_used() {
    let field = |id: &str, kind: &str| json!({ "id": id, "label": "L", "type": kind });
    let source = |id: &str| json!({ "source": "field", "field": id });
    validate(
        &document(json!({ "opening": {
            "fields": [field("start", "date"), field("y", "integer"), field("m", "integer"),
                       field("d", "integer"), field("p", "integer")],
            "properties": { "advance": { "source": "percent", "of": source("p") } },
            "dates": { "end_date": { "source": "date_offset", "from": source("start"),
                "years": source("y"), "months": source("m"), "days": source("d") } }
        } })),
        &mortgage_names(),
    )
    .unwrap();
}

#[test]
fn source_rules() {
    let found = codes(
        document(json!({ "opening": {
            "fields": [{ "id": "d", "label": "D", "type": "date" }],
            "properties": {
                "advance": { "source": "field", "field": "d" },
                "payment": { "source": "field", "field": "nope" }
            },
            "dates": { "end_date": { "source": "fixed", "value": "12" } }
        } })),
        &mortgage_names(),
    );
    assert_found(
        &found,
        "invalid_source",
        &[
            "/opening/properties/advance",
            "/opening/properties/payment/field",
            "/opening/dates/end_date",
        ],
    );
}

#[test]
fn source_kinds_are_checked_recursively() {
    let fixed = |value: &str| json!({ "source": "fixed", "value": value });
    let found = codes(
        document(json!({ "opening": {
            "properties": {
                "advance": { "source": "opened_on" },
                "payment": { "source": "percent", "of": fixed("x") }
            },
            "dates": { "end_date": { "source": "date_offset", "from": fixed("2026-01-01T10:00"),
                "years": fixed("1.5"), "months": { "source": "opened_on" },
                "days": { "source": "percent", "of": fixed("1") } } },
            "steps": [{ "kind": "solve", "from": fixed("soon"), "adjust_final": true }]
        } })),
        &mortgage_names(),
    );
    assert_found(
        &found,
        "invalid_source",
        &[
            "/opening/properties/advance",
            "/opening/properties/payment/of",
            "/opening/dates/end_date/from",
            "/opening/dates/end_date/years",
            "/opening/dates/end_date/months",
            "/opening/dates/end_date/days",
            "/opening/steps/0/from",
        ],
    );
    assert_eq!(found.len(), 7, "{found:?}");
}

#[test]
fn opening_transaction_sources() {
    let choice = |options: Value| {
        document(json!({ "opening": {
            "fields": [{ "id": "c", "label": "C", "type": "choice", "options": options }],
            "opening_transaction": {
                "transaction_type": { "source": "field", "field": "c" },
                "amount": { "source": "fixed", "value": "1" }
            }
        } }))
    };
    let option = |value: &str| json!({ "value": value, "label": "L" });
    validate(&choice(json!([option("deposit")])), &savings_names()).unwrap();
    assert_eq!(
        codes(
            choice(json!([option("deposit"), option("daily_interest")])),
            &savings_names()
        ),
        [pair(
            "/opening/fields/0/options/1",
            "transaction_not_external"
        )]
    );

    let typed = |transaction_type: Value| {
        document(json!({ "opening": {
            "fields": [{ "id": "n", "label": "N", "type": "decimal" }],
            "opening_transaction": {
                "transaction_type": transaction_type,
                "amount": { "source": "field", "field": "n" }
            }
        } }))
    };
    let path = "/opening/opening_transaction/transaction_type";
    for (source, at) in [
        (json!({ "source": "field", "field": "n" }), path.to_string()),
        (json!({ "source": "opened_on" }), path.to_string()),
        (
            json!({ "source": "field", "field": "nope" }),
            format!("{path}/field"),
        ),
    ] {
        assert_eq!(
            codes(typed(source), &savings_names()),
            [pair(&at, "invalid_source")]
        );
    }
}

#[test]
fn modes_and_actions() {
    let found = codes(
        document(json!({
            "opening": {
                "modes": ["live"],
                "fields": [{ "id": "amt", "label": "A", "type": "decimal" }],
                "opening_transaction": { "transaction_type": "redemption", "amount": { "source": "field", "field": "amt" } },
                "steps": [{ "kind": "advance", "to": { "source": "opened_on" } }]
            },
            "actions": [
                { "id": "p", "kind": "post", "transaction_type": "redemption" },
                { "id": "p", "kind": "solve", "placement": "terms" }
            ]
        })),
        &mortgage_names(),
    );
    assert_found(&found, "mode_unavailable", &["/opening/modes/0"]);
    assert_found(
        &found,
        "transaction_not_external",
        &[
            "/opening/opening_transaction/transaction_type",
            "/actions/0/transaction_type",
        ],
    );
    assert_found(&found, "invalid_action", &["/actions/1/id"]);
    // Live is not available to a mortgage, so nothing that needs it is either.
    assert_found(
        &found,
        "action_unavailable",
        &[
            "/opening/opening_transaction",
            "/opening/steps/0",
            "/actions/0",
            "/actions/1",
        ],
    );
}

#[test]
fn modes_must_not_be_empty() {
    assert_eq!(
        codes(
            document(json!({ "opening": { "modes": [] } })),
            &savings_names()
        ),
        [pair("/opening/modes", "mode_unavailable")]
    );
}

#[test]
fn action_kinds_follow_the_offered_modes() {
    let actions = json!([
        { "id": "a", "kind": "post" }, { "id": "b", "kind": "advance" },
        { "id": "c", "kind": "property" }, { "id": "d", "kind": "forecast" },
        { "id": "e", "kind": "solve" }, { "id": "f", "kind": "override" }
    ]);
    for (mode, unavailable) in [
        ("live", vec!["/actions/3", "/actions/4"]),
        (
            "forecast",
            vec!["/actions/0", "/actions/1", "/actions/2", "/actions/4"],
        ),
    ] {
        let found = codes(
            document(json!({ "opening": { "modes": [mode] }, "actions": actions })),
            &savings_names(),
        );
        let expected: Vec<_> = unavailable
            .iter()
            .map(|path| pair(path, "action_unavailable"))
            .collect();
        assert_eq!(found, expected, "{mode}");
    }
}

#[test]
fn action_members() {
    let found = codes(
        document(json!({ "actions": [
            { "id": "a", "kind": "advance", "transaction_type": "deposit", "property": "margin",
              "inputs": { "to": {}, "from": {} } },
            { "id": "b", "kind": "property", "property": "nope", "inputs": { "from": {}, "value": {}, "amount": {} } },
            { "id": "c", "kind": "post", "transaction_type": "deposit", "placement": "footer",
              "inputs": { "amount": {}, "value_date": {}, "to": {} } },
            { "id": "d", "kind": "override", "inputs": { "value": {} } }
        ] })),
        &savings_names(),
    );
    let mut expected = vec![
        pair("/actions/2/placement", "invalid_action"),
        pair("/actions/0/transaction_type", "invalid_action"),
        pair("/actions/0/property", "invalid_action"),
        pair("/actions/0/inputs/from", "invalid_action"),
        pair("/actions/1/property", "unknown_property"),
        pair("/actions/1/inputs/amount", "invalid_action"),
        pair("/actions/2/inputs/to", "invalid_action"),
        pair("/actions/3/inputs/value", "invalid_action"),
    ];
    let mut found = found;
    found.sort();
    expected.sort();
    assert_eq!(found, expected);
}

#[test]
fn solve_needs_instalments() {
    let found = codes(
        document(json!({ "opening": { "steps": [
            { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true }
        ] } })),
        &savings_names(),
    );
    assert_eq!(found, [pair("/opening/steps/0", "action_unavailable")]);
}

#[test]
fn overview_positions_must_exist() {
    let found = codes(
        document(json!({ "overview": {
            "featured_positions": ["balance", "x"],
            "summary_position": "y",
            "chart": { "series": [{ "position": "z" }] }
        } })),
        &savings_names(),
    );
    assert_eq!(
        found,
        [
            pair("/overview/featured_positions/1", "unknown_position"),
            pair("/overview/summary_position", "unknown_position"),
            pair("/overview/chart/series/0/position", "unknown_position"),
        ]
    );
}

#[test]
fn columns_and_values() {
    let found = codes(
        document(json!({
            "opening": {
                "fields": [{ "id": "t", "label": "T", "type": "integer", "min": "5", "max": "1", "default": "2.5" }],
                "properties": { "margin": { "source": "field", "field": "t" } }
            },
            "ledger": { "columns": ["value_date", "running:nope", "colour"] },
            "schedule": { "columns": ["due_date", "interest"] }
        })),
        &savings_names(),
    );
    assert_found(
        &found,
        "invalid_column",
        &[
            "/ledger/columns/1",
            "/ledger/columns/2",
            "/schedule/columns/1",
        ],
    );
    assert_found(
        &found,
        "invalid_value",
        &["/opening/fields/0/max", "/opening/fields/0/default"],
    );
}

#[test]
fn field_values_match_the_field_type() {
    let found = codes(
        document(json!({ "opening": {
            "opened_on_default": "tomorrow",
            "currency": { "default": "usd", "fixed": "EURO" },
            "fields": [
                { "id": "a", "label": "A", "type": "decimal", "fixed": "x", "min": "y", "max": "z" },
                { "id": "b", "label": "B", "type": "date", "default": "2026-02-30",
                  "min": "2026-02-01", "max": "2026-01-01" },
                { "id": "c", "label": "C", "type": "choice", "default": "no", "fixed": "yes",
                  "min": "1", "options": [{ "value": "yes", "label": "Yes" }] }
            ],
            "properties": { "margin": { "source": "field", "field": "a" } },
            "dates": {}
        } })),
        &savings_names(),
    );
    assert_found(
        &found,
        "invalid_value",
        &[
            "/opening/opened_on_default",
            "/opening/currency/default",
            "/opening/currency/fixed",
            "/opening/fields/0/fixed",
            "/opening/fields/0/min",
            "/opening/fields/0/max",
            "/opening/fields/1/default",
            "/opening/fields/1/max",
            "/opening/fields/2/default",
            "/opening/fields/2/min",
        ],
    );
    let values: Vec<_> = found.iter().filter(|d| d.1 == "invalid_value").collect();
    assert_eq!(values.len(), 10, "{found:?}");
}

#[test]
fn valid_field_values_are_accepted() {
    for opened_on_default in ["today", "2026-02-28"] {
        validate(
            &document(json!({ "opening": {
                "opened_on_default": opened_on_default,
                "currency": { "default": "EUR", "fixed": "GBP" },
                "fields": [{ "id": "a", "label": "A", "type": "integer", "default": "2", "min": "2", "max": "2" }],
                "properties": { "margin": { "source": "field", "field": "a" } }
            } })),
            &savings_names(),
        )
        .unwrap();
    }
}
