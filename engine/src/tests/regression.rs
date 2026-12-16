use crate::engine_call;
use rust_decimal::Decimal;
use serde_json::{Value, json};
use std::str::FromStr;

const MORTGAGE: &str = include_str!("../../fixtures/mortgage.json");
const SAVINGS: &str = include_str!("../../fixtures/tiered-savings-v2.json");
const SAVINGS_SEED: &str = include_str!("../../fixtures/tiered-savings.seed.json");
const CALENDAR: &str = include_str!("../../fixtures/calendar-mortgage.json");
const CALENDAR_SEED: &str = include_str!("../../fixtures/calendar-mortgage.seed.json");

fn parse(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

fn list(value: &Value) -> &Vec<Value> {
    value.as_array().unwrap()
}

fn dec(value: &str) -> Decimal {
    Decimal::from_str(value).unwrap()
}

fn num(value: &Value) -> Decimal {
    dec(value.as_str().unwrap())
}

fn find<'a>(rows: &'a Value, key: &str, wanted: &str) -> Option<&'a Value> {
    list(rows).iter().find(|row| row[key] == wanted)
}

/// Returns `base` with the members of `extra` added or replaced.
fn with(base: &Value, extra: Value) -> Value {
    let mut merged = base.as_object().unwrap().clone();
    merged.extend(extra.as_object().unwrap().clone());
    Value::Object(merged)
}

#[test]
fn engine_regression() {
    let call = |request: Value| engine_call(request);
    let ok = |request: Value| call(request).unwrap();
    let fails = |result: Result<Value, String>, expected: &str| {
        let error = result.unwrap_err();
        assert!(
            error.contains(expected),
            "expected {expected:?} in {error:?}"
        );
    };

    let configuration = parse(MORTGAGE);
    assert_eq!(
        ok(json!({ "operation": "describe_account_type", "configuration": configuration }))["modes"],
        json!(["live", "forecast"])
    );

    let configurable = json!({
        "name": "field_and_equipment_reserve",
        "positions": ["cash_on_hand"],
        "properties": ["operating_allowance"],
        "dates": ["review_date"],
        "rates": [],
        "transaction_types": [{
            "name": "receive_grant", "rules": [["Credit", "cash_on_hand"]], "maximum_precision": false
        }],
        "schedule_types": [],
        "scheduled_transactions": [],
        "triggered_transactions": [],
        "instalment": null
    });
    let description =
        ok(json!({ "operation": "describe_account_type", "configuration": configurable }));
    assert_eq!(description["positions"], json!(["cash_on_hand"]));
    assert_eq!(description["properties"], json!(["operating_allowance"]));
    assert_eq!(description["dates"], json!(["review_date"]));
    assert_eq!(description["modes"], json!(["live", "forecast"]));
    assert_eq!(description["transactionTypes"], json!(["receive_grant"]));
    let reserve = json!({ "configuration": configurable, "product_revision": "reserve-test-v1" });
    let opened_generic = ok(with(
        &reserve,
        json!({
            "operation": "open_account",
            "inputs": {
                "mode": "live", "opened_on": "2027-01-03",
                "properties": { "operating_allowance": "10" },
                "dates": { "review_date": "2027-06-01" },
                "opening_posting": { "transaction_type": "receive_grant", "amount": "125" }
            }
        }),
    ));
    assert_eq!(opened_generic["positions"][0]["name"], "cash_on_hand");
    assert_eq!(num(&opened_generic["positions"][0]["amount"]), dec("125"));
    assert_eq!(opened_generic["postings"][0]["type"], "receive_grant");
    let inspect_reserve = |state: &Value| {
        ok(with(
            &reserve,
            json!({ "operation": "inspect_account", "state": state }),
        ))
    };
    assert_eq!(inspect_reserve(&opened_generic["state"]), opened_generic);
    let other_revision = call(json!({
        "operation": "inspect_account", "configuration": configurable,
        "product_revision": "reserve-test-v2", "state": opened_generic["state"]
    }))
    .unwrap_err();
    assert!(other_revision.to_lowercase().contains("revision"));
    let preview_reserve = |state: &Value, action: Value| {
        ok(with(
            &reserve,
            json!({ "operation": "preview_account", "state": state, "action": action }),
        ))
    };
    let posted_generic = preview_reserve(
        &opened_generic["state"],
        json!({ "kind": "post", "transaction_type": "receive_grant", "amount": "25", "value_date": "2027-01-03" }),
    );
    assert_eq!(num(&posted_generic["positions"][0]["amount"]), dec("150"));
    assert_eq!(list(&posted_generic["postings"]).len(), 2);
    assert_eq!(list(&opened_generic["postings"]).len(), 1);
    let advanced_generic = preview_reserve(
        &posted_generic["state"],
        json!({ "kind": "advance", "to": "2027-01-08" }),
    );
    assert_eq!(advanced_generic["businessDate"], "2027-01-08");
    assert_eq!(
        inspect_reserve(&advanced_generic["state"]),
        advanced_generic
    );

    let loan = json!({
        "configuration": with(&configuration, json!({ "name": "configurably_named_loan" })),
        "product_revision": "loan-test-v1"
    });
    let forecast_generic = ok(with(
        &loan,
        json!({
            "operation": "open_account",
            "inputs": {
                "mode": "forecast", "opened_on": "2025-01-15",
                "properties": { "advance": "500000", "payment": "0" },
                "dates": { "end_date": "2055-01-15" }
            }
        }),
    ));
    let preview_loan = |state: &Value, action: Value| {
        ok(with(
            &loan,
            json!({ "operation": "preview_account", "state": state, "action": action }),
        ))
    };
    let solved_generic = preview_loan(
        &forecast_generic["state"],
        json!({ "kind": "solve", "from": "2025-01-15", "fixed": { "2025-02-15": "3000" }, "adjust_final": true }),
    );
    assert_eq!(
        num(&solved_generic["projection"]["endingPosition"]),
        dec("0")
    );
    assert_eq!(
        solved_generic["instalments"][0],
        json!({ "date": "2025-02-15", "amount": "3000", "fixed": true, "adjusted": false, "posted": false })
    );

    let savings_model = parse(SAVINGS);
    let savings_seed = parse(SAVINGS_SEED);
    let revision = json!({
        "configuration": savings_model,
        "product_revision": savings_seed["product_revision"]
    });
    let open_savings = |inputs: Value| {
        call(with(
            &revision,
            json!({ "operation": "open_account", "inputs": inputs }),
        ))
    };
    let inspect_savings = |state: &Value| {
        ok(with(
            &revision,
            json!({ "operation": "inspect_account", "state": state }),
        ))
    };
    let apply_savings = |snapshot: &Value, action: Value| {
        call(with(
            &revision,
            json!({ "operation": "preview_account", "state": snapshot["state"], "action": action }),
        ))
    };
    // What the seed's opening form expands to.
    let inputs = &json!({
        "currency": "USD", "mode": "live", "opened_on": "2027-01-01",
        "properties": { "margin": "0" }, "dates": {},
        "opening_posting": { "transaction_type": "deposit", "amount": "10000" }
    });
    let generic_seed = open_savings(inputs.clone()).unwrap();
    assert_eq!(generic_seed["currency"], "USD");
    assert_eq!(
        ok(json!({ "operation": "describe_account_type", "configuration": savings_model }))["transactionTypes"],
        json!(["deposit", "withdrawal"])
    );
    fails(
        open_savings(with(
            inputs,
            json!({ "opening_posting": { "transaction_type": "daily_interest", "amount": "25" } }),
        )),
        "unavailable for external posting",
    );
    fails(
        apply_savings(
            &generic_seed,
            json!({ "kind": "post", "transaction_type": "daily_interest", "value_date": "2027-01-01", "amount": "25" }),
        ),
        "unavailable for external posting",
    );
    let cad_opening = open_savings(with(inputs, json!({ "currency": "CAD" }))).unwrap();
    assert_eq!(inspect_savings(&cad_opening["state"])["currency"], "CAD");
    let position = |snapshot: &Value, name: &str| -> Value {
        find(&snapshot["positions"], "name", name).unwrap().clone()
    };
    assert_eq!(
        position(&generic_seed, "balance")["fullPrecision"],
        json!(false)
    );
    assert_eq!(
        position(&generic_seed, "accrued")["fullPrecision"],
        json!(true)
    );
    let generic_advanced =
        apply_savings(&generic_seed, json!({ "kind": "advance", "to": "2027-01-04" })).unwrap();
    let action_dates: Vec<&Value> = list(&generic_advanced["postings"])
        .iter()
        .map(|row| &row["actionDate"])
        .collect();
    assert_eq!(
        json!(action_dates),
        json!(["2027-01-01", "2027-01-01", "2027-01-02", "2027-01-03"])
    );
    let generic_backdate = apply_savings(
        &generic_advanced,
        json!({ "kind": "post", "transaction_type": "deposit", "amount": "10000", "value_date": "2027-01-02" }),
    )
    .unwrap();
    let adjustment_amounts: Vec<Decimal> = list(&generic_backdate["postings"])
        .iter()
        .filter(|row| row["adjustment"].as_bool().unwrap())
        .map(|row| num(&row["amount"]))
        .collect();
    assert_eq!(adjustment_amounts, [dec("1"), dec("1")]);
    let adjustments: Vec<(Decimal, Decimal)> =
        list(&generic_backdate["operations"]).last().unwrap()["adjustments"]
            .as_object()
            .unwrap()
            .values()
            .map(|amount| {
                (
                    num(&amount["previousAmount"]),
                    num(&amount["recalculatedAmount"]),
                )
            })
            .collect();
    assert_eq!(
        adjustments,
        [(dec("0.5"), dec("1.5")), (dec("0.5"), dec("1.5"))]
    );
    let last_two = |snapshot: &Value| -> Vec<Decimal> {
        let postings = list(&snapshot["postings"]);
        postings[postings.len() - 2..]
            .iter()
            .map(|row| num(&row["amount"]))
            .collect()
    };
    let changed_property = apply_savings(
        &generic_backdate,
        json!({ "kind": "property", "name": "margin", "from": "2027-01-02", "value": "0.0365" }),
    )
    .unwrap();
    assert_eq!(last_two(&changed_property), [dec("2"), dec("2")]);
    let terms_of = |snapshot: &Value, date: &str| {
        ok(with(
            &revision,
            json!({ "operation": "inspect_account_terms", "state": snapshot["state"], "date": date }),
        ))
    };
    let terms = terms_of(&changed_property, "2027-01-02");
    assert_eq!(
        terms["properties"][0]["active"],
        json!({ "effectiveFrom": "2027-01-02", "value": "0.0365" })
    );
    let unfix = preview_loan(
        &solved_generic["state"],
        json!({ "kind": "solve", "from": "2025-01-15", "fixed": {}, "adjust_final": true }),
    );
    assert_eq!(unfix["instalments"][0]["fixed"], json!(false));
    assert_eq!(num(&unfix["projection"]["endingPosition"]), dec("0"));
    let small_savings = open_savings(with(
        inputs,
        json!({ "opening_posting": { "transaction_type": "deposit", "amount": "100" } }),
    ))
    .unwrap();
    let next_day = apply_savings(
        &small_savings,
        json!({ "kind": "advance", "to": "2027-01-02" }),
    )
    .unwrap();
    let withdrawal = apply_savings(
        &next_day,
        json!({ "kind": "post", "transaction_type": "withdrawal", "value_date": "2027-01-02", "amount": "80" }),
    )
    .unwrap();
    let funded = apply_savings(
        &withdrawal,
        json!({ "kind": "post", "transaction_type": "deposit", "value_date": "2027-01-02", "amount": "200" }),
    )
    .unwrap();
    fails(
        apply_savings(
            &funded,
            json!({ "kind": "post", "transaction_type": "withdrawal", "value_date": "2027-01-01", "amount": "30" }),
        ),
        "Insufficient funds on 2027-01-02",
    );

    let promo = apply_savings(
        &generic_advanced,
        json!({
            "kind": "override", "id": "promo-1", "from": "2027-01-02", "to": "2027-01-04",
            "change": { "type": "rate", "name": "interest", "tiers": [{ "from": "0", "to": "1000000", "rate": "0.0365" }] }
        }),
    )
    .unwrap();
    assert_eq!(last_two(&promo), [dec("0.5"), dec("0.5")]);
    assert_eq!(num(&position(&promo, "accrued")["amount"]), dec("2.5"));
    let promo_terms = |date: &str| terms_of(&promo, date);
    assert_eq!(
        find(&promo_terms("2027-01-02")["rules"], "kind", "rate").unwrap()["source"],
        "replacement"
    );
    assert_eq!(
        find(&promo_terms("2027-01-04")["rules"], "kind", "rate").unwrap()["source"],
        "product"
    );
    assert_eq!(
        promo_terms("2027-01-04")["overrides"][0]["active"],
        json!(false)
    );
    assert_eq!(
        num(&position(&generic_advanced, "accrued")["amount"]),
        dec("1.5")
    );
    let suppressed = apply_savings(
        &generic_advanced,
        json!({
            "kind": "override", "id": "pause-1", "from": "2027-01-02", "to": "2027-01-04",
            "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }
        }),
    )
    .unwrap();
    assert_eq!(last_two(&suppressed), [dec("-0.5"), dec("-0.5")]);
    let loan_override = preview_loan(
        &solved_generic["state"],
        json!({
            "kind": "override", "id": "rate-1", "from": "2025-03-15",
            "change": { "type": "rate", "name": "interest", "tiers": [{ "from": "0", "to": "1000000000000", "rate": "0.04" }] }
        }),
    );
    assert_eq!(loan_override["instalments"][0]["amount"], "3000");
    assert_ne!(
        loan_override["instalments"][1]["amount"],
        solved_generic["instalments"][1]["amount"]
    );
    assert_eq!(
        num(&loan_override["projection"]["endingPosition"]),
        dec("0")
    );
    assert_eq!(
        ok(with(
            &loan,
            json!({ "operation": "inspect_account", "state": loan_override["state"] }),
        ))["instalments"],
        loan_override["instalments"]
    );
    assert!(
        apply_savings(
            &generic_advanced,
            json!({
                "kind": "override", "id": "invalid-period", "from": "2027-01-03", "to": "2027-01-02",
                "change": { "type": "suppress", "kind": "ScheduledTransaction", "name": "interest" }
            }),
        )
        .is_err()
    );
    let daily_schedule = |name: &str, extra: Value| {
        with(
            &json!({
                "name": name, "frequency": "Daily", "end_type": "NoEnd",
                "business_day_adjustment": "AnyDay", "interval_expression": "1",
                "start_date_expression": "account.start_date", "end_date_expression": null,
                "number_of_repeats_expression": null
            }),
            extra,
        )
    };
    let amount_of = |snapshot: &Value, name: &str| num(&position(snapshot, name)["amount"]);
    // `to` is an Option so that an open-ended period is sent as null.
    let add_rule_between =
        |snapshot: &Value, id: &str, change: Value, from: &str, to: Option<&str>| {
            apply_savings(
                snapshot,
                json!({ "kind": "override", "id": id, "from": from, "to": to, "change": change }),
            )
        };
    let add_rule = |snapshot: &Value, id: &str, change: Value| {
        add_rule_between(snapshot, id, change, "2027-01-02", Some("2027-01-04"))
    };

    let with_rate = add_rule(
        &generic_advanced,
        "bonus-table",
        json!({ "type": "add_rate", "name": "bonus", "tiers": [{ "from": "0", "to": "1000000", "rate": "0.0365" }] }),
    )
    .unwrap();
    let with_bonus = add_rule(
        &with_rate,
        "bonus-post",
        json!({
            "type": "add_scheduled_transaction", "name": "bonus_interest", "schedule": "daily", "timing": "EndOfDay",
            "transaction_type": "daily_interest",
            "amount_expression": "account.balance * accountRate.bonus.get_rate(value_date, account.balance) / 365"
        }),
    )
    .unwrap();
    assert_eq!(amount_of(&with_bonus, "accrued"), dec("3.5"));
    let bonus_rule = |date: &str| {
        find(
            &terms_of(&with_bonus, date)["rules"],
            "name",
            "bonus_interest",
        )
        .cloned()
    };
    assert_eq!(bonus_rule("2027-01-02").unwrap()["source"], "account");
    assert_eq!(bonus_rule("2027-01-02").unwrap()["ruleId"], "bonus-post");
    assert_eq!(bonus_rule("2027-01-01"), None);
    assert_eq!(bonus_rule("2027-01-04"), None);
    assert!(
        list(&terms_of(&with_bonus, "2027-01-02")["overrideOptions"]["transactionTypes"])
            .contains(&json!("withdrawal"))
    );

    let with_fee = add_rule(
        &generic_advanced,
        "fee",
        json!({
            "type": "add_scheduled_transaction", "name": "account_fee",
            "new_schedule": daily_schedule("every_other_day", json!({ "interval_expression": "2" })),
            "timing": "EndOfDay", "transaction_type": "withdrawal", "amount_expression": "1"
        }),
    )
    .unwrap();
    assert_eq!(amount_of(&with_fee, "balance"), dec("9999"));
    let fee_terms = terms_of(&with_fee, "2027-01-02");
    assert!(list(&fee_terms["rules"]).iter().any(|rule| {
        rule["kind"] == "schedule"
            && rule["source"] == "account"
            && rule["ruleId"] == "fee:schedule"
    }));
    assert!(
        list(&fee_terms["overrideOptions"]["schedules"])
            .contains(&json!("account:every_other_day"))
    );

    let schedule_only = add_rule(
        &generic_advanced,
        "spare",
        json!({ "type": "add_schedule", "definition": daily_schedule("spare", json!({})) }),
    )
    .unwrap();
    assert!(
        list(&terms_of(&schedule_only, "2027-01-02")["rules"])
            .iter()
            .any(|rule| rule["ruleId"] == "spare" && rule["source"] == "account")
    );

    let with_trigger = add_rule_between(
        &generic_advanced,
        "deposit-fee",
        json!({
            "type": "add_trigger", "name": "deposit_fee", "trigger": "deposit",
            "generated": "withdrawal", "amount_expression": "1"
        }),
        "2027-01-04",
        Some("2027-01-05"),
    )
    .unwrap();
    let inside = apply_savings(
        &with_trigger,
        json!({ "kind": "post", "transaction_type": "deposit", "amount": "100", "value_date": "2027-01-04" }),
    )
    .unwrap();
    assert_eq!(amount_of(&inside, "balance"), dec("10099"));
    let next_period =
        apply_savings(&inside, json!({ "kind": "advance", "to": "2027-01-05" })).unwrap();
    let outside = apply_savings(
        &next_period,
        json!({ "kind": "post", "transaction_type": "deposit", "amount": "100", "value_date": "2027-01-05" }),
    )
    .unwrap();
    assert_eq!(amount_of(&outside, "balance"), dec("10199"));

    let posting = |extra: Value| {
        with(
            &json!({
                "type": "add_scheduled_transaction", "name": "extra", "timing": "EndOfDay",
                "transaction_type": "withdrawal", "amount_expression": "1"
            }),
            extra,
        )
    };
    let rejects =
        |change: Value, expected: &str| fails(add_rule(&generic_advanced, "x", change), expected);
    rejects(
        posting(json!({ "name": "interest", "schedule": "daily" })),
        "already",
    );
    rejects(posting(json!({})), "exactly one");
    rejects(
        posting(json!({ "schedule": "daily", "new_schedule": daily_schedule("two", json!({})) })),
        "exactly one",
    );
    rejects(
        posting(json!({
            "new_schedule": daily_schedule("bad", json!({})), "amount_expression": "account.nope"
        })),
        "nope",
    );
    rejects(
        json!({
            "type": "add_schedule",
            "definition": daily_schedule(
                "cal",
                json!({ "business_day_adjustment": "NextBusinessDay", "calendar_names": ["missing"] }),
            )
        }),
        "missing",
    );

    let overpaid = preview_loan(
        &solved_generic["state"],
        json!({
            "kind": "override", "id": "extra-1", "from": "2025-03-15", "change": {
                "type": "add_scheduled_transaction", "name": "overpayment", "schedule": "interest",
                "timing": "EndOfDay", "transaction_type": "redemption", "amount_expression": "100"
            }
        }),
    );
    assert!(
        num(&overpaid["instalments"][1]["amount"])
            < num(&solved_generic["instalments"][1]["amount"])
    );
    assert_eq!(num(&overpaid["projection"]["endingPosition"]), dec("0"));
    for name in [" ", "account:extra"] {
        rejects(
            posting(json!({ "name": name, "schedule": "daily" })),
            "without a colon",
        );
    }
    rejects(
        posting(json!({ "new_schedule": daily_schedule("daily", json!({})) })),
        "already has a schedule named daily",
    );
    let on_spare = |from: &str, to: Option<&str>, base: &Value| {
        add_rule_between(
            base,
            "on-spare",
            posting(json!({ "schedule": "account:spare" })),
            from,
            to,
        )
    };
    assert_eq!(
        amount_of(
            &on_spare("2027-01-02", Some("2027-01-04"), &schedule_only).unwrap(),
            "balance"
        ),
        dec("9998")
    );
    assert_eq!(
        amount_of(
            &on_spare("2027-01-03", Some("2027-01-04"), &schedule_only).unwrap(),
            "balance"
        ),
        dec("9999")
    );
    let uncovered = "The schedule spare does not cover this effective period.";
    fails(
        on_spare("2027-01-01", Some("2027-01-04"), &schedule_only),
        uncovered,
    );
    fails(
        on_spare("2027-01-02", Some("2027-01-05"), &schedule_only),
        uncovered,
    );
    fails(on_spare("2027-01-02", None, &schedule_only), uncovered);
    fails(
        on_spare("2027-01-02", Some("2027-01-04"), &generic_advanced),
        uncovered,
    );
    let open_spare = add_rule_between(
        &generic_advanced,
        "spare",
        json!({ "type": "add_schedule", "definition": daily_schedule("spare", json!({})) }),
        "2027-01-02",
        None,
    )
    .unwrap();
    assert_eq!(
        amount_of(
            &on_spare("2027-01-02", None, &open_spare).unwrap(),
            "balance"
        ),
        dec("9998")
    );
    assert_eq!(
        amount_of(
            &on_spare("2027-01-02", Some("2027-01-03"), &open_spare).unwrap(),
            "balance"
        ),
        dec("9999")
    );
    for name in ["bonus rate", "bonus-rate", "1bonus"] {
        rejects(
            json!({ "type": "add_rate", "name": name, "tiers": [{ "from": "0", "to": "1000000", "rate": "0.01" }] }),
            "letters, digits and underscores",
        );
    }
    assert!(
        add_rule(
            &generic_advanced,
            "x",
            json!({ "type": "add_rate", "name": "_bonus_2", "tiers": [{ "from": "0", "to": "1000000", "rate": "0.01" }] }),
        )
        .is_ok()
    );
    let calendar_model = parse(CALENDAR);
    let calendar_seed = parse(CALENDAR_SEED);
    let calendar_revision = json!({
        "configuration": calendar_model,
        "product_revision": calendar_seed["product_revision"]
    });
    assert_eq!(
        ok(json!({ "operation": "describe_account_type", "configuration": calendar_model }))["calendars"],
        json!(["bank_fixture", "branch_fixture", "settlement_fixture"])
    );
    let open_calendar = |inputs: Value| {
        call(with(
            &calendar_revision,
            json!({ "operation": "open_account", "inputs": inputs }),
        ))
    };
    let preview_calendar = |state: &Value, action: Value| {
        ok(with(
            &calendar_revision,
            json!({ "operation": "preview_account", "state": state, "action": action }),
        ))
    };
    let calendar_inputs = json!({
        "mode": "forecast", "opened_on": "2025-01-15", "currency": "USD",
        "properties": { "advance": "500000", "payment": "0" },
        "dates": { "end_date": "2055-01-15" },
        "calendars": ["branch_fixture"]
    });
    let calendar_account = open_calendar(calendar_inputs.clone()).unwrap();
    let calendar_solved = preview_calendar(
        &calendar_account["state"],
        json!({ "kind": "solve", "from": "2025-01-15", "fixed": {}, "adjust_final": true }),
    );
    assert_eq!(calendar_solved["instalments"][0]["date"], "2025-02-18");
    assert_eq!(
        num(&calendar_solved["projection"]["endingPosition"]),
        dec("0")
    );
    let calendar_terms = |snapshot: &Value| {
        ok(with(
            &calendar_revision,
            json!({ "operation": "inspect_account_terms", "state": snapshot["state"], "date": "2025-02-01" }),
        ))
    };
    let bindings = calendar_terms(&calendar_solved)["calendars"].clone();
    assert_eq!(bindings["accountSelection"], json!(["branch_fixture"]));
    assert_eq!(bindings["runtimeDefault"], json!(["bank_fixture"]));
    let binding = |terms: &Value, name: &str| -> Value {
        find(&terms["schedules"], "name", name).unwrap().clone()
    };
    assert_eq!(
        binding(&bindings, "interest")["scheduleSelection"],
        json!(["settlement_fixture"])
    );
    assert_eq!(
        binding(&bindings, "interest")["effective"],
        json!(["settlement_fixture"])
    );
    assert_eq!(
        binding(&bindings, "redemption")["scheduleSelection"],
        json!([])
    );
    assert_eq!(
        binding(&bindings, "redemption")["effective"],
        json!(["branch_fixture"])
    );
    assert_eq!(binding(&bindings, "accrual")["adjustment"], "AnyDay");
    assert_eq!(
        binding(&bindings, "accrual").get("effective"),
        Some(&Value::Null)
    );
    assert_eq!(
        find(&bindings["registered"], "name", "branch_fixture"),
        Some(
            &json!({ "name": "branch_fixture", "holidays": 534, "from": "2025-01-01", "to": "2066-12-28" })
        )
    );
    assert_eq!(
        calendar_terms(&calendar_solved)["overrideOptions"]["calendars"],
        json!(["bank_fixture", "branch_fixture", "settlement_fixture"])
    );

    let mut default_inputs = calendar_inputs.clone();
    default_inputs.as_object_mut().unwrap().remove("calendars");
    let default_account = open_calendar(default_inputs).unwrap();
    assert_eq!(
        binding(&calendar_terms(&default_account)["calendars"], "redemption")["effective"],
        json!(["bank_fixture"])
    );
    assert_eq!(default_account["instalments"][0]["date"], "2025-02-17");
    fails(
        open_calendar(with(&calendar_inputs, json!({ "calendars": ["nowhere"] }))),
        "nowhere",
    );

    let own_schedule = preview_calendar(
        &calendar_solved["state"],
        json!({
            "kind": "override", "id": "review", "from": "2025-02-01", "change": { "type": "add_schedule", "definition": {
                "name": "review", "frequency": "Monthly", "end_type": "NoEnd", "business_day_adjustment": "NextBusinessDay",
                "interval_expression": "1", "start_date_expression": "account.start_date", "end_date_expression": null,
                "number_of_repeats_expression": null, "calendar_names": ["bank_fixture"]
            } }
        }),
    );
    let added = find(
        &calendar_terms(&own_schedule)["calendars"]["schedules"],
        "source",
        "account",
    )
    .unwrap()
    .clone();
    assert_eq!(added["effective"], json!(["bank_fixture"]));
    assert_eq!(added["scheduleSelection"], json!(["bank_fixture"]));

    let effective_rates: Vec<Value> = list(&promo_terms("2027-01-02")["effectiveRates"])
        .iter()
        .map(|rate| json!([rate["name"], rate["source"], rate["tiers"][0]["rate"]]))
        .collect();
    assert_eq!(
        json!(effective_rates),
        json!([["interest", "replacement", "0.0365"]])
    );
    assert_eq!(
        promo_terms("2027-01-02")["effectiveRates"][0]["ruleId"],
        "promo-1"
    );
    assert_eq!(
        promo_terms("2027-01-04")["effectiveRates"][0]["tiers"][0]["rate"],
        "0.01825"
    );
    assert_eq!(
        promo_terms("2027-01-04")["effectiveRates"][0].get("ruleId"),
        Some(&Value::Null)
    );
    assert_eq!(
        find(
            &terms_of(&with_bonus, "2027-01-02")["effectiveRates"],
            "name",
            "bonus"
        )
        .unwrap()["source"],
        "account"
    );
    let before_tiers = open_savings(
        json!({ "mode": "forecast", "opened_on": "2025-12-01", "properties": { "margin": "0" }, "dates": {} }),
    )
    .unwrap();
    assert_eq!(
        terms_of(&before_tiers, "2025-12-15")["effectiveRates"][0]["tiers"],
        json!([])
    );
}
