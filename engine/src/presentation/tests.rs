use super::resolve::resolve;
use super::validate::validate;
use super::*;
use serde_json::{Value, json};

const MORTGAGE: &str = include_str!("../../fixtures/mortgage.presentation.json");
const SAVINGS: &str = include_str!("../../fixtures/tiered-savings.presentation.json");
const CALENDAR: &str = include_str!("../../fixtures/calendar-mortgage.presentation.json");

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
    for text in [MORTGAGE, SAVINGS, CALENDAR] {
        let authored: Value = serde_json::from_str(text).unwrap();
        let document: Presentation = serde_json::from_value(authored.clone()).unwrap();
        assert_eq!(serde_json::to_value(&document).unwrap(), authored);
    }
}

#[test]
fn a_unit_on_a_position_is_read_and_dropped() {
    // Positions are always amounts in the account's currency. A document saved when a position
    // could carry a unit still reads; the unit is not kept, written or shown.
    let doc = json!({ "presentation_version": 1, "positions": {
        "principal": { "label": "Balance", "unit": "currency" },
        "flag": { "label": "Flag", "unit": "number" },
        "odd": { "unit": "furlongs" }
    }, "properties": { "margin": { "unit": "percent" } } });
    let parsed: Presentation = serde_json::from_value(doc).unwrap();
    assert_eq!(
        serde_json::to_value(&parsed).unwrap(),
        json!({ "presentation_version": 1, "positions": {
            "principal": { "label": "Balance" }, "flag": { "label": "Flag" }, "odd": {}
        }, "properties": { "margin": { "unit": "percent" } } })
    );
    let display = resolve(Some(&parsed), &mortgage_names());
    assert!(display.positions.iter().all(|position| position.unit.is_none()));
    // A property keeps its unit, and a misspelt key on a position is still refused.
    assert!(serde_json::from_value::<Presentation>(
        json!({ "presentation_version": 1, "properties": { "margin": { "unit": "furlongs" } } })
    ).is_err());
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
    assert_eq!(m.modes, [Mode::Live, Mode::Forecast]);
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
    validate(&serde_json::from_str(CALENDAR).unwrap(), &calendar_names()).unwrap();
}

#[test]
fn the_calendar_mortgage_document_is_the_mortgage_one_with_a_calendar() {
    let mut expected: Value = serde_json::from_str(MORTGAGE).unwrap();
    expected["account_type"]["label"] = json!("Calendar mortgage");
    expected["opening"]["calendars"] = json!({ "default": ["branch_fixture"] });
    expected["actions"].as_array_mut().unwrap().push(json!({
        "id": "maturity", "kind": "date", "date": "end_date",
        "label": "Extend maturity", "placement": "terms"
    }));
    assert_eq!(serde_json::from_str::<Value>(CALENDAR).unwrap(), expected);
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
    // No bundled type lacks the live mode, so narrow the mortgage to forecast only.
    let mut names = mortgage_names();
    names.modes = vec![Mode::Forecast];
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
        &names,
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
    // Live is not offered here, so nothing that needs it is either.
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
        ("live", vec!["/actions/4"]),
        ("forecast", vec!["/actions/0", "/actions/1", "/actions/4"]),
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
fn action_input_defaults_must_suit_the_input() {
    let found = codes(
        document(json!({ "actions": [
            { "id": "a", "kind": "post", "inputs": {
                "amount": { "default": "ten" }, "value_date": { "default": "bussiness_date" } } },
            { "id": "b", "kind": "property", "property": "margin", "inputs": {
                "value": { "default": "business_date" }, "from": { "default": "2027-13-01" } } },
            { "id": "c", "kind": "advance", "inputs": { "to": { "default": "today" } } }
        ] })),
        &savings_names(),
    );
    let mut expected = vec![
        pair("/actions/0/inputs/amount/default", "invalid_value"),
        pair("/actions/0/inputs/value_date/default", "invalid_value"),
        pair("/actions/1/inputs/value/default", "invalid_value"),
        pair("/actions/1/inputs/from/default", "invalid_value"),
        pair("/actions/2/inputs/to/default", "invalid_value"),
    ];
    let mut found = found;
    found.sort();
    expected.sort();
    assert_eq!(found, expected);
}

#[test]
fn action_input_default_tokens_and_literals_are_accepted() {
    let doc = document(json!({ "actions": [
        { "id": "a", "kind": "post", "inputs": {
            "amount": { "default": "10.50" }, "value_date": { "default": "business_date" } } },
        { "id": "b", "kind": "property", "property": "margin", "inputs": {
            "value": { "default": "0.01" }, "from": { "default": "as_of" } } },
        { "id": "c", "kind": "advance", "inputs": { "to": { "default": "opened_on" } } },
        { "id": "d", "kind": "forecast", "inputs": { "to": { "default": "2027-01-31" } } }
    ] }));
    assert!(validate(&doc, &savings_names()).is_ok());
}

#[test]
fn a_percent_input_without_conversion_is_rejected() {
    let percent = json!({ "unit": "percent" });
    let found = codes(
        document(json!({ "actions": [
            { "id": "a", "kind": "property", "property": "margin", "inputs": { "value": percent } },
            { "id": "b", "kind": "property", "inputs": { "value": percent } },
            { "id": "c", "kind": "post", "inputs": { "amount": percent } }
        ] })),
        &savings_names(),
    );
    let mut expected = vec![
        pair("/actions/0/inputs/value/unit", "percent_unconverted"),
        pair("/actions/1/inputs/value/unit", "percent_unconverted"),
        pair("/actions/2/inputs/amount/unit", "percent_unconverted"),
    ];
    let mut found = found;
    found.sort();
    expected.sort();
    assert_eq!(found, expected);
}

#[test]
fn a_percent_field_bound_without_conversion_is_rejected() {
    let found = codes(
        document(json!({ "opening": {
            "fields": [{ "id": "m", "label": "Margin", "type": "decimal", "unit": "percent" }],
            "properties": { "margin": { "source": "field", "field": "m" } }
        } })),
        &savings_names(),
    );
    assert_eq!(
        found,
        [pair("/opening/properties/margin", "percent_unconverted")]
    );
}

#[test]
fn a_property_held_in_percent_takes_a_percent_as_it_is() {
    let doc = document(json!({
        "properties": { "margin": { "unit": "percent" } },
        "opening": {
            "fields": [{ "id": "m", "label": "Margin", "type": "decimal", "unit": "percent" }],
            "properties": { "margin": { "source": "field", "field": "m" } }
        },
        "actions": [
            { "id": "a", "kind": "property", "property": "margin",
              "inputs": { "value": { "unit": "percent" } } }
        ]
    }));
    assert!(validate(&doc, &savings_names()).is_ok());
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
            "summary_position": "y"
        } })),
        &savings_names(),
    );
    assert_eq!(
        found,
        [
            pair("/overview/featured_positions/1", "unknown_position"),
            pair("/overview/summary_position", "unknown_position"),
        ]
    );
}

fn chart_codes(chart: Value) -> Vec<(String, String)> {
    codes(
        document(json!({ "overview": { "chart": chart } })),
        &mortgage_names(),
    )
}

#[test]
fn chart_names_must_exist_in_the_account_type() {
    let found = chart_codes(json!({
        "future": { "until": "nope_date" },
        "areas": [ { "id": "a", "label": "A", "add": ["nope_type"], "subtract": ["redemption"] } ],
        "lines": [ { "id": "a", "label": "B", "positions": ["nope_position"] } ],
        "limit": "nope_property",
        "scales": "shared"
    }));
    assert_eq!(
        found,
        [
            pair("/overview/chart/future/until", "unknown_date"),
            pair("/overview/chart/areas/0/add/0", "unknown_transaction_type"),
            pair("/overview/chart/lines/0/id", "duplicate_series"),
            pair("/overview/chart/lines/0/positions/0", "unknown_position"),
            pair("/overview/chart/limit", "unknown_property"),
        ]
    );
}

#[test]
fn a_series_cannot_be_called_limit_when_the_chart_has_a_limit() {
    let chart = |limit: Option<&str>| {
        let mut chart = json!({
            "areas": [ { "id": "limit", "label": "A", "add": ["redemption"] } ],
            "lines": [ { "id": "limit", "label": "B", "positions": ["principal"] } ],
            "scales": "shared"
        });
        if let Some(limit) = limit {
            chart["limit"] = json!(limit);
        }
        chart_codes(chart)
    };
    assert_eq!(
        chart(Some("advance")),
        [
            pair("/overview/chart/areas/0/id", "duplicate_series"),
            pair("/overview/chart/lines/0/id", "duplicate_series"),
        ]
    );
    assert_eq!(
        chart(None),
        [pair("/overview/chart/lines/0/id", "duplicate_series")]
    );
}

#[test]
fn an_area_cannot_count_an_internal_transaction_type() {
    // Internal postings are never journalled, so an area would count them only once
    // they are forecast.
    let chart = json!({
        "areas": [ { "id": "waived", "label": "Waived", "add": ["purchase"], "subtract": ["late_fee", "waive_purch_int"] } ],
        "scales": "shared"
    });
    let found = codes(
        document(json!({ "overview": { "chart": chart } })),
        &names(include_str!("../../fixtures/credit-card.json")),
    );
    assert_eq!(
        found,
        [pair(
            "/overview/chart/areas/0/subtract/1",
            "internal_transaction_type"
        )]
    );
}

#[test]
fn a_chart_needs_a_series() {
    let found = chart_codes(json!({ "scales": "shared" }));
    assert_eq!(found, [pair("/overview/chart", "empty_chart")]);
}

#[test]
fn the_old_series_shape_is_refused() {
    let parsed: Result<Overview, _> =
        serde_json::from_value(json!({ "chart": { "series": [{ "position": "principal" }] } }));
    assert!(parsed.is_err());
}

#[test]
fn summary_instalment_needs_a_label_and_the_forecast_mode() {
    let found = codes(
        document(json!({ "overview": { "summary_instalment": { "label": "  " } } })),
        &mortgage_names(),
    );
    assert_eq!(
        found,
        [pair("/overview/summary_instalment/label", "invalid_value")]
    );
    let found = codes(
        document(json!({
            "opening": { "modes": ["live"] },
            "overview": { "summary_instalment": { "label": "Monthly payment" } }
        })),
        &savings_names(),
    );
    assert_eq!(
        found,
        [pair("/overview/summary_instalment", "mode_unavailable")]
    );
    validate(
        &document(json!({ "overview": { "summary_instalment": { "label": "Monthly payment" } } })),
        &savings_names(),
    )
    .unwrap();
    let extra = json!({ "label": "x", "extra": 1 });
    assert!(serde_json::from_value::<SummaryInstalment>(extra).is_err());
}

#[test]
fn the_summary_instalment_reaches_the_display() {
    let d = resolved(
        json!({ "overview": { "summary_instalment": { "label": "Monthly payment" } } }),
        &mortgage_names(),
    );
    assert_eq!(
        d.overview.summary_instalment.map(|s| s.label),
        Some("Monthly payment".to_string())
    );
    let d = resolved(json!({}), &mortgage_names());
    assert!(d.overview.summary_instalment.is_none());
    let shown = serde_json::to_value(&d.overview).unwrap();
    assert!(shown.get("summary_instalment").is_none());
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

#[test]
fn fallback_reproduces_todays_opening_form() {
    let d = resolve(None, &savings_names());
    assert_eq!(d.account_type.label, "Tiered savings");
    assert_eq!(d.opening.modes, [Mode::Live, Mode::Forecast]);
    assert_eq!(d.opening.currency_default, "USD");
    let ids: Vec<_> = d.opening.fields.iter().map(|f| f.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "property:margin",
            "opening:transaction_type",
            "opening:amount"
        ]
    );
    assert!(d.opening.fields[0].required);
    assert_eq!(d.opening.fields[0].modes, [Mode::Live, Mode::Forecast]);
    assert_eq!(d.opening.fields[1].modes, [Mode::Live]);
    assert_eq!(
        d.opening.fields[1]
            .options
            .iter()
            .map(|o| o.value.as_str())
            .collect::<Vec<_>>(),
        ["deposit", "withdrawal"]
    );
    assert_eq!(d.opening.layout.len(), 1);
    assert_eq!(d.overview.summary_position, "balance");
    assert_eq!(d.overview.featured_positions, ["balance", "accrued"]);
    let actions: Vec<_> = d
        .actions
        .iter()
        .map(|a| (a.id.as_str(), a.placement))
        .collect();
    assert_eq!(
        actions,
        [
            ("post", Placement::Header),
            ("advance", Placement::Header),
            ("forecast", Placement::Header),
            ("override", Placement::Terms),
            ("property", Placement::Terms)
        ]
    );
    assert_eq!(
        d.ledger.columns,
        [
            "value_date",
            "action_date",
            "transaction_type",
            "origin",
            "amount"
        ]
    );
    assert!(d.ledger.default_filters.show_accruals);
    assert!(!d.schedule.fixable);
}

#[test]
fn fallback_dates_are_optional_fields() {
    let d = resolve(None, &mortgage_names());
    let end = d
        .opening
        .fields
        .iter()
        .find(|f| f.id == "date:end_date")
        .unwrap();
    assert_eq!(end.kind, FieldType::Date);
    assert!(!end.required);
    assert!(
        d.opening
            .fields
            .iter()
            .all(|f| !f.id.starts_with("opening:")),
        "a mortgage has no opening transaction field"
    );
    let actions: Vec<_> = d
        .actions
        .iter()
        .map(|a| (a.id.as_str(), a.kind, a.label.as_str(), a.placement))
        .collect();
    assert_eq!(
        actions,
        [
            (
                "advance",
                ActionKind::Advance,
                "Run day ends",
                Placement::Header
            ),
            (
                "forecast",
                ActionKind::Forecast,
                "Run forecast",
                Placement::Header
            ),
            (
                "solve",
                ActionKind::Solve,
                "Solve instalments",
                Placement::Header
            ),
            (
                "override",
                ActionKind::Override,
                "Add account override",
                Placement::Terms
            ),
            (
                "property",
                ActionKind::Property,
                "Set dated property",
                Placement::Terms
            ),
            ("date", ActionKind::Date, "Set dated date", Placement::Terms)
        ]
    );
    assert!(d.schedule.fixable);
}

#[test]
fn document_labels_and_recipe_win() {
    let p: Presentation = serde_json::from_str(MORTGAGE).unwrap();
    let d = resolve(Some(&p), &mortgage_names());
    assert_eq!(d.account_type.label, "Fixed-rate mortgage");
    assert_eq!(d.positions[0].label, "Outstanding principal");
    let accrued = d
        .transaction_types
        .iter()
        .find(|t| t.name == "interestAccrued")
        .unwrap();
    assert!(accrued.accrual && !accrued.external);
    let ids: Vec<_> = d.opening.fields.iter().map(|f| f.id.as_str()).collect();
    assert_eq!(
        ids,
        ["loan_amount", "term_years"],
        "all properties and dates are bound"
    );
    assert_eq!(d.opening.fields[0].modes, [Mode::Live, Mode::Forecast]);
    assert_eq!(d.actions[0].label, "Run day ends");
    assert_eq!(d.actions[1].label, "Run forecast");
}

#[test]
fn opening_transaction_fields_are_live_only() {
    let p: Presentation = serde_json::from_str(SAVINGS).unwrap();
    let d = resolve(Some(&p), &savings_names());
    let modes = |id: &str| {
        d.opening
            .fields
            .iter()
            .find(|f| f.id == id)
            .unwrap()
            .modes
            .clone()
    };
    assert_eq!(modes("initial_deposit"), [Mode::Live]);
    assert_eq!(modes("margin_percent"), [Mode::Live, Mode::Forecast]);
}

fn resolved(sections: Value, names: &EngineNames) -> Display {
    let presentation = validate(&document(sections), names).unwrap();
    resolve(Some(&presentation), names)
}

#[test]
fn offered_modes_are_the_documents_within_the_engines() {
    let names = savings_names();
    let d = resolved(json!({ "opening": { "modes": ["forecast"] } }), &names);
    assert_eq!(d.opening.modes, [Mode::Forecast]);
    assert!(d.opening.opening_transaction.is_none());
    let ids: Vec<_> = d.opening.fields.iter().map(|f| f.id.as_str()).collect();
    assert_eq!(ids, ["property:margin"]);
    let actions: Vec<_> = d.actions.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(actions, ["forecast", "override", "property"]);
    assert_eq!(d.actions[1].modes, [Mode::Forecast]);

    // An unvalidated document: unsupported and repeated modes are dropped.
    let p: Presentation = serde_json::from_value(document(
        json!({ "opening": { "modes": ["live", "forecast", "forecast"] } }),
    ))
    .unwrap();
    let d = resolve(Some(&p), &mortgage_names());
    assert_eq!(d.opening.modes, [Mode::Live, Mode::Forecast]);

    let d = resolved(
        json!({ "opening": { "modes": ["forecast", "live"] } }),
        &names,
    );
    assert_eq!(d.opening.modes, [Mode::Forecast, Mode::Live]);
    assert_eq!(d.opening.fields[0].modes, [Mode::Forecast, Mode::Live]);
}

#[test]
fn field_modes_follow_nested_sources_and_steps() {
    let field = |source| json!({ "source": "field", "field": source });
    let d = resolved(
        json!({ "opening": {
            "fields": [
                { "id": "solve_from", "label": "S", "type": "date" },
                { "id": "years", "label": "Y", "type": "integer" }
            ],
            "dates": { "end_date": { "source": "date_offset", "from": { "source": "opened_on" },
                "years": field("years") } },
            "steps": [{ "kind": "solve", "from": field("solve_from"), "adjust_final": true }]
        } }),
        &mortgage_names(),
    );
    let modes = |d: &Display, id: &str| {
        let found = d.opening.fields.iter().find(|f| f.id == id);
        found.map(|f| f.modes.clone())
    };
    assert_eq!(
        modes(&d, "solve_from"),
        Some(vec![Mode::Live, Mode::Forecast])
    );
    assert_eq!(modes(&d, "years"), Some(vec![Mode::Live, Mode::Forecast]));

    // The bundled mortgage is not live and forecast both here, so widen it.
    let mut names = mortgage_names();
    names.modes = vec![Mode::Live, Mode::Forecast];
    let p: Presentation = serde_json::from_value(document(json!({ "opening": {
        "fields": [
            { "id": "solve_from", "label": "S", "type": "date" },
            { "id": "run_to", "label": "R", "type": "date" },
            { "id": "both", "label": "B", "type": "date" }
        ],
        "steps": [
            { "kind": "solve", "from": field("solve_from"), "adjust_final": true },
            { "kind": "solve", "from": field("both"), "adjust_final": true },
            { "kind": "advance", "to": field("run_to") },
            { "kind": "advance", "to": field("both") }
        ]
    } })))
    .unwrap();
    let d = resolve(Some(&p), &names);
    assert_eq!(
        modes(&d, "solve_from"),
        Some(vec![Mode::Live, Mode::Forecast])
    );
    assert_eq!(modes(&d, "run_to"), Some(vec![Mode::Live]));
    assert_eq!(modes(&d, "both"), Some(vec![Mode::Live, Mode::Forecast]));
}

#[test]
fn unplaced_fields_follow_the_authored_layout() {
    let d = resolved(
        json!({ "opening": {
            "fields": [{ "id": "amt", "label": "A", "type": "decimal" }],
            "layout": [{ "title": "Money", "fields": ["amt"] }],
            "opening_transaction": { "transaction_type": "deposit",
                "amount": { "source": "field", "field": "amt" } }
        } }),
        &savings_names(),
    );
    assert_eq!(
        d.opening.layout,
        [
            Group {
                title: Some("Money".into()),
                fields: vec!["amt".into()]
            },
            Group {
                title: None,
                fields: vec!["property:margin".into()]
            }
        ]
    );
    let p: Presentation = serde_json::from_str(MORTGAGE).unwrap();
    let d = resolve(Some(&p), &mortgage_names());
    assert_eq!(d.opening.layout.len(), 1, "no empty trailing group");
}

#[test]
fn defaults_fill_partial_sections() {
    let d = resolved(
        json!({
            "actions": [{ "id": "p", "kind": "property" }, { "id": "a", "kind": "advance" }],
            "overview": { "featured_positions": [] },
            "schedule": { "fixable": true }
        }),
        &savings_names(),
    );
    let actions: Vec<_> = d
        .actions
        .iter()
        .map(|a| (a.label.as_str(), a.placement))
        .collect();
    assert_eq!(
        actions,
        [
            ("Set dated property", Placement::Terms),
            ("Run day ends", Placement::Header)
        ]
    );
    assert_eq!(d.overview.summary_position, "balance");
    assert!(!d.schedule.fixable, "the type has no instalments");
    assert_eq!(d.schedule.columns, ["due_date", "status", "amount"]);
    assert_eq!(
        d.ledger.default_filters.origins,
        [Origin::External, Origin::Engine, Origin::Adjustment]
    );
}

#[test]
fn currency_default_follows_the_fixed_currency() {
    for (currency, expected) in [
        (json!({}), "USD"),
        (json!({ "fixed": "EUR" }), "EUR"),
        (json!({ "default": "GBP" }), "GBP"),
        (json!({ "default": "GBP", "fixed": "EUR" }), "GBP"),
    ] {
        let d = resolved(
            json!({ "opening": { "currency": currency } }),
            &savings_names(),
        );
        assert_eq!(d.opening.currency_default, expected);
    }
}

// ---- the opening recipe ----

use super::recipe::{OpeningForm, expand};

fn form(mode: Option<Mode>, opened_on: &str, values: &[(&str, &str)]) -> OpeningForm {
    OpeningForm {
        mode,
        opened_on: opened_on.into(),
        currency: None,
        calendars: None,
        values: values
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
    }
}

fn mortgage_display() -> Display {
    resolve(
        Some(&serde_json::from_str(MORTGAGE).unwrap()),
        &mortgage_names(),
    )
}

fn savings_display() -> Display {
    resolve(
        Some(&serde_json::from_str(SAVINGS).unwrap()),
        &savings_names(),
    )
}

fn found_in(errs: &[Diagnostic]) -> Vec<(&str, &str)> {
    errs.iter()
        .map(|d| (d.path.as_str(), d.code.as_str()))
        .collect()
}

#[test]
fn mortgage_recipe_matches_the_old_seed() {
    let e = expand(
        &mortgage_display(),
        &form(
            Some(Mode::Forecast),
            "2025-01-15",
            &[("loan_amount", "500000"), ("term_years", "30")],
        ),
    )
    .unwrap();
    assert_eq!(
        e.inputs,
        json!({"mode": "forecast", "opened_on": "2025-01-15", "currency": "USD",
        "properties": {"advance": "500000", "payment": "0"}, "dates": {"end_date": "2055-01-15"}})
    );
    assert_eq!(
        e.steps,
        [json!({"kind": "solve", "from": "2025-01-15", "fixed": {}, "adjust_final": true})]
    );
}

#[test]
fn defaults_fill_missing_values() {
    let e = expand(
        &mortgage_display(),
        &form(None, "2025-01-15", &[("loan_amount", "1")]),
    )
    .unwrap();
    assert_eq!(e.inputs["dates"]["end_date"], "2055-01-15");
}

#[test]
fn savings_recipe_matches_the_old_seed() {
    let e = expand(
        &savings_display(),
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[("initial_deposit", "10000"), ("margin_percent", "0")],
        ),
    )
    .unwrap();
    assert_eq!(
        e.inputs["opening_posting"],
        json!({"transaction_type": "deposit", "amount": "10000"})
    );
    assert_eq!(
        rust_decimal::Decimal::from_str_exact(e.inputs["properties"]["margin"].as_str().unwrap())
            .unwrap(),
        rust_decimal::Decimal::ZERO
    );
    assert!(e.steps.is_empty());
}

#[test]
fn percent_is_exact_and_forecast_drops_the_opening_transaction() {
    let e = expand(
        &savings_display(),
        &form(
            Some(Mode::Forecast),
            "2027-01-01",
            &[("margin_percent", "1.25")],
        ),
    )
    .unwrap();
    assert_eq!(e.inputs["properties"]["margin"], "0.0125");
    assert!(e.inputs.get("opening_posting").is_none());
}

#[test]
fn month_end_offsets_clamp() {
    let mut d = mortgage_display();
    d.opening.dates.insert(
        "end_date".into(),
        serde_json::from_value(json!({"source": "date_offset", "from": {"source": "opened_on"}, "months": {"source": "fixed", "value": "1"}})).unwrap(),
    );
    let e = expand(&d, &form(None, "2024-01-31", &[("loan_amount", "1")])).unwrap();
    assert_eq!(e.inputs["dates"]["end_date"], "2024-02-29");
}

#[test]
fn form_errors_are_field_diagnostics() {
    let errs = expand(
        &mortgage_display(),
        &form(
            Some(Mode::Forecast),
            "2025-13-01",
            &[("term_years", "2.5"), ("bogus", "1")],
        ),
    )
    .unwrap_err();
    let paths = found_in(&errs);
    for expected in [
        ("/form/opened_on", "invalid_value"),
        ("/form/values/loan_amount", "required"),
        ("/form/values/term_years", "invalid_value"),
        ("/form/values/bogus", "unknown_field"),
    ] {
        assert!(paths.contains(&expected), "{expected:?} in {paths:?}");
    }
    let over = expand(
        &mortgage_display(),
        &form(
            None,
            "2025-01-15",
            &[("loan_amount", "1"), ("term_years", "41")],
        ),
    )
    .unwrap_err();
    assert_eq!(over[0].code, "out_of_range");
}

#[test]
fn fallback_opening_transaction_is_optional_but_needs_an_amount() {
    let d = resolve(None, &savings_names());
    let none = expand(
        &d,
        &form(Some(Mode::Live), "2027-01-01", &[("property:margin", "0")]),
    )
    .unwrap();
    assert!(none.inputs.get("opening_posting").is_none());
    let errs = expand(
        &d,
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[
                ("property:margin", "0"),
                ("opening:transaction_type", "deposit"),
            ],
        ),
    )
    .unwrap_err();
    assert_eq!(errs[0].path, "/form/values/opening:amount");
}

#[test]
fn decimals_are_parsed_strictly() {
    use rust_decimal::Decimal;
    for (text, expected) in [
        ("0", "0"),
        ("-1.50", "-1.50"),
        ("+007", "7"),
        (
            "0.1234567890123456789012345678",
            "0.1234567890123456789012345678",
        ),
    ] {
        assert_eq!(
            parse_decimal(text),
            Some(Decimal::from_str_exact(expected).unwrap()),
            "{text}"
        );
    }
    for text in [
        "",
        " 1",
        "1 ",
        "1_000",
        "1,000",
        "1e3",
        ".5",
        "5.",
        "1.2.3",
        "-",
        "+-1",
        "NaN",
        "١",
        "0.12345678901234567890123456789",
        "79228162514264337593543950336",
    ] {
        assert_eq!(parse_decimal(text), None, "{text}");
    }
}

#[test]
fn documents_use_the_strict_decimal_parser() {
    for value in ["1_000", "0.12345678901234567890123456789"] {
        let found = codes(
            document(json!({ "opening": { "properties": {
                "margin": { "source": "fixed", "value": value } } } })),
            &savings_names(),
        );
        assert_eq!(
            found,
            [pair("/opening/properties/margin", "invalid_source")]
        );
    }
}

#[test]
fn lenient_numbers_and_dates_are_rejected() {
    for amount in ["1_000", "0.12345678901234567890123456789", "1e3"] {
        let errs = expand(
            &mortgage_display(),
            &form(None, "2025-01-15", &[("loan_amount", amount)]),
        )
        .unwrap_err();
        assert_eq!(
            found_in(&errs),
            [("/form/values/loan_amount", "invalid_value")]
        );
    }
    for opened_on in ["20250115", "2025-01-15T00:00:00", " 2025-01-15", ""] {
        let errs = expand(
            &mortgage_display(),
            &form(None, opened_on, &[("loan_amount", "1")]),
        )
        .unwrap_err();
        assert_eq!(found_in(&errs), [("/form/opened_on", "invalid_value")]);
    }
}

#[test]
fn submitted_decimals_keep_their_text_and_are_trimmed() {
    let e = expand(
        &mortgage_display(),
        &form(None, "2025-01-15", &[("loan_amount", " 500000.00 ")]),
    )
    .unwrap();
    assert_eq!(e.inputs["properties"]["advance"], "500000.00");
}

#[test]
fn a_fixed_currency_wins_over_the_form() {
    let mut d = mortgage_display();
    let mut f = form(None, "2025-01-15", &[("loan_amount", "1")]);
    f.currency = Some("EUR".into());
    assert_eq!(expand(&d, &f).unwrap().inputs["currency"], "EUR");
    d.opening.currency_fixed = Some("GBP".into());
    assert_eq!(
        found_in(&expand(&d, &f).unwrap_err()),
        [("/form/currency", "invalid_value")]
    );
    f.currency = None;
    assert_eq!(expand(&d, &f).unwrap().inputs["currency"], "GBP");
}

#[test]
fn choices_must_be_options_and_fixed_values_win() {
    let errs = expand(
        &resolve(None, &savings_names()),
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[
                ("property:margin", "0"),
                ("opening:transaction_type", "refund"),
                ("a/b", "1"),
            ],
        ),
    )
    .unwrap_err();
    let found = found_in(&errs);
    assert_eq!(found.len(), 2, "{found:?}");
    assert!(found.contains(&("/form/values/opening:transaction_type", "invalid_value")));
    assert!(found.contains(&("/form/values/a~1b", "unknown_field")));

    let mut d = mortgage_display();
    d.opening.fields[0].fixed = Some("250".into());
    let e = expand(&d, &form(None, "2025-01-15", &[("loan_amount", "9")])).unwrap();
    assert_eq!(e.inputs["properties"]["advance"], "250");
}

#[test]
fn an_empty_optional_date_leaves_the_date_unset() {
    let e = expand(
        &resolve(None, &mortgage_names()),
        &form(
            None,
            "2025-01-15",
            &[("property:advance", "1"), ("property:payment", "0")],
        ),
    )
    .unwrap();
    assert_eq!(e.inputs["dates"], json!({}));
}

/// Live mode with a date field that bounds and drives an `advance` step.
fn advance_display() -> Display {
    resolved(
        json!({ "opening": {
            "fields": [{ "id": "to", "label": "T", "type": "date",
                "min": "2027-01-02", "max": "2027-01-31" }],
            "steps": [{ "kind": "advance", "to": { "source": "field", "field": "to" } }]
        } }),
        &savings_names(),
    )
}

#[test]
fn advance_steps_run_in_live_mode_and_date_fields_are_bounded() {
    let d = advance_display();
    let live = |to| {
        expand(
            &d,
            &form(
                Some(Mode::Live),
                "2027-01-01",
                &[("property:margin", "0"), ("to", to)],
            ),
        )
    };
    assert_eq!(
        live("2027-01-04").unwrap().steps,
        [json!({"kind": "advance", "to": "2027-01-04"})]
    );
    assert!(live("").unwrap().steps.is_empty());
    for to in ["2027-01-01", "2027-02-01"] {
        assert_eq!(
            found_in(&live(to).unwrap_err()),
            [("/form/values/to", "out_of_range")]
        );
    }
    assert_eq!(
        found_in(&live("2027-1-4").unwrap_err()),
        [("/form/values/to", "invalid_value")]
    );
}

#[test]
fn huge_offsets_are_diagnostics_not_panics() {
    let mut d = mortgage_display();
    let term = d
        .opening
        .fields
        .iter_mut()
        .find(|f| f.id == "term_years")
        .unwrap();
    term.max = None;
    term.min = None;
    for key in ["years", "months", "days"] {
        d.opening.dates.insert(
            "end_date".into(),
            serde_json::from_value(
                json!({"source": "date_offset", "from": {"source": "opened_on"},
                (key): {"source": "field", "field": "term_years"}}),
            )
            .unwrap(),
        );
        // Past the span limit, past the calendar, past i64.
        for term in [
            "100000000",
            "-100000000",
            "19998000",
            "9000000000000000000000000000",
        ] {
            let errs = expand(
                &d,
                &form(
                    None,
                    "2025-01-15",
                    &[("loan_amount", "1"), ("term_years", term)],
                ),
            )
            .unwrap_err();
            assert_eq!(
                found_in(&errs),
                [("/form/values/term_years", "out_of_range")],
                "{key} {term}"
            );
        }
    }
    // Within the span limit but past the last representable date.
    d.opening.dates.insert(
        "end_date".into(),
        serde_json::from_value(
            json!({"source": "date_offset", "from": {"source": "opened_on"},
            "years": {"source": "fixed", "value": "9000"}}),
        )
        .unwrap(),
    );
    let errs = expand(&d, &form(None, "2025-01-15", &[("loan_amount", "1")])).unwrap_err();
    assert_eq!(found_in(&errs), [("/form/values", "out_of_range")]);
}

#[test]
fn an_inexact_percent_is_a_diagnostic() {
    let errs = expand(
        &savings_display(),
        &form(
            Some(Mode::Forecast),
            "2027-01-01",
            &[("margin_percent", "0.1234567890123456789012345678")],
        ),
    )
    .unwrap_err();
    assert_eq!(
        found_in(&errs),
        [("/form/values/margin_percent", "out_of_range")]
    );
}

#[test]
fn a_display_without_modes_does_not_panic() {
    let mut d = mortgage_display();
    d.opening.modes.clear();
    let errs = expand(&d, &form(None, "2025-01-15", &[])).unwrap_err();
    assert_eq!(found_in(&errs), [("/form/mode", "mode_unavailable")]);
}

#[test]
fn expansions_are_what_the_engine_reads() {
    let savings = expand(
        &savings_display(),
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[("initial_deposit", "10000")],
        ),
    )
    .unwrap();
    let mortgage = expand(
        &mortgage_display(),
        &form(None, "2025-01-15", &[("loan_amount", "500000")]),
    )
    .unwrap();
    for inputs in [savings.inputs, mortgage.inputs] {
        serde_json::from_value::<crate::accounts::OpenInputs>(inputs).unwrap();
    }
    let advance = expand(
        &advance_display(),
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[("property:margin", "0"), ("to", "2027-01-04")],
        ),
    )
    .unwrap();
    for step in mortgage.steps.into_iter().chain(advance.steps) {
        serde_json::from_value::<crate::accounts::AccountAction>(step).unwrap();
    }
}

#[test]
fn evaluation_problems_are_reported_with_form_problems() {
    let errs = expand(
        &resolve(None, &savings_names()),
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[("opening:transaction_type", "deposit")],
        ),
    )
    .unwrap_err();
    assert_eq!(
        found_in(&errs),
        [
            ("/form/values/property:margin", "required"),
            ("/form/values/opening:amount", "required"),
        ]
    );
}

#[test]
fn an_amount_with_a_problem_is_not_also_required() {
    for amount in ["", "x"] {
        let errs = expand(
            &savings_display(),
            &form(
                Some(Mode::Live),
                "2027-01-01",
                &[("initial_deposit", amount)],
            ),
        )
        .unwrap_err();
        assert_eq!(errs.len(), 1, "{errs:?}");
        assert_eq!(errs[0].path, "/form/values/initial_deposit");
    }
}

// ---- account calendars ----

fn calendar_names() -> EngineNames {
    names(include_str!("../../fixtures/calendar-mortgage.json"))
}

#[test]
fn engine_names_carry_the_registered_calendars() {
    assert_eq!(
        calendar_names().calendars,
        ["bank_fixture", "branch_fixture", "settlement_fixture"]
    );
    assert!(mortgage_names().calendars.is_empty());
}

fn calendars(default: &[&str]) -> Value {
    json!({ "opening": { "calendars": { "default": default } } })
}

#[test]
fn default_calendars_must_be_registered_and_listed_once() {
    let names = calendar_names();
    validate(&document(calendars(&["branch_fixture"])), &names).unwrap();
    validate(&document(calendars(&[])), &names).unwrap();
    assert_eq!(
        codes(
            document(calendars(&["branch_fixture", "nowhere", "branch_fixture"])),
            &names
        ),
        [
            pair("/opening/calendars/default/1", "unknown_calendar"),
            pair("/opening/calendars/default/2", "invalid_value"),
        ]
    );
    assert_eq!(
        codes(document(calendars(&["branch_fixture"])), &mortgage_names()),
        [pair("/opening/calendars/default/0", "unknown_calendar")]
    );
    assert_eq!(
        codes(
            document(json!({ "opening": { "calendars": [["branch_fixture"]] } })),
            &names
        ),
        [pair("/opening/calendars", "invalid_shape")]
    );
}

#[test]
fn display_offers_every_calendar_and_preselects_the_documents() {
    let d = resolve(None, &calendar_names());
    assert_eq!(
        serde_json::to_value(&d.opening.calendars).unwrap(),
        json!({
            "available": [
                { "name": "bank_fixture", "label": "Bank fixture" },
                { "name": "branch_fixture", "label": "Branch fixture" },
                { "name": "settlement_fixture", "label": "Settlement fixture" }
            ],
            "default": []
        })
    );
    let d = resolved(calendars(&["branch_fixture"]), &calendar_names());
    assert_eq!(d.opening.calendars.default, ["branch_fixture"]);
    assert_eq!(d.opening.calendars.available.len(), 3);
    let d = resolve(None, &savings_names());
    assert!(d.opening.calendars.available.is_empty());

    // An unvalidated document: unknown and repeated names are dropped.
    let p: Presentation = serde_json::from_value(document(calendars(&[
        "branch_fixture",
        "nowhere",
        "branch_fixture",
    ])))
    .unwrap();
    let d = resolve(Some(&p), &calendar_names());
    assert_eq!(d.opening.calendars.default, ["branch_fixture"]);
}

/// The mortgage fallback over the calendar mortgage, preselecting `default`.
fn calendar_display(default: &[&str]) -> Display {
    resolved(calendars(default), &calendar_names())
}

fn expand_calendars(
    display: &Display,
    chosen: Option<&[&str]>,
) -> Result<super::recipe::Expansion, Vec<Diagnostic>> {
    let mut f = form(
        None,
        "2025-01-15",
        &[("property:advance", "1"), ("property:payment", "0")],
    );
    f.calendars = chosen.map(|names| names.iter().map(|n| n.to_string()).collect());
    expand(display, &f)
}

#[test]
fn omitted_calendars_take_the_default_and_an_empty_list_none() {
    let d = calendar_display(&["branch_fixture"]);
    let inputs = |chosen| expand_calendars(&d, chosen).unwrap().inputs;
    assert_eq!(inputs(None)["calendars"], json!(["branch_fixture"]));
    assert!(inputs(Some(&[])).get("calendars").is_none());
    assert_eq!(
        inputs(Some(&["settlement_fixture", "bank_fixture"]))["calendars"],
        json!(["settlement_fixture", "bank_fixture"])
    );
    let none = expand_calendars(&calendar_display(&[]), None).unwrap();
    assert!(none.inputs.get("calendars").is_none());
}

#[test]
fn chosen_calendars_must_be_offered_and_listed_once() {
    let d = calendar_display(&[]);
    let errs =
        expand_calendars(&d, Some(&["nowhere", "bank_fixture", "bank_fixture"])).unwrap_err();
    assert_eq!(
        found_in(&errs),
        [
            ("/form/calendars", "unknown_calendar"),
            ("/form/calendars", "invalid_value"),
        ]
    );
    let errs = expand(
        &mortgage_display(),
        &OpeningForm {
            calendars: Some(vec!["bank_fixture".into()]),
            ..form(None, "2025-01-15", &[("loan_amount", "1")])
        },
    )
    .unwrap_err();
    assert_eq!(found_in(&errs), [("/form/calendars", "unknown_calendar")]);
}

#[test]
fn document_currencies_must_be_supported() {
    let found = codes(
        document(json!({ "opening": { "currency": { "default": "ZZZ", "fixed": "QQQ" } } })),
        &savings_names(),
    );
    assert_eq!(
        found,
        [
            pair("/opening/currency/default", "invalid_value"),
            pair("/opening/currency/fixed", "invalid_value"),
        ]
    );
}

#[test]
fn a_date_action_names_a_date_type() {
    let found = codes(
        document(json!({ "actions": [
            { "id": "extend", "kind": "date", "date": "nope" },
            { "id": "move", "kind": "date", "date": "end_date", "inputs": { "from": {}, "value": {}, "to": {} } },
            { "id": "bad", "kind": "post", "date": "end_date" }
        ] })),
        &mortgage_names(),
    );
    let mut expected = vec![
        pair("/actions/0/date", "unknown_date"),
        pair("/actions/1/inputs/to", "invalid_action"),
        pair("/actions/2/date", "invalid_action"),
    ];
    let mut found = found;
    found.sort();
    expected.sort();
    assert_eq!(found, expected);
    assert!(
        validate(
            &document(json!({ "actions": [{ "id": "e", "kind": "date", "date": "end_date" }] })),
            &mortgage_names()
        )
        .is_ok()
    );
}

#[test]
fn a_date_action_is_offered_only_for_types_with_dates() {
    let with_dates = resolved(json!({}), &mortgage_names());
    let date = with_dates
        .actions
        .iter()
        .find(|a| a.kind == ActionKind::Date);
    let date = date.expect("the mortgage has a date");
    assert_eq!(
        (date.label.as_str(), date.placement),
        ("Set dated date", Placement::Terms)
    );
    let without = resolved(json!({}), &savings_names());
    assert!(without.actions.iter().all(|a| a.kind != ActionKind::Date));
    let authored = resolved(
        json!({ "actions": [{ "id": "extend", "kind": "date", "date": "end_date", "label": "Extend" }] }),
        &mortgage_names(),
    );
    assert_eq!(authored.actions[0].date.as_deref(), Some("end_date"));
    assert_eq!(authored.actions[0].modes, [Mode::Live, Mode::Forecast]);
}

#[test]
fn opening_extensions_are_limited_to_the_customer_loyalty_boost() {
    let source = json!({ "source": "fixed", "value": "0.00365" });
    let found = codes(
        document(json!({ "opening": { "extensions": { "customer.unknown": source } } })),
        &savings_names(),
    );
    assert_eq!(
        found,
        [pair(
            "/opening/extensions/customer.unknown",
            "unknown_extension"
        )]
    );
    assert!(
        validate(
            &document(json!({ "opening": { "extensions": { "customer.loyalty_boost": source } } })),
            &savings_names()
        )
        .is_ok()
    );
}

#[test]
fn an_extension_source_reaches_the_opening_inputs() {
    let mut document: Value = serde_json::from_str(SAVINGS).unwrap();
    document["opening"]["fields"].as_array_mut().unwrap().push(json!(
        { "id": "boost_percent", "label": "Loyalty boost", "type": "decimal", "unit": "percent", "default": "3.65" }
    ));
    document["opening"]["extensions"] = json!({
        "customer.loyalty_boost": { "source": "percent", "of": { "source": "field", "field": "boost_percent" } }
    });
    let display = resolve(
        Some(&serde_json::from_value(document).unwrap()),
        &savings_names(),
    );
    let e = expand(
        &display,
        &form(None, "2027-01-01", &[("initial_deposit", "1")]),
    )
    .unwrap();
    assert_eq!(
        e.inputs["extensions"],
        json!({ "customer": { "loyalty_boost": "0.0365" } })
    );
}

// ---- fixed instalments and override steps ----

fn field_source(id: &str) -> Value {
    json!({ "source": "field", "field": id })
}

/// A mortgage form: the document sets no properties, so they are asked for.
fn mortgage_form(values: &[(&str, &str)]) -> OpeningForm {
    let mut all = vec![("property:advance", "1"), ("property:payment", "1")];
    all.extend_from_slice(values);
    form(None, "2025-01-15", &all)
}

fn fixed_display(fixed: Value, fields: Value) -> Display {
    resolved(
        json!({ "opening": {
            "fields": fields,
            "steps": [{ "kind": "solve", "from": { "source": "opened_on" },
                "adjust_final": true, "fixed": fixed }]
        } }),
        &mortgage_names(),
    )
}

#[test]
fn fixed_instalments_expand_with_the_count_defaulting_to_one() {
    let d = fixed_display(
        json!([{ "at": "last", "amount": field_source("balloon") }]),
        json!([{ "id": "balloon", "label": "B", "type": "decimal" }]),
    );
    let e = expand(&d, &mortgage_form(&[("balloon", "150000")])).unwrap();
    assert_eq!(
        e.steps,
        [
            json!({"kind": "solve", "from": "2025-01-15", "fixed": {}, "adjust_final": true,
            "fixed_instalments": [{"at": "last", "count": 1, "amount": "150000"}]})
        ]
    );
    serde_json::from_value::<crate::accounts::AccountAction>(e.steps[0].clone()).unwrap();
}

#[test]
fn fixed_instalments_take_a_count_from_an_integer_field() {
    let d = fixed_display(
        json!([{ "at": "first", "count": field_source("n"), "amount": field_source("a") }]),
        json!([
            { "id": "n", "label": "N", "type": "integer" },
            { "id": "a", "label": "A", "type": "decimal" }
        ]),
    );
    let e = expand(&d, &mortgage_form(&[("n", "6"), ("a", "200")])).unwrap();
    assert_eq!(
        e.steps[0]["fixed_instalments"],
        json!([{"at": "first", "count": 6, "amount": "200"}])
    );
    let none = expand(&d, &mortgage_form(&[("n", "6")])).unwrap();
    assert!(none.steps[0].get("fixed_instalments").is_none());
}

#[test]
fn an_empty_fixed_amount_is_left_out() {
    let d = fixed_display(
        json!([
            { "at": "first", "amount": field_source("a") },
            { "at": "last", "amount": field_source("b") }
        ]),
        json!([
            { "id": "a", "label": "A", "type": "decimal" },
            { "id": "b", "label": "B", "type": "decimal" }
        ]),
    );
    let e = expand(&d, &mortgage_form(&[("b", "5")])).unwrap();
    assert_eq!(
        e.steps[0]["fixed_instalments"],
        json!([{"at": "last", "count": 1, "amount": "5"}])
    );
}

#[test]
fn a_fractional_count_is_out_of_range() {
    let mut d = fixed_display(
        json!([{ "at": "first", "count": field_source("n"), "amount": { "source": "fixed", "value": "1" } }]),
        json!([{ "id": "n", "label": "N", "type": "integer" }]),
    );
    d.opening.fields[0].kind = FieldType::Decimal;
    let errs = expand(&d, &mortgage_form(&[("n", "1.5")])).unwrap_err();
    assert_eq!(found_in(&errs), [("/form/values/n", "out_of_range")]);
}

fn override_display(from: Value, to: Option<Value>) -> Display {
    let mut step = json!({ "kind": "override", "id": "neg-drawn", "from": from,
        "change": { "type": "rate", "name": "drawn_rate", "tiers": [
            { "from": "0", "to": "100000000",
              "rate": { "source": "percent", "of": field_source("r") } }] } });
    if let Some(to) = to {
        step["to"] = to;
    }
    let mut fields = vec![json!({ "id": "r", "label": "R", "type": "decimal" })];
    if step.to_string().contains("\"start\"") {
        fields.push(json!({ "id": "start", "label": "S", "type": "date" }));
    }
    resolved(
        json!({ "opening": { "fields": fields, "steps": [step] } }),
        &savings_names(),
    )
}

#[test]
fn override_steps_expand_with_the_rate_as_text() {
    let from = json!({ "source": "date_offset", "from": { "source": "opened_on" },
        "days": { "source": "fixed", "value": "1" } });
    let d = override_display(from, None);
    for mode in [Mode::Live, Mode::Forecast] {
        let e = expand(
            &d,
            &form(
                Some(mode),
                "2027-01-01",
                &[("r", "3.65"), ("property:margin", "0")],
            ),
        )
        .unwrap();
        assert_eq!(
            e.steps,
            [
                json!({"kind": "override", "id": "neg-drawn", "from": "2027-01-02", "to": null,
                "change": {"type": "rate", "name": "drawn_rate", "tiers": [
                    {"from": "0", "to": "100000000", "rate": "0.0365"}]}})
            ]
        );
    }
}

#[test]
fn override_steps_with_a_date_range_and_a_missing_rate() {
    let d = override_display(
        json!({ "source": "opened_on" }),
        Some(field_source("start")),
    );
    let e = expand(
        &d,
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[
                ("r", "1"),
                ("start", "2027-03-01"),
                ("property:margin", "0"),
            ],
        ),
    )
    .unwrap();
    assert_eq!(e.steps[0]["to"], "2027-03-01");
    let errs = expand(
        &d,
        &form(Some(Mode::Live), "2027-01-01", &[("property:margin", "0")]),
    )
    .unwrap_err();
    assert_eq!(found_in(&errs), [("/form/values/r", "required")]);
}

#[test]
fn an_override_with_an_empty_date_does_not_ask_for_its_rate() {
    let d = override_display(field_source("start"), None);
    let e = expand(
        &d,
        &form(Some(Mode::Live), "2027-01-01", &[("property:margin", "0")]),
    )
    .unwrap();
    assert!(e.steps.is_empty());
}

#[test]
fn a_required_override_rate_is_reported_once() {
    let mut d = override_display(json!({ "source": "opened_on" }), None);
    d.opening.fields[0].required = true;
    let errs = expand(
        &d,
        &form(Some(Mode::Live), "2027-01-01", &[("property:margin", "0")]),
    )
    .unwrap_err();
    assert_eq!(found_in(&errs), [("/form/values/r", "required")]);
}

#[test]
fn an_override_step_with_an_empty_date_emits_nothing() {
    let d = override_display(field_source("start"), None);
    let e = expand(
        &d,
        &form(
            Some(Mode::Live),
            "2027-01-01",
            &[("r", "1"), ("property:margin", "0")],
        ),
    )
    .unwrap();
    assert!(e.steps.is_empty());
}

#[test]
fn override_and_fixed_fields_show_in_their_modes() {
    let mut names = mortgage_names();
    names.modes = vec![Mode::Live, Mode::Forecast];
    let d = resolved(
        json!({ "opening": {
            "fields": [
                { "id": "r", "label": "R", "type": "decimal" },
                { "id": "bal", "label": "B", "type": "decimal" },
                { "id": "n", "label": "N", "type": "integer" },
                { "id": "start", "label": "S", "type": "date" }
            ],
            "steps": [
                { "kind": "override", "id": "x", "from": field_source("start"),
                  "change": { "type": "rate", "name": "n", "tiers": [
                    { "from": "0", "to": "1", "rate": field_source("r") }] } },
                { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true,
                  "fixed": [{ "at": "last", "count": field_source("n"), "amount": field_source("bal") }] }
            ]
        } }),
        &names,
    );
    let modes = |id: &str| {
        d.opening
            .fields
            .iter()
            .find(|f| f.id == id)
            .unwrap()
            .modes
            .clone()
    };
    assert_eq!(modes("r"), [Mode::Live, Mode::Forecast]);
    assert_eq!(modes("start"), [Mode::Live, Mode::Forecast]);
    assert_eq!(modes("bal"), [Mode::Live, Mode::Forecast]);
    assert_eq!(modes("n"), [Mode::Live, Mode::Forecast]);
}

fn rate_change(rate: Value) -> Value {
    json!({ "type": "rate", "name": "n", "tiers": [{ "from": "0", "to": "1", "rate": rate }] })
}

fn override_step(id: &str, from: Value, change: Value) -> Value {
    json!({ "kind": "override", "id": id, "from": from, "change": change })
}

fn step_errors(steps: Value, fields: Value) -> Vec<(String, String)> {
    let mut found = codes(
        document(json!({ "opening": { "fields": fields, "steps": steps } })),
        &savings_names(),
    );
    // Whether every field is used is checked elsewhere.
    found.retain(|(_, code)| code != "invalid_field");
    found
}

#[test]
fn override_step_ids_are_checked() {
    let fields = json!([{ "id": "d", "label": "D", "type": "date" }]);
    let start = field_source("d");
    let change = || rate_change(json!("0.01"));
    for id in ["", "a:b"] {
        let found = step_errors(
            json!([override_step(id, start.clone(), change())]),
            fields.clone(),
        );
        assert_eq!(
            found,
            [pair("/opening/steps/0/id", "invalid_value")],
            "{id}"
        );
    }
    let found = step_errors(
        json!([
            override_step("x", start.clone(), change()),
            override_step("x", start.clone(), change())
        ]),
        fields,
    );
    assert_eq!(found, [pair("/opening/steps/1/id", "invalid_value")]);
}

#[test]
fn override_steps_have_typed_sources_and_a_valid_change() {
    let fields = json!([
        { "id": "d", "label": "D", "type": "date" },
        { "id": "m", "label": "M", "type": "decimal" }
    ]);
    let ok = || rate_change(json!("0.01"));
    let found = step_errors(
        json!([override_step("x", field_source("m"), ok())]),
        fields.clone(),
    );
    assert_eq!(found, [pair("/opening/steps/0/from", "invalid_source")]);

    let found = step_errors(
        json!([override_step(
            "x",
            field_source("d"),
            rate_change(field_source("d"))
        )]),
        fields.clone(),
    );
    assert_eq!(
        found,
        [pair(
            "/opening/steps/0/change/tiers/0/rate",
            "invalid_source"
        )]
    );

    let found = step_errors(
        json!([override_step(
            "x",
            field_source("d"),
            json!({ "type": "rate" })
        )]),
        fields.clone(),
    );
    assert_eq!(found, [pair("/opening/steps/0/change", "invalid_value")]);
    let diagnostics = validate(
        &document(json!({ "opening": { "fields": fields, "steps": [
            override_step("x", field_source("d"), json!({ "type": "rate" }))] } })),
        &savings_names(),
    )
    .unwrap_err();
    assert!(
        diagnostics[0]
            .message
            .starts_with("This is not an account override."),
        "{}",
        diagnostics[0].message
    );

    // A rate source that is fine, and fields used only there count as used.
    let found = validate(
        &document(json!({ "opening": { "fields": [
            { "id": "d", "label": "D", "type": "date" },
            { "id": "m", "label": "M", "type": "decimal" }],
            "steps": [override_step("x", field_source("d"), rate_change(field_source("m")))] } })),
        &savings_names(),
    );
    assert!(found.is_ok(), "{found:?}");
}

#[test]
fn fixed_instalment_sources_are_typed() {
    let solve = |entry: Value, fields: Value| {
        codes(
            document(json!({ "opening": { "fields": fields, "steps": [
                { "kind": "solve", "from": field_source("d"), "adjust_final": true,
                  "fixed": [entry] }] } })),
            &mortgage_names(),
        )
    };
    let date = json!({ "id": "d", "label": "D", "type": "date" });
    let decimal = json!({ "id": "m", "label": "M", "type": "decimal" });
    assert_eq!(
        solve(
            json!({ "at": "last", "amount": field_source("d") }),
            json!([date])
        ),
        [pair("/opening/steps/0/fixed/0/amount", "invalid_source")]
    );
    assert_eq!(
        solve(
            json!({ "at": "last", "count": field_source("m"), "amount": field_source("m") }),
            json!([date, decimal])
        ),
        [pair("/opening/steps/0/fixed/0/count", "invalid_source")]
    );
}

#[test]
fn override_and_fixed_steps_serialize_as_authored() {
    let authored = json!({ "opening": { "steps": [
        { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": false,
          "fixed": [{ "at": "first", "count": { "source": "fixed", "value": "2" },
            "amount": { "source": "fixed", "value": "5" } },
            { "at": "last", "amount": { "source": "fixed", "value": "5" } }] },
        { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true },
        { "kind": "override", "id": "x", "from": { "source": "opened_on" },
          "to": { "source": "opened_on" },
          "change": { "type": "rate", "name": "n", "tiers": [
            { "from": "0", "to": "1", "rate": { "source": "fixed", "value": "0.1" } }] } }
    ] } });
    let p: Presentation = serde_json::from_value(document(authored.clone())).unwrap();
    assert_eq!(serde_json::to_value(&p).unwrap(), document(authored));
    let bad = json!({ "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true,
        "fixed": [{ "at": "middle", "amount": { "source": "opened_on" } }] });
    assert!(serde_json::from_value::<Step>(bad).is_err());
}

#[test]
fn an_override_tier_rate_that_is_not_a_source_is_reported() {
    let fields = json!([{ "id": "d", "label": "D", "type": "date" }]);
    let found = step_errors(
        json!([override_step(
            "x",
            field_source("d"),
            rate_change(json!({ "source": "nonsense" }))
        )]),
        fields,
    );
    assert_eq!(
        found,
        [pair(
            "/opening/steps/0/change/tiers/0/rate",
            "invalid_value"
        )]
    );
}

#[test]
fn instalment_types_offer_both_modes_and_solve_in_each() {
    let names = mortgage_names();
    assert_eq!(names.modes, [Mode::Live, Mode::Forecast]);
    let d = resolve(None, &names);
    assert_eq!(d.opening.modes, [Mode::Live, Mode::Forecast]);
    let modes_of = |kind| {
        d.actions
            .iter()
            .find(|a| a.kind == kind)
            .unwrap()
            .modes
            .clone()
    };
    assert_eq!(modes_of(ActionKind::Solve), [Mode::Live, Mode::Forecast]);
    assert_eq!(modes_of(ActionKind::Forecast), [Mode::Live, Mode::Forecast]);
}

// `codes()` unwraps the error, so a valid document is checked with `validate(..).unwrap()`.
#[test]
fn a_solve_step_is_valid_in_a_live_only_recipe() {
    validate(
        &document(json!({ "opening": { "modes": ["live"], "steps": [
            { "kind": "solve", "from": { "source": "opened_on" }, "adjust_final": true }
        ] } })),
        &mortgage_names(),
    )
    .unwrap();
}

#[test]
fn summary_instalment_is_valid_on_a_live_only_instalment_type() {
    validate(
        &document(json!({
            "opening": { "modes": ["live"] },
            "overview": { "summary_instalment": { "label": "Monthly payment" } }
        })),
        &mortgage_names(),
    )
    .unwrap();
}
